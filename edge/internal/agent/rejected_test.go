package agent

import (
	"bytes"
	"context"
	"encoding/json"
	"log/slog"
	"net/http"
	"net/http/httptest"
	"path/filepath"
	"strings"
	"sync"
	"testing"
	"time"

	"github.com/openkaldera/kaldera/contracts/go/wire"
	"github.com/openkaldera/kaldera/edge/driver"
	"github.com/openkaldera/kaldera/edge/internal/buffer"
	"github.com/openkaldera/kaldera/edge/internal/fakeplatform"
	"github.com/openkaldera/kaldera/edge/internal/uplink"
)

type lockedBuffer struct {
	mu sync.Mutex
	b  bytes.Buffer
}

func (l *lockedBuffer) Write(p []byte) (int, error) {
	l.mu.Lock()
	defer l.mu.Unlock()
	return l.b.Write(p)
}

func (l *lockedBuffer) String() string {
	l.mu.Lock()
	defer l.mu.Unlock()
	return l.b.String()
}

func TestAFaultThatLastsIsLoggedOnce(t *testing.T) {
	batches := 0
	srv := httptest.NewServer(fakeplatform.Gunzip(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		batches++
		res := wire.BatchResult{Accepted: 1}
		if batches <= 3 {
			res = wire.BatchResult{Rejected: 1, Rejections: []wire.Rejection{{Reason: "unknown_channel", ChannelID: "so2", Count: 1, Detail: "unknown channel so2"}}}
		}
		_ = json.NewEncoder(w).Encode(res)
	})))
	defer srv.Close()

	var out lockedBuffer
	was := slog.Default()
	slog.SetDefault(slog.New(slog.NewJSONHandler(&out, nil)))
	defer slog.SetDefault(was)

	dir := t.TempDir()
	log, err := buffer.Open(filepath.Join(dir, "buffer"), 0)
	if err != nil {
		t.Fatal(err)
	}
	defer log.Close()
	w := &writer{seq: &sequencer{last: map[string]uint64{}}, log: log, path: filepath.Join(dir, sequencesFile)}
	for range 5 {
		if _, err := w.write([]driver.Frame{{Observation: wire.Observation{ChannelID: "so2", Value: 1}}}); err != nil {
			t.Fatal(err)
		}
	}
	ctx, cancel := context.WithCancel(context.Background())
	cancel()
	stopped := make(chan struct{})
	close(stopped)
	if err := uplinkLoop(ctx, stopped, uplink.New(srv.URL, srv.URL, "ST09", "t"), log, Config{BatchMax: 1, DrainTimeout: 5 * time.Second}, &linkState{}); err != nil {
		t.Fatal(err)
	}
	if s := out.String(); batches != 5 || strings.Count(s, "readings rejected") != 1 || strings.Count(s, "accepted again") != 1 || !strings.Contains(s, "unknown_channel") {
		t.Fatalf("%d batches:\n%s", batches, s)
	}
}
