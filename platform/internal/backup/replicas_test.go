package backup

import (
	"context"
	"os"
	"os/exec"
	"strings"
	"testing"
	"time"

	"github.com/openkaldera/kaldera/platform/internal/archive"
	"github.com/openkaldera/kaldera/platform/internal/clickhouse"
	"github.com/openkaldera/kaldera/platform/internal/health"
	"github.com/openkaldera/kaldera/shared/mseed3"
)

// Two ClickHouse replicas, run by scripts/e2e/clickhouse-replicas.sh.
func TestReplicas(t *testing.T) {
	urlA, urlB := os.Getenv("REPLICAS_A"), os.Getenv("REPLICAS_B")
	if urlA == "" || urlB == "" {
		t.Skip("run scripts/e2e/clickhouse-replicas.sh")
	}
	ctx := context.Background()
	must := func(err error) {
		t.Helper()
		if err != nil {
			t.Fatal(err)
		}
	}
	a, b := clickhouse.New(urlA, "kaldera", "kaldera-dev"), clickhouse.New(urlB, "kaldera", "kaldera-dev")
	must(a.EnsureSchema(ctx))
	must(a.SyncReplicas(ctx, "schema_migrations"))
	must(b.CheckSchema(ctx))
	out, err := b.Query(ctx, `SELECT name FROM system.tables WHERE database = 'default' AND engine NOT LIKE 'Replicated%'`, nil)
	if err != nil || len(out) != 0 {
		t.Fatalf("tables without a second copy: %s %v", out, err)
	}

	t.Setenv("HEALTH_CLICKHOUSE_REPLICAS", urlB)
	watch, err := health.ReplicasFromEnv()
	must(err)
	if st, err := watch.Read(ctx, watch.Names[0]); err != nil || st.Tables != 8 || st.ReadOnly != 0 {
		t.Fatalf("health reads %+v %v", st, err)
	}

	_, srcCfg := drillStore(t, "waveforms")
	dst, cfg := drillStore(t, "offsite")
	cfg.Endpoint = os.Getenv("BACKUP_DRILL_S3_FROM_CLICKHOUSE")
	objs, err := archive.NewS3Objects(ctx, srcCfg)
	must(err)
	onA := &archive.S3{Objects: objs, Idx: &archive.CHIndex{DB: a}, Prefix: "waveforms/"}
	onB := &archive.S3{Objects: objs, Idx: &archive.CHIndex{DB: b}, Prefix: "waveforms/", OrphanGrace: time.Nanosecond}
	sid, day := "FDSN:XX_ST01_00_H_H_Z", time.Date(2026, 11, 28, 0, 0, 0, 0, time.UTC)
	add := func(s *archive.S3, sec int) {
		t.Helper()
		r, err := mseed3.Encode(&mseed3.Record{SID: sid, Start: day.Add(time.Duration(sec) * time.Second), SampleRate: 100, Samples: []int32{int32(sec), 2, 3}})
		must(err)
		must(s.Add(ctx, [][]byte{r}))
	}
	read := func(s *archive.S3, want int) {
		t.Helper()
		recs, err := s.ReadRange(ctx, sid, day, day.Add(time.Hour))
		if err != nil || len(recs) != want {
			t.Fatalf("%d records, want %d: %v", len(recs), want, err)
		}
	}
	docker := func(args ...string) {
		t.Helper()
		if out, err := exec.Command("docker", args...).CombinedOutput(); err != nil {
			t.Fatalf("docker %v: %s", args, out)
		}
	}

	// B receives nothing for now, as a replica that is far behind.
	must(b.Exec(ctx, "SYSTEM STOP FETCHES waveform_index"))
	add(onA, 0)
	add(onA, 1)
	read(onB, 0)
	time.AfterFunc(3*time.Second, func() { _ = b.Exec(ctx, "SYSTEM START FETCHES waveform_index") })
	cs, err := onB.CompactDay(ctx, day)
	must(err)
	if cs.Records != 2 || cs.ObjectsDeleted != 2 {
		t.Fatalf("compaction did not wait for the lagging replica: %+v", cs)
	}
	read(onA, 2)
	read(onB, 2)

	nameB := os.Getenv("REPLICAS_B_CONTAINER")
	docker("stop", "-t", "20", nameB)
	add(onA, 2)
	read(onA, 3)
	must(a.Exec(ctx, "DELETE FROM segment_index WHERE sid = 'none'"))
	must(a.Exec(ctx, "ALTER TABLE observations MODIFY TTL toDateTime(ts) + INTERVAL 4000 DAY"))
	short, cancel := context.WithTimeout(ctx, 10*time.Second)
	if _, err := onA.CompactDay(short, day); err == nil {
		t.Fatal("compacted while a replica was down")
	}
	cancel()
	read(onA, 3)
	docker("start", nameB)
	for i := 0; ; i++ {
		if err = b.SyncReplicas(ctx, "waveform_index"); err == nil {
			break
		}
		if i > 30 {
			t.Fatal(err)
		}
		time.Sleep(time.Second)
	}
	read(onB, 3)

	ch := &ClickHouse{DB: a, Database: "default", Store: dst, Target: cfg, Prefix: "clickhouse/", FullEvery: 7 * 24 * time.Hour,
		Keep: 30 * 24 * time.Hour, Poll: 200 * time.Millisecond}
	_, _, err = ch.Run(ctx)
	must(err)
	for _, table := range []string{"observations", "waveform_index", "segment_index", "qc_minute", "qc_soh", "qc_psd", "retention_applied", "schema_migrations"} {
		must(a.Exec(ctx, "DROP TABLE "+table+" ON CLUSTER 'main' SYNC"))
	}
	ch.DB = b
	if s, err := ch.Restore(ctx, "latest"); err != nil || !strings.HasSuffix(s.Name, "-full") {
		t.Fatal(s, err)
	}
	must(a.SyncReplicas(ctx, "waveform_index"))
	read(onA, 3)
	read(onB, 3)
	must(a.CheckSchema(ctx))
	add(onA, 3)
	must(a.SyncReplicas(ctx, "waveform_index"))
	read(onB, 4)
}
