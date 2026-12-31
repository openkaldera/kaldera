package lahar

import (
	"context"
	"encoding/json"
	"math"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"testing"
	"time"

	"github.com/openkaldera/kaldera/platform/internal/observations"
)

// A gauge on a running total, such as a weather station's, counts what was added and not the total.
func TestPullsAGaugeThatReportsARunningTotal(t *testing.T) {
	fx := newFixture(t)
	fx.must(200, "PATCH", "/v1/gauges/rg-echo", reviewerTok, map[string]any{"station": "WX01", "channel": "rain", "rain_total": true})
	start := fx.clock.Add(-4*time.Minute + 30*time.Second)
	totals := []float64{120, 120.5, 122, 0.4}
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		items := []map[string]any{}
		from, _ := time.Parse(time.RFC3339Nano, r.URL.Query().Get("from"))
		for i, v := range totals {
			if at := start.Add(time.Duration(i) * time.Minute); r.URL.Query().Get("station") == "WX01" && !at.Before(from) {
				items = append(items, map[string]any{"time": at, "value": v, "unit": "mm"})
			}
		}
		_ = json.NewEncoder(w).Encode(map[string]any{"items": items})
	}))
	defer srv.Close()
	token := filepath.Join(t.TempDir(), "token")
	os.WriteFile(token, []byte("tok"), 0o600)
	p := &Puller{Client: observations.Client{URL: srv.URL, TokenFile: token}}
	got := func() (sum float64) {
		if err := fx.svc.Store.Read(context.Background(), func(tx tx) error {
			for _, mm := range tx.bucketed("gauge:rg-echo", fx.clock.Truncate(time.Hour).Add(-time.Hour), fx.clock.Add(time.Hour), time.Minute, false) {
				sum += mm
			}
			return nil
		}); err != nil {
			t.Fatal(err)
		}
		return sum
	}
	before := got()
	p.Once(context.Background(), fx.svc)
	if rain := got() - before; math.Abs(rain-2.4) > 1e-9 {
		t.Fatalf("%v mm, want 2.4", rain)
	}
	totals = append(totals, 1.4)
	fx.clock = fx.clock.Add(time.Minute)
	p.Once(context.Background(), fx.svc)
	if rain := got() - before; math.Abs(rain-3.4) > 1e-9 {
		t.Fatalf("%v mm after the next pass, want 3.4", rain)
	}
}
