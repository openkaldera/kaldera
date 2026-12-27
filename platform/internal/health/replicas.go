package health

import (
	"bytes"
	"context"
	"encoding/json"
	"fmt"
	"net/http"
	"net/url"
	"os"
	"strings"
	"sync"
	"time"

	"github.com/openkaldera/kaldera/platform/internal/clickhouse"
	"github.com/openkaldera/kaldera/platform/internal/server"
)

const (
	replicasEvery = time.Minute
	// A restart for an upgrade, with the catching up after it, stays within this.
	replicaGrace   = 10 * time.Minute
	replicaMaxLag  = 10 * time.Minute
	replicaTimeout = 5 * time.Second
)

// ReplicaState is what one ClickHouse replica says about its replicated tables.
type ReplicaState struct {
	Tables   int `json:"tables"`
	ReadOnly int `json:"read_only"`
	LagS     int `json:"lag_s"` // of the table furthest behind
}

// Replicas turns a ClickHouse replica that is down, read-only, incomplete or far behind into an incident: the other one
// still answers, so nothing else would show it. A nil *Replicas finds none.
type Replicas struct {
	Names []string
	Read  func(ctx context.Context, name string) (ReplicaState, error)

	triedAt time.Time
	since   map[string]time.Time
	last    []Incident
}

// ReplicasFromEnv watches the servers in HEALTH_CLICKHOUSE_REPLICAS (URLs, separated by commas); nil when it is unset.
func ReplicasFromEnv() (*Replicas, error) {
	clients := map[string]*clickhouse.Client{}
	r := &Replicas{}
	for _, raw := range strings.Split(os.Getenv("HEALTH_CLICKHOUSE_REPLICAS"), ",") {
		if raw = strings.TrimSpace(raw); raw == "" {
			continue
		}
		u, err := url.Parse(raw)
		if err != nil || u.Hostname() == "" {
			return nil, fmt.Errorf("HEALTH_CLICKHOUSE_REPLICAS: %q is not a URL", raw)
		}
		pw := server.Addr("CLICKHOUSE_PASSWORD", "kaldera-dev")
		if err := server.RefuseDevSecret("CLICKHOUSE_PASSWORD", pw); err != nil {
			return nil, err
		}
		name, _, _ := strings.Cut(u.Hostname(), ".")
		c := clickhouse.New(raw, server.Addr("CLICKHOUSE_USER", "kaldera"), pw)
		c.HTTP = &http.Client{Timeout: replicaTimeout}
		clients[name] = c
		r.Names = append(r.Names, name)
	}
	if len(r.Names) == 0 {
		return nil, nil
	}
	r.Read = func(ctx context.Context, name string) (ReplicaState, error) { return readReplica(ctx, clients[name]) }
	return r, nil
}

func readReplica(ctx context.Context, c *clickhouse.Client) (s ReplicaState, err error) {
	out, err := c.Query(ctx, `SELECT toInt32(count()) AS tables, toInt32(countIf(is_readonly)) AS read_only,
		toInt32(least(max(absolute_delay), 2000000000)) AS lag_s FROM system.replicas`, nil)
	if err != nil {
		return s, err
	}
	return s, json.Unmarshal(bytes.TrimSpace(out), &s)
}

func (r *Replicas) Incidents(ctx context.Context, now time.Time) []Incident {
	if r == nil {
		return nil
	}
	if !r.triedAt.IsZero() && now.Sub(r.triedAt) < replicasEvery {
		return r.last
	}
	r.triedAt = now
	states, errs := make([]ReplicaState, len(r.Names)), make([]error, len(r.Names))
	var wg sync.WaitGroup
	for i, name := range r.Names {
		wg.Go(func() { states[i], errs[i] = r.Read(ctx, name) })
	}
	wg.Wait()

	most := 0
	for _, s := range states {
		most = max(most, s.Tables)
	}
	since := map[string]time.Time{}
	var out []Incident
	down := 0
	for i, name := range r.Names {
		s, reason, evidence := states[i], "", ""
		switch {
		case errs[i] != nil:
			reason, evidence = "this copy of ClickHouse does not answer", errs[i].Error()
		case s.Tables < most:
			reason, evidence = "this copy of ClickHouse lacks tables", fmt.Sprintf("it has %d of %d", s.Tables, most)
		case s.ReadOnly > 0:
			reason, evidence = "this copy of ClickHouse is read-only", fmt.Sprintf("%d of %d tables; check ClickHouse Keeper", s.ReadOnly, s.Tables)
		case time.Duration(s.LagS)*time.Second > replicaMaxLag:
			reason, evidence = "this copy of ClickHouse is far behind", "by "+(time.Duration(s.LagS)*time.Second).String()
		default:
			continue
		}
		from, ok := r.since[name]
		if !ok {
			from = now
		}
		since[name] = from
		if now.Sub(from) < replicaGrace {
			continue
		}
		if errs[i] != nil {
			down++
		}
		out = append(out, Incident{Root: Resource{ID: name, Kind: "database-replica", Layer: LayerDataServices}, Impacted: []Resource{},
			Reason: reason, Evidence: []string{evidence, "since " + from.UTC().Format(time.RFC3339)}})
	}
	if down == len(r.Names) {
		out = []Incident{{Root: Resource{ID: "clickhouse", Kind: "database", Layer: LayerDataServices}, Impacted: []Resource{},
			Reason: "no copy of ClickHouse answers", Evidence: []string{errs[0].Error()}}}
	}
	r.since, r.last = since, out
	return out
}
