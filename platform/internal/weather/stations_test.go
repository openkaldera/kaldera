package weather

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"io"
	"net/http"
	"strings"
	"testing"
	"time"

	"github.com/openkaldera/kaldera/platform/internal/apierr/apierrtest"
	"github.com/openkaldera/kaldera/platform/internal/observations"
)

func (fx *fixture) send(want int, method, path, tok string, body any) map[string]any {
	fx.t.Helper()
	b, _ := json.Marshal(body)
	req, _ := http.NewRequest(method, fx.srv.URL+path, bytes.NewReader(b))
	req.Header.Set("Authorization", "Bearer "+tok)
	res, err := http.DefaultClient.Do(req)
	if err != nil {
		fx.t.Fatal(err)
	}
	defer res.Body.Close()
	got, _ := io.ReadAll(res.Body)
	apierrtest.Check(fx.t, res, got)
	if res.StatusCode != want {
		fx.t.Fatalf("%s %s: got %d, want %d: %s", method, path, res.StatusCode, want, got)
	}
	var out map[string]any
	_ = json.Unmarshal(got, &out)
	return out
}

// channels is a data API in memory: samples by channel.
type channels struct {
	samples map[string][]observations.Sample
	err     error
	reads   int
}

func (c *channels) Samples(_ context.Context, st Station, q string, from, to time.Time) ([]observations.Sample, error) {
	c.reads++
	var out []observations.Sample
	for _, s := range c.samples[st.Channels[q]] {
		if !s.At.Before(from) && s.At.Before(to) {
			out = append(out, s)
		}
	}
	return out, c.err
}

func (c *channels) add(channel, unit string, at time.Time, values ...float64) {
	for i, v := range values {
		c.samples[channel] = append(c.samples[channel], observations.Sample{At: at.Add(time.Duration(i) * time.Minute), Value: v, Unit: unit})
	}
}

func input(over map[string]any) map[string]any {
	in := map[string]any{"display_name": "Post", "volcano": volcanoOne, "station": "WX01", "lat": -7.5, "lon": 100.4, "elevation_m": 1300,
		"channels": map[string]any{"wind_speed": "ws", "wind_direction": "wd", "temperature": "ta", "rain": "rain"}, "rain_total": true}
	for k, v := range over {
		in[k] = v
	}
	return in
}

func stationFixture(t *testing.T) (*fixture, *channels) {
	fx := newFixture(t, nil)
	src := &channels{samples: map[string][]observations.Sample{}}
	fx.svc.Readings = src
	return fx, src
}

func TestStationReadingsBecomeRecords(t *testing.T) {
	ctx := context.Background()
	fx, src := stationFixture(t)
	id := fx.send(201, "POST", "/v1/stations", reviewerTok, input(nil))["id"].(string)
	at := fx.clock.Add(-20 * time.Minute)
	src.add("ws", "km/h", at, 36, 18)
	src.add("wd", "deg", at, 350, 10)
	src.add("ta", "K", at, 293.15, -999)
	src.add("rain", "mm", at.Add(-2*time.Minute), 10, 10, 10.4, 12, 0.6)
	fx.svc.CopyReadings(ctx)
	read := func() []any {
		return fx.get(200, "/v1/stations/"+id+"/records", viewerTok)["records"].([]any)
	}
	records := read()
	if len(records) != 2 {
		t.Fatalf("records %v", records)
	}
	r := records[1].(map[string]any)
	if r["at"] != "2026-11-20T08:10:00Z" || r["speed_ms"] != 7.5 || r["gust_ms"] != 10.0 || r["direction_deg"] != 0.0 || r["temperature_c"] != 20.0 ||
		r["rain_mm"] != 2.6 || r["humidity_pct"] != nil {
		t.Fatalf("record %v", r)
	}

	reads := src.reads
	fx.svc.CopyReadings(ctx)
	if src.reads != reads {
		t.Fatal("read again at once")
	}
	src.add("ws", "km/h", at.Add(5*time.Minute), 72)
	fx.clock = fx.clock.Add(time.Minute)
	fx.svc.CopyReadings(ctx)
	if r := read()[1].(map[string]any); r["gust_ms"] != 20.0 || r["rain_mm"] != 2.6 {
		t.Fatalf("a sample that came late is not in %v", r)
	}

	late := fx.clock.Add(-10 * time.Hour)
	src.add("ta", "K", late, 283.15)
	fx.clock = fx.clock.Add(time.Hour)
	fx.svc.CopyReadings(ctx)
	if first := read()[0].(map[string]any); first["temperature_c"] != 10.0 {
		t.Fatalf("a reading ten hours late is not in %v", first)
	}

	st := fx.get(200, "/v1/stations?volcano=volcano1", viewerTok)["stations"].([]any)[0].(map[string]any)
	if st["state"] != "late" || st["latest"].(map[string]any)["rain_24h_mm"] != 2.6 || len(st["problems"].([]any)) != 0 {
		t.Fatalf("station %v", st)
	}
	w := fx.get(200, "/v1/stations/"+id+"/wind?from=2026-11-20T08:12:00Z&to=2026-11-20T08:18:00Z", viewerTok)
	if w["direction_deg"] != 0.0 || w["toward_deg"] != 180.0 || w["records"] != 1.0 {
		t.Fatalf("wind %v", w)
	}
	fx.get(404, "/v1/stations/"+id+"/wind?from=2026-11-20T01:00:00Z&to=2026-11-20T02:00:00Z", viewerTok)
}

func TestStationProblemsAreNamed(t *testing.T) {
	ctx := context.Background()
	fx, src := stationFixture(t)
	fx.send(201, "POST", "/v1/stations", reviewerTok, input(nil))
	at := fx.clock.Add(-5 * time.Minute)
	src.add("ws", "m/s", at, 5)
	src.add("ta", "V", at, 2.1)
	station := func() map[string]any {
		return fx.get(200, "/v1/stations", viewerTok)["stations"].([]any)[0].(map[string]any)
	}
	fx.svc.CopyReadings(ctx)
	if st := station(); st["state"] != "ok" || !strings.Contains(st["problems"].([]any)[0].(string), `channel ta has the unit "V"`) {
		t.Fatalf("station %v", st)
	}
	src.err = errors.New("the data API answered 503")
	fx.clock = fx.clock.Add(time.Minute)
	fx.svc.CopyReadings(ctx)
	if st := station(); !strings.Contains(st["problems"].([]any)[0].(string), "answered 503") || st["last_at"] == nil {
		t.Fatalf("station %v", st)
	}
}

func TestStationsAreChangedByReviewers(t *testing.T) {
	ctx := context.Background()
	fx, src := stationFixture(t)
	fx.send(403, "POST", "/v1/stations", viewerTok, input(nil))
	fx.get(403, "/v1/stations", nobodyTok)
	for _, bad := range []map[string]any{{"display_name": " "}, {"lat": 91}, {"channels": map[string]any{}}, {"channels": map[string]any{"sunshine": "s"}},
		{"channels": map[string]any{"rain": 3}}, {"channels": nil}} {
		fx.send(400, "POST", "/v1/stations", reviewerTok, input(bad))
	}
	st := fx.send(201, "POST", "/v1/stations", reviewerTok, input(nil))
	path := "/v1/stations/" + st["id"].(string)
	if st["state"] != "none" || st["latest"] != nil || st["name"] != "//weather.openkaldera.org"+strings.TrimPrefix(path, "/v1") {
		t.Fatalf("station %v", st)
	}
	src.add("ws", "m/s", fx.clock.Add(-5*time.Minute), 5)
	src.add("ws2", "m/s", fx.clock.Add(-5*time.Minute), 9)
	fx.svc.CopyReadings(ctx)
	if st := fx.send(200, "PATCH", path, reviewerTok, map[string]any{"display_name": "Ridge"}); st["display_name"] != "Ridge" || st["state"] != "ok" {
		t.Fatalf("station %v", st)
	}
	fx.send(200, "PATCH", path, reviewerTok, map[string]any{"channels": map[string]any{"wind_speed": "ws2"}})
	fx.svc.CopyReadings(ctx)
	if r := fx.get(200, path+"/records", viewerTok)["records"].([]any); r[len(r)-1].(map[string]any)["speed_ms"] != 9.0 {
		t.Fatalf("records after changing the channel %v", r)
	}
	fx.get(400, path+"/records?from=2026-11-01T00:00:00Z&to=2026-12-01T00:00:00Z", viewerTok)
	fx.send(204, "DELETE", path, reviewerTok, nil)
	fx.get(404, path+"/records", viewerTok)
	fx.send(404, "PATCH", path, reviewerTok, map[string]any{"active": false})
}

func TestSimulatedStations(t *testing.T) {
	ctx := context.Background()
	fx := newFixture(t, Simulated{})
	fx.svc.Readings = SimulatedReadings{}
	for range 2 {
		if err := fx.svc.SeedStations(ctx); err != nil {
			t.Fatal(err)
		}
	}
	fx.svc.CopyReadings(ctx)
	doc := fx.get(200, "/v1/stations", viewerTok)
	stations := doc["stations"].([]any)
	if len(stations) != 2 || doc["simulated"] != true {
		t.Fatalf("stations %v", doc)
	}
	for _, s := range stations {
		st := s.(map[string]any)
		if st["state"] != "ok" || len(st["problems"].([]any)) != 0 {
			t.Errorf("station %v", st)
		}
		records := fx.get(200, "/v1/stations/"+st["id"].(string)+"/records?from=2026-11-13T09:00:00Z", viewerTok)["records"].([]any)
		if len(records) < 7*24*6-10 {
			t.Errorf("%d records", len(records))
		}
		for _, r := range records {
			r := r.(map[string]any)
			if r["gust_ms"].(float64) < r["speed_ms"].(float64) || r["rain_mm"].(float64) < 0 || r["rain_mm"].(float64) > 30 {
				t.Fatalf("record %v", r)
			}
		}
	}
}
