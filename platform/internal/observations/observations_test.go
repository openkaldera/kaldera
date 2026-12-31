package observations

import (
	"context"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"testing"
	"time"
)

func TestFetchSplitsAFullWindow(t *testing.T) {
	start := time.Date(2026, 11, 20, 0, 0, 0, 0, time.UTC)
	const total = 25000
	calls := 0
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		calls++
		if r.Header.Get("Authorization") != "Bearer tok" || r.URL.Query().Get("station") != "WX1" || r.URL.Query().Get("channel") != "rain" {
			t.Errorf("asked %s", r.URL)
		}
		from, _ := time.Parse(time.RFC3339Nano, r.URL.Query().Get("from"))
		to, _ := time.Parse(time.RFC3339Nano, r.URL.Query().Get("to"))
		items := []map[string]any{}
		for i := range total {
			if at := start.Add(time.Duration(i) * time.Second); !at.Before(from) && at.Before(to) && len(items) < limit {
				items = append(items, map[string]any{"time": at, "value": i, "unit": "mm"})
			}
		}
		_ = json.NewEncoder(w).Encode(map[string]any{"items": items})
	}))
	defer srv.Close()
	file := filepath.Join(t.TempDir(), "token")
	os.WriteFile(file, []byte("tok\n"), 0o600)
	c := &Client{URL: srv.URL + "/", TokenFile: file}
	got, err := c.Fetch(context.Background(), "WX1", "rain", start, start.Add(total*time.Second))
	if err != nil || len(got) != total || calls < 3 {
		t.Fatalf("%d samples in %d calls: %v", len(got), calls, err)
	}
	for i, s := range got {
		if s.Value != float64(i) || s.Unit != "mm" {
			t.Fatalf("sample %d is %+v", i, s)
		}
	}
	c.TokenFile = file + "x"
	if _, err := c.Fetch(context.Background(), "WX1", "rain", start, start.Add(time.Hour)); err == nil {
		t.Fatal("read without a token")
	}
}

func TestIncrements(t *testing.T) {
	var total []Sample
	for _, v := range []float64{10, 10, 10.4, 12, 0.6, 0.8} {
		total = append(total, Sample{Value: v})
	}
	want := []float64{0, 0.4, 1.6, 0.6, 0.2}
	got := Increments(total)
	if len(got) != len(want) {
		t.Fatalf("%v", got)
	}
	for i, s := range got {
		if d := s.Value - want[i]; d > 1e-9 || d < -1e-9 {
			t.Errorf("increment %d is %v, want %v", i, s.Value, want[i])
		}
	}
	if Increments(total[:1]) != nil {
		t.Error("one sample has no increment")
	}
}
