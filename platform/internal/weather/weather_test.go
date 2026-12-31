package weather

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"math"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"strings"
	"testing"
	"time"

	"github.com/jackc/pgx/v5/pgxpool"

	"github.com/openkaldera/kaldera/platform/internal/apierr/apierrtest"
	"github.com/openkaldera/kaldera/platform/internal/auth"
	"github.com/openkaldera/kaldera/platform/internal/authz"
	"github.com/openkaldera/kaldera/platform/internal/authz/authztest"
)

const (
	viewerTok   = "tok-viewer-0000000000000001"
	nobodyTok   = "tok-nobody-0000000000000002"
	reviewerTok = "tok-reviewer-00000000000003"
	volcanoOne  = "volcano1"
)

var place = Volcano{ID: volcanoOne, DisplayName: "Volcano 1", Lat: -7.5, Lon: 100.4, ElevationM: ptr(2900.0)}

type fixture struct {
	t     *testing.T
	svc   *Service
	srv   *httptest.Server
	clock time.Time
}

func newFixture(t *testing.T, src Source) *fixture {
	t.Helper()
	tokens := filepath.Join(t.TempDir(), "tokens.json")
	os.WriteFile(tokens, []byte(fmt.Sprintf(`[{"token":%q,"principal":"user:v@example.org"},{"token":%q,"principal":"user:n@example.org"},{"token":%q,"principal":"user:r@example.org"}]`,
		viewerTok, nobodyTok, reviewerTok)), 0o600)
	a, err := auth.LoadTokens(tokens)
	if err != nil {
		t.Fatal(err)
	}
	az := authztest.New(t, authz.Tuple{User: "user:v@example.org", Relation: "viewer", Object: authz.Platform},
		authz.Tuple{User: "user:r@example.org", Relation: "reviewer", Object: authz.Platform})
	fx := &fixture{t: t, clock: time.Date(2026, 11, 20, 8, 30, 0, 0, time.UTC)}
	fx.svc = &Service{Store: testStore(t), Auth: a, Authz: az, Now: func() time.Time { return fx.clock }, Source: src, Every: 3 * time.Hour,
		Volcanoes: func(context.Context) ([]Volcano, error) { return []Volcano{place}, nil }}
	mux := http.NewServeMux()
	fx.svc.Routes(mux)
	fx.srv = httptest.NewServer(mux)
	t.Cleanup(fx.srv.Close)
	return fx
}

func testStore(t *testing.T) Store {
	u := os.Getenv("TEST_POSTGRES_URL")
	if u == "" {
		return NewMemoryStore()
	}
	ctx := context.Background()
	pool, err := pgxpool.New(ctx, u)
	if err != nil {
		t.Fatal(err)
	}
	defer pool.Close()
	for _, table := range []string{"weather_forecasts", "weather_hours", "weather_stations", "weather_station_copies", "weather_records"} {
		_, _ = pool.Exec(ctx, "DELETE FROM "+table)
	}
	pg, err := OpenPG(ctx, u, "auto")
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(pg.Close)
	return pg
}

func (fx *fixture) get(want int, path, tok string) map[string]any {
	fx.t.Helper()
	req, _ := http.NewRequest("GET", fx.srv.URL+path, nil)
	if tok != "" {
		req.Header.Set("Authorization", "Bearer "+tok)
	}
	res, err := http.DefaultClient.Do(req)
	if err != nil {
		fx.t.Fatal(err)
	}
	defer res.Body.Close()
	b, _ := io.ReadAll(res.Body)
	apierrtest.Check(fx.t, res, b)
	var out map[string]any
	_ = json.Unmarshal(b, &out)
	if res.StatusCode != want {
		fx.t.Fatalf("%s: got %d, want %d: %s", path, res.StatusCode, want, b)
	}
	return out
}

func (fx *fixture) forecast() map[string]any {
	fx.t.Helper()
	return fx.get(200, "/v1/forecasts", viewerTok)["forecasts"].([]any)[0].(map[string]any)
}

// fake answers with one hour per hour of the day around now, or fails.
type fake struct {
	calls int
	past  int
	speed float64
	err   error
}

func (f *fake) Origin() Origin { return Origin{Source: "online", Attribution: "Credit"} }

func (f *fake) Fetch(_ context.Context, _ Volcano, now time.Time, past int) ([]Hour, error) {
	f.calls++
	f.past = past
	if f.err != nil {
		return nil, f.err
	}
	var out []Hour
	for i := -24; i < 48; i++ {
		out = append(out, Hour{At: now.Truncate(time.Hour).Add(time.Duration(i) * time.Hour), RainMM: ptr(1.0), Levels: []Level{
			{PressureHPa: 700, HeightM: 3000, SpeedMS: f.speed, DirectionDeg: 350, TemperatureC: ptr(10.0)},
			{PressureHPa: 500, HeightM: 5000, SpeedMS: f.speed, DirectionDeg: 10, TemperatureC: ptr(0.0)}}})
	}
	return out, nil
}

func TestFetchesWhenDueAndKeepsHours(t *testing.T) {
	ctx := context.Background()
	src := &fake{speed: 10}
	fx := newFixture(t, src)
	fx.svc.Once(ctx)
	fx.svc.Once(ctx)
	if src.calls != 1 || src.past != maxPast {
		t.Fatalf("fetched %d times with %d past days", src.calls, src.past)
	}
	if f := fx.forecast(); f["state"] != "ok" || f["attribution"] != "Credit" || f["name"] != "//weather.openkaldera.org/forecasts/volcano1" {
		t.Fatalf("forecast %v", f)
	}
	fx.clock = fx.clock.Add(3 * time.Hour)
	src.speed = 20
	fx.svc.Once(ctx)
	if src.calls != 2 || src.past != 2 {
		t.Fatalf("fetched %d times with %d past days", src.calls, src.past)
	}
	doc := fx.get(200, "/v1/forecasts/volcano1?from=2026-11-19T00:00:00Z&to=2026-11-21T00:00:00Z", viewerTok)
	hours := doc["hours"].([]any)
	speed := func(i int) any {
		return hours[i].(map[string]any)["levels"].([]any)[0].(map[string]any)["speed_ms"]
	}
	if first := hours[0].(map[string]any)["at"]; first != "2026-11-19T08:00:00Z" || speed(0) != 10.0 || speed(len(hours)-1) != 20.0 {
		t.Fatalf("first hour %v, speeds %v and %v", first, speed(0), speed(len(hours)-1))
	}
}

func TestFailureIsShownAndRetried(t *testing.T) {
	ctx := context.Background()
	src := &fake{speed: 10}
	fx := newFixture(t, src)
	fx.svc.Once(ctx)
	src.err = errors.New("the source answered 503")
	fx.clock = fx.clock.Add(13 * time.Hour)
	fx.svc.Once(ctx)
	if f := fx.forecast(); f["state"] != "stale" || f["problem"] != "the source answered 503" {
		t.Fatalf("forecast %v", f)
	}
	fx.svc.Once(ctx)
	if src.calls != 2 {
		t.Fatalf("retried at once: %d calls", src.calls)
	}
	src.err = nil
	fx.clock = fx.clock.Add(retryAfter)
	fx.svc.Once(ctx)
	if f := fx.forecast(); f["state"] != "ok" || f["problem"] != "" {
		t.Fatalf("forecast %v", f)
	}
}

func TestUsesKnownVolcanoesWithoutTheRegistry(t *testing.T) {
	ctx := context.Background()
	src := &fake{speed: 10}
	fx := newFixture(t, src)
	fx.svc.Once(ctx)
	fx.svc.Volcanoes = func(context.Context) ([]Volcano, error) { return nil, errors.New("down") }
	fx.clock = fx.clock.Add(3 * time.Hour)
	fx.svc.Once(ctx)
	if src.calls != 2 {
		t.Fatalf("%d calls", src.calls)
	}
}

func TestWind(t *testing.T) {
	fx := newFixture(t, &fake{speed: 10})
	fx.svc.Once(context.Background())
	w := fx.get(200, "/v1/forecasts/volcano1/wind?height_m=4000&at=2026-11-20T09:30:00Z", viewerTok)
	if w["direction_deg"] != 0.0 || w["toward_deg"] != 180.0 || w["speed_ms"] != 9.8 || w["temperature_c"] != 5.0 {
		t.Fatalf("wind %v", w)
	}
	fx.get(200, "/v1/forecasts/volcano1/wind?height_m=100", viewerTok)
	fx.get(404, "/v1/forecasts/volcano1/wind?height_m=9000", viewerTok)
	fx.get(404, "/v1/forecasts/volcano1/wind?height_m=4000&at=2027-01-20T09:30:00Z", viewerTok)
	fx.get(404, "/v1/forecasts/other/wind?height_m=4000", viewerTok)
	for _, q := range []string{"", "?height_m=x", "?height_m=NaN", "?height_m=-1", "?height_m=4000&at=noon"} {
		fx.get(400, "/v1/forecasts/volcano1/wind"+q, viewerTok)
	}
	fx.get(400, "/v1/forecasts/volcano1?from=2026-11-01T00:00:00Z&to=2026-12-01T00:00:00Z", viewerTok)
	fx.get(400, "/v1/forecasts/volcano1?from=2026-11-02T00:00:00Z&to=2026-11-01T00:00:00Z", viewerTok)
	fx.get(403, "/v1/forecasts", nobodyTok)
	fx.get(401, "/v1/forecasts", "")
}

func answer(t *testing.T, at time.Time, units string) []byte {
	t.Helper()
	hourly := map[string]any{"time": []int64{at.Unix(), at.Add(time.Hour).Unix()}, "precipitation": []any{0.5, nil}, "temperature_2m": []any{12, 13},
		"wind_speed_10m": []any{3, 4}, "wind_direction_10m": []any{90, 100}, "geopotential_height_850hPa": []any{1500, 1510}, "wind_speed_850hPa": []any{5, 6},
		"wind_direction_850hPa": []any{270, 280}, "temperature_850hPa": []any{18, nil}, "geopotential_height_700hPa": []any{3100, nil},
		"wind_speed_700hPa": []any{8, 9}, "wind_direction_700hPa": []any{260, 265}}
	b, err := json.Marshal(map[string]any{"hourly_units": map[string]string{"wind_speed_10m": units}, "hourly": hourly})
	if err != nil {
		t.Fatal(err)
	}
	return b
}

func TestOnlineSource(t *testing.T) {
	at := time.Date(2026, 11, 20, 0, 0, 0, 0, time.UTC)
	key := filepath.Join(t.TempDir(), "key")
	os.WriteFile(key, []byte("secret-key\n"), 0o600)
	status := 200
	var asked *http.Request
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		asked = r
		w.WriteHeader(status)
		if status == 200 {
			w.Write(answer(t, at, "m/s"))
		} else {
			io.WriteString(w, `{"error":true,"reason":"too many requests"}`)
		}
	}))
	src := &OpenMeteo{URL: srv.URL + "/", Model: "ecmwf_ifs025", APIKeyFile: key}
	hours, err := src.Fetch(context.Background(), place, at, 2)
	if err != nil {
		t.Fatal(err)
	}
	q := asked.URL.Query()
	if asked.URL.Path != "/v1/forecast" || q.Get("latitude") != "-7.500" || q.Get("past_days") != "2" || q.Get("models") != "ecmwf_ifs025" || q.Get("apikey") != "secret-key" ||
		q.Get("wind_speed_unit") != "ms" || !strings.Contains(q.Get("hourly"), "geopotential_height_500hPa") {
		t.Fatalf("asked %s", asked.URL)
	}
	if len(hours) != 2 || len(hours[0].Levels) != 2 || len(hours[1].Levels) != 1 || hours[0].Levels[0].PressureHPa != 850 || hours[1].RainMM != nil || *hours[0].RainMM != 0.5 {
		t.Fatalf("hours %+v", hours)
	}
	status = 429
	if _, err := src.Fetch(context.Background(), place, at, 2); err == nil || err.Error() != "the source answered 429: too many requests" {
		t.Fatalf("error %v", err)
	}
	srv.Close()
	if _, err := src.Fetch(context.Background(), place, at, 2); err == nil || strings.Contains(err.Error(), "secret-key") {
		t.Fatalf("error %v", err)
	}
}

func TestFileSource(t *testing.T) {
	dir := t.TempDir()
	at := time.Date(2026, 11, 20, 0, 0, 0, 0, time.UTC)
	src := &Files{Dir: dir}
	fetch := func(v Volcano, now time.Time) error {
		_, err := src.Fetch(context.Background(), v, now, 0)
		return err
	}
	if err := fetch(place, at); err == nil || !strings.Contains(err.Error(), "no file volcano1.json") {
		t.Fatalf("error %v", err)
	}
	if err := fetch(Volcano{ID: "../volcano1"}, at); err == nil {
		t.Fatal("read outside the folder")
	}
	file := filepath.Join(dir, "volcano1.json")
	os.WriteFile(file, answer(t, at, "m/s"), 0o600)
	if err := fetch(place, at); err != nil {
		t.Fatal(err)
	}
	if err := fetch(place, at.AddDate(0, 0, 2)); err == nil || !strings.Contains(err.Error(), "copy a newer forecast") {
		t.Fatalf("error %v", err)
	}
	os.WriteFile(file, answer(t, at, "km/h"), 0o600)
	if err := fetch(place, at); err == nil || !strings.Contains(err.Error(), "km/h") {
		t.Fatalf("error %v", err)
	}
	for _, bad := range []string{`x`, `{}`, `{"hourly":{"time":["2026-11-20T00:00"]}}`, `{"hourly":{"time":[1]}}`, `{"hourly":{"time":[1],"precipitation":[1,2]}}`} {
		os.WriteFile(file, []byte(bad), 0o600)
		if fetch(place, at) == nil {
			t.Errorf("accepted %s", bad)
		}
	}
}

func TestSimulatedWeatherIsPlausibleAndSteady(t *testing.T) {
	now := time.Date(2026, 11, 20, 8, 0, 0, 0, time.UTC)
	hours, _ := Simulated{}.Fetch(context.Background(), place, now, 7)
	again, _ := Simulated{}.Fetch(context.Background(), place, now.AddDate(0, 0, 1), 7)
	rain := 0.0
	for i, h := range hours {
		if i > 0 && !h.At.After(hours[i-1].At) {
			t.Fatal("hours out of order")
		}
		rain += *h.RainMM
		for j, l := range h.Levels {
			if l.SpeedMS < 0 || l.SpeedMS > 60 || l.DirectionDeg < 0 || l.DirectionDeg >= 360 || (j > 0 && l.HeightM <= h.Levels[j-1].HeightM) {
				t.Fatalf("level %+v", l)
			}
		}
	}
	if rain <= 0 || math.IsNaN(rain) {
		t.Fatalf("rain %v", rain)
	}
	if a, b := *hours[24].TemperatureC, *again[0].TemperatureC; a != b {
		t.Fatalf("the same hour differs: %v and %v", a, b)
	}
}
