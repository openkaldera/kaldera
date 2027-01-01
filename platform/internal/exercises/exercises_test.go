package exercises

import (
	"bytes"
	"context"
	"encoding/json"
	"fmt"
	"io"
	"math"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"reflect"
	"strings"
	"sync"
	"testing"
	"time"

	"github.com/jackc/pgx/v5/pgxpool"
	"gopkg.in/yaml.v3"

	"github.com/openkaldera/kaldera/platform/internal/apierr/apierrtest"
	"github.com/openkaldera/kaldera/platform/internal/auth"
	"github.com/openkaldera/kaldera/platform/internal/authz"
	"github.com/openkaldera/kaldera/platform/internal/authz/authztest"
	"github.com/openkaldera/kaldera/shared/mseed3"
)

const (
	leadTok   = "tok-lead"
	teamTok   = "tok-team"
	viewerTok = "tok-viewer"
)

var began = time.Date(2026, 12, 5, 9, 0, 2, 0, time.UTC)

type fixture struct {
	t    *testing.T
	svc  *Service
	srv  *httptest.Server
	mu   sync.Mutex
	t0   time.Time
	gets map[string]any
	sent map[string][]map[string]any
	// wave is what ingest got, by stream.
	wave map[string][]*mseed3.Record
	down map[string]bool
}

func (fx *fixture) now() time.Time { fx.mu.Lock(); defer fx.mu.Unlock(); return fx.t0 }

func (fx *fixture) add(d time.Duration) { fx.mu.Lock(); fx.t0 = fx.t0.Add(d); fx.mu.Unlock() }

func (fx *fixture) answer(path string, v any) { fx.mu.Lock(); fx.gets[path] = v; fx.mu.Unlock() }

// platform plays every service the exercises talk to.
func (fx *fixture) platform(w http.ResponseWriter, r *http.Request) {
	fx.mu.Lock()
	defer fx.mu.Unlock()
	if fx.down[r.URL.Path] {
		http.Error(w, `{"detail":"down"}`, 503)
		return
	}
	if r.Method == http.MethodGet {
		if r.URL.Path == "/v1/export" {
			from, _ := time.Parse(time.RFC3339Nano, r.URL.Query().Get("start"))
			b, _ := mseed3.Encode(&mseed3.Record{SID: r.URL.Query().Get("sid"), Start: from, SampleRate: 100, Samples: constant(7777, 6500)})
			_, _ = w.Write(b)
			return
		}
		v, ok := fx.gets[r.URL.Path]
		if !ok {
			v = map[string]any{}
		}
		_ = json.NewEncoder(w).Encode(v)
		return
	}
	b, _ := io.ReadAll(r.Body)
	if r.URL.Path == "/v1/waveforms:upload" {
		for len(b) > 0 {
			rec, n, err := mseed3.Decode(b)
			if err != nil {
				fx.t.Error(err)
				return
			}
			fx.wave[rec.SID] = append(fx.wave[rec.SID], rec)
			b = b[n:]
		}
		return
	}
	var m map[string]any
	_ = json.Unmarshal(b, &m)
	fx.sent[r.URL.Path] = append(fx.sent[r.URL.Path], m)
	w.WriteHeader(201)
}

func constant(v int32, n int) []int32 {
	out := make([]int32, n)
	for i := range out {
		out[i] = v
	}
	return out
}

func newFixture(t *testing.T) *fixture {
	t.Helper()
	dir := t.TempDir()
	file := filepath.Join(dir, "tokens.json")
	tokens := `[{"token":"tok-lead","principal":"user:lead@example.org"},{"token":"tok-team","principal":"user:tia@example.org"},{"token":"tok-viewer","principal":"user:vera@example.org"}]`
	if err := os.WriteFile(file, []byte(tokens), 0o600); err != nil {
		t.Fatal(err)
	}
	a, err := auth.LoadTokens(file)
	if err != nil {
		t.Fatal(err)
	}
	az := authztest.New(t, authz.Tuple{User: "user:lead@example.org", Relation: "reviewer", Object: authz.Platform},
		authz.Tuple{User: "user:tia@example.org", Relation: "analyst", Object: authz.Platform},
		authz.Tuple{User: "user:vera@example.org", Relation: "viewer", Object: authz.Platform})
	fx := &fixture{t: t, t0: began, sent: map[string][]map[string]any{}, wave: map[string][]*mseed3.Record{}, down: map[string]bool{}, gets: map[string]any{
		"/v1/network": map[string]any{"volcanoes": []any{map[string]any{"id": "volcano1", "display_name": "Volcano One",
			"placement": map[string]any{"kind": "geo", "lat": -7.54, "lon": 100.445, "elevation_m": 2930}}}},
		"/v1/inventory": map[string]any{"networks": []any{map[string]any{"code": "XX", "stations": []any{
			map[string]any{"code": "ST01", "latitude": -7.5462, "longitude": 100.4368, "elevation_m": 2410, "streams": []any{
				map[string]any{"sid": "FDSN:XX_ST01_00_H_H_Z", "kind": "waveform", "sample_rate": 100},
				map[string]any{"sid": "FDSN:XX_ST01_10_H_D_F", "kind": "waveform", "sample_rate": 50},
				map[string]any{"sid": "FDSN:XX_ST01_RS_U_X_Z", "kind": "scalar", "sample_rate": 0.0167},
				map[string]any{"sid": "FDSN:XX_ST01_00_B_H_Z", "kind": "waveform", "sample_rate": 20, "end": "2026-01-01T00:00:00Z"}}},
			map[string]any{"code": "FAR", "home_region": "other", "streams": []any{map[string]any{"sid": "FDSN:YY_FAR_00_H_H_Z", "kind": "waveform", "sample_rate": 100}}},
		}}}},
		"/v1/posts":       map[string]any{"posts": []any{map[string]any{"id": "old", "active": false}, map[string]any{"id": "south", "active": true}}},
		"/v1/instruments": map[string]any{"instruments": []any{map[string]any{"id": "doas1", "volcano_id": "volcano1", "kind": "scanning_doas", "active": true}, map[string]any{"id": "other", "volcano_id": "volcano2", "kind": "scanning_doas", "active": true}}},
	}}
	plat := httptest.NewServer(http.HandlerFunc(fx.platform))
	t.Cleanup(plat.Close)
	tok := filepath.Join(dir, "service.token")
	if err := os.WriteFile(tok, []byte("t"), 0o600); err != nil {
		t.Fatal(err)
	}
	urls := map[string]string{}
	for _, id := range Sources() {
		urls[id] = plat.URL
	}
	fx.svc = &Service{Store: testStore(t), Auth: a, Authz: az, Now: fx.now, Platform: &Platform{URLs: urls, TokenFile: tok}}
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
	if _, err := pool.Exec(ctx, "DROP TABLE IF EXISTS exercises_scenarios, exercises_runs, exercises_state, "+schema.MigrationTable()); err != nil {
		t.Fatal(err)
	}
	pg, err := OpenPG(ctx, u, "auto")
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(pg.Close)
	return pg
}

func (fx *fixture) must(want int, method, path, tok string, body any) map[string]any {
	fx.t.Helper()
	b, _ := json.Marshal(body)
	if body == nil {
		b = nil
	}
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

func (fx *fixture) play() {
	fx.t.Helper()
	if err := fx.svc.playOnce(context.Background()); err != nil {
		fx.t.Fatal(err)
	}
}

func (fx *fixture) judge() {
	fx.t.Helper()
	if err := fx.svc.judgeOnce(context.Background()); err != nil {
		fx.t.Fatal(err)
	}
}

func (fx *fixture) start(steps, expectations []any, more map[string]any) string {
	fx.t.Helper()
	b := map[string]any{"title": "Mine", "language": "en", "duration_min": 60, "steps": steps, "expectations": expectations}
	for k, v := range more {
		b[k] = v
	}
	sc := fx.must(201, "POST", "/v1/scenarios", leadTok, b)
	return fx.must(201, "POST", "/v1/runs", leadTok, map[string]any{"title": "Exercise", "scenario_id": sc["id"], "volcano": "volcano1"})["id"].(string)
}

func item(v any, key string, i int) map[string]any {
	return v.(map[string]any)[key].([]any)[i].(map[string]any)
}

func TestOpenAPIContractMatchesRoutes(t *testing.T) {
	raw, err := os.ReadFile("../../../contracts/openapi/exercises.yaml")
	if err != nil {
		t.Fatal(err)
	}
	var spec struct {
		Paths map[string]map[string]yaml.Node `yaml:"paths"`
	}
	if err := yaml.Unmarshal(raw, &spec); err != nil {
		t.Fatal(err)
	}
	ops := map[string]string{}
	for path, methods := range spec.Paths {
		for method, node := range methods {
			if method == "parameters" {
				continue
			}
			var op struct {
				Permission string `yaml:"x-permission"`
			}
			if err := node.Decode(&op); err != nil {
				t.Fatal(err)
			}
			ops[strings.ToUpper(method)+" "+path] = op.Permission
		}
	}
	for _, r := range (&Service{}).Routes(http.NewServeMux()) {
		key := r.Method + " " + r.Path
		if p, ok := ops[key]; !ok || p != r.Permission {
			t.Errorf("%s needs %s; the contract says %q", key, r.Permission, p)
		}
		delete(ops, key)
	}
	for key := range ops {
		t.Errorf("the contract documents %s, which no route serves", key)
	}
}

func TestBuiltInScenarios(t *testing.T) {
	fx := newFixture(t)
	byID := map[string]*Scenario{}
	for _, x := range builtIn {
		b, _ := json.Marshal(x)
		var m map[string]any
		_ = json.Unmarshal(b, &m)
		fx.must(201, "POST", "/v1/scenarios", leadTok, m)
		byID[x.ID] = x
	}
	if len(byID) != 6 {
		t.Fatalf("built in: %d", len(byID))
	}
	plain := func(x *Scenario) Scenario {
		c := *x
		c.ID, c.Title, c.Description, c.Language = "", "", "", ""
		c.Steps, c.Expectations = append([]Step{}, x.Steps...), append([]Expectation{}, x.Expectations...)
		for i := range c.Steps {
			c.Steps[i].Title, c.Steps[i].From, c.Steps[i].Text = "", "", ""
		}
		for i := range c.Expectations {
			c.Expectations[i].Title = ""
		}
		return c
	}
	for id, x := range byID {
		if other := byID[strings.TrimSuffix(id, "-en")+"-id"]; x.Language == "en" && !reflect.DeepEqual(plain(x), plain(other)) {
			t.Errorf("%s: the two languages differ in more than words", id)
		}
	}
	fx.must(409, "DELETE", "/v1/scenarios/dome-unrest-en", leadTok, nil)
	fx.must(403, "GET", "/v1/scenarios", teamTok, nil)
}

func TestScenarioEditing(t *testing.T) {
	fx := newFixture(t)
	ok := map[string]any{"title": "Mine", "language": "en", "duration_min": 30, "steps": []any{map[string]any{"id": "a", "at_min": 1, "kind": "explosion", "title": "Bang", "size": 3}}}
	sc := fx.must(201, "POST", "/v1/scenarios", leadTok, ok)
	path := "/v1/scenarios/" + sc["id"].(string)
	ok["version"] = 1
	if v := fx.must(200, "PUT", path, leadTok, ok)["version"]; v != 2.0 {
		t.Errorf("version %v", v)
	}
	fx.must(409, "PUT", path, leadTok, ok)
	for name, change := range map[string]func(m map[string]any){
		"no steps":  func(m map[string]any) { m["steps"] = []any{} },
		"late step": func(m map[string]any) { m["duration_min"] = 0.5 },
		"unknown after": func(m map[string]any) {
			m["expectations"] = []any{map[string]any{"id": "e", "title": "x", "action": "manual", "within_min": 5, "after_step": "zz"}}
		},
		"repeated id": func(m map[string]any) {
			m["expectations"] = []any{map[string]any{"id": "a", "title": "x", "action": "manual", "within_min": 5}}
		},
		"level unnamed": func(m map[string]any) {
			m["expectations"] = []any{map[string]any{"id": "e", "title": "x", "action": "level", "within_min": 5}}
		},
		"bad identifier": func(m map[string]any) {
			m["steps"] = []any{map[string]any{"id": "a/b", "at_min": 1, "kind": "explosion", "title": "Bang", "size": 3}}
		},
	} {
		m := map[string]any{}
		for k, v := range ok {
			m[k] = v
		}
		change(m)
		t.Run(name, func(*testing.T) { fx.must(400, "POST", "/v1/scenarios", leadTok, m) })
	}
	fx.must(204, "DELETE", path, leadTok, nil)
	fx.must(404, "GET", path, leadTok, nil)
}

// loudest is the largest distance from the quiet level of a stream's samples in [from, to).
func (fx *fixture) loudest(sid string, from, to time.Time) float64 {
	fx.mu.Lock()
	defer fx.mu.Unlock()
	out := 0.0
	for _, r := range fx.wave[sid] {
		for i, v := range r.Samples {
			if at := r.Start.Add(mseed3.SampleOffset(i, r.SampleRate)); !at.Before(from) && at.Before(to) {
				out = math.Max(out, math.Abs(float64(v)-2000))
			}
		}
	}
	return out
}

func TestSignals(t *testing.T) {
	fx := newFixture(t)
	ctx := context.Background()
	f := fx.svc.newFeeder(ctx)
	round := func() {
		t.Helper()
		if err := f.round(ctx); err != nil {
			t.Fatal(err)
		}
	}
	round()
	const seismic, sound = "FDSN:XX_ST01_00_H_H_Z", "FDSN:XX_ST01_10_H_D_F"
	if len(fx.wave) != 2 {
		t.Fatalf("only this region's open waveform streams get a signal: %d", len(fx.wave))
	}
	if q := fx.loudest(seismic, began.Add(-time.Hour), began); q < 300 || q > 800 {
		t.Errorf("a quiet station: %g", q)
	}
	id := fx.start([]any{map[string]any{"id": "bang", "at_min": 1, "kind": "explosion", "title": "Bang", "size": 10}}, nil, nil)
	for range 30 {
		fx.add(5 * time.Second)
		fx.play()
		round()
	}
	bang := began.Add(65 * time.Second) // the first look at the clock after its minute
	if q := fx.loudest(seismic, began, bang); q > 800 {
		t.Errorf("loud before the explosion: %g", q)
	}
	if q := fx.loudest(seismic, bang, bang.Add(time.Minute)); q < 10000 {
		t.Errorf("the explosion: %g", q)
	}
	if q := fx.loudest(sound, bang, bang.Add(time.Minute)); q < 10000 {
		t.Errorf("its pressure wave: %g", q)
	}

	// The records join without a gap, and a stretch sent again is the same.
	fx.mu.Lock()
	recs := fx.wave[seismic]
	for i := 1; i < len(recs); i++ {
		if gap := recs[i].Start.Sub(recs[i-1].End()); gap != 10*time.Millisecond && gap != 0 {
			t.Fatalf("record %d begins %s after the one before", i, gap)
		}
	}
	fx.wave = map[string][]*mseed3.Record{}
	fx.mu.Unlock()
	f.sentTo = recs[0].Start
	round()
	for i, r := range fx.wave[seismic] {
		if !r.Start.Equal(recs[i].Start) || !reflect.DeepEqual(r.Samples, recs[i].Samples) {
			t.Fatalf("record %d differs the second time", i)
		}
	}

	// Stopped, it dies away.
	fx.must(200, "POST", "/v1/runs/"+id+"/stop", leadTok, nil)
	stopped := fx.now()
	for range 12 {
		fx.add(5 * time.Second)
		round()
	}
	if q := fx.loudest(seismic, stopped.Add(fade), fx.now()); q > 800 {
		t.Errorf("loud after it was stopped: %g", q)
	}
}

func TestRecordedSignals(t *testing.T) {
	fx := newFixture(t)
	ctx := context.Background()
	f := fx.svc.newFeeder(ctx)
	if err := f.round(ctx); err != nil {
		t.Fatal(err)
	}
	fx.start(nil, nil, map[string]any{"replay_from": "2026-11-01T00:00:00Z"})
	from := fx.now()
	fx.add(20 * time.Second)
	if err := f.round(ctx); err != nil {
		t.Fatal(err)
	}
	if q := fx.loudest("FDSN:XX_ST01_00_H_H_Z", from.Add(5*time.Second), fx.now()); q != 5777 {
		t.Errorf("the archive's samples are played: %g", q)
	}
}

func TestStepsReachTheServices(t *testing.T) {
	fx := newFixture(t)
	id := fx.start([]any{
		map[string]any{"id": "call", "at_min": 1, "kind": "message", "title": "A call", "from": "District", "text": "What is it?"},
		map[string]any{"id": "seen", "at_min": 2, "kind": "observation", "title": "Seen", "from": "Post", "text": "Ash", "height_m": 3000, "drift": "SE", "colour": "dark_grey"},
		map[string]any{"id": "gas", "at_min": 3, "kind": "gas", "title": "Gas", "duration_min": 12, "so2_t_d": 8640},
		map[string]any{"id": "later", "at_min": 50, "kind": "message", "title": "Later", "from": "X", "text": "Y"},
	}, nil, nil)
	path := "/v1/runs/" + id
	fx.must(409, "POST", "/v1/runs", leadTok, map[string]any{"title": "Two", "scenario_id": "quiet-again-en", "volcano": "volcano1"})
	fx.must(400, "POST", "/v1/runs", leadTok, map[string]any{"title": "Two", "scenario_id": "quiet-again-en", "volcano": "nowhere"})
	for range 17 {
		fx.add(time.Minute)
		fx.play()
	}
	team := fx.must(200, "GET", path, teamTok, nil)
	if m := item(team, "messages", 0); m["text"] != "What is it?" || team["scenario"] != nil || len(team["steps"].([]any)) != 0 {
		t.Errorf("the team sees the messages and nothing of what is to come: %v", team)
	}
	entry := fx.sent["/v1/entries"][0]
	if entry["post_id"] != "south" || entry["notes"] != "Post: Ash" || entry["plume"].(map[string]any)["drift"] != "SE" {
		t.Errorf("log entry: %v", entry)
	}
	if o := fx.sent["/v1/observations"][0]; o["height_m"] != 3000.0 || o["colour"] != "dark" || o["volcano"] != "volcano1" {
		t.Errorf("sighting: %v", o)
	}
	scans := fx.sent["/v1/scans"]
	if len(scans) != 3 || scans[0]["flux_kg_s"].(float64) > 50 || math.Abs(scans[2]["flux_kg_s"].(float64)-100) > 10.1 {
		t.Errorf("gas readings: %v", scans)
	}
	lead := fx.must(200, "GET", path, leadTok, nil)
	for i, want := range []string{"done", "done", "done", "waiting"} {
		if st := item(lead, "steps", i); st["status"] != want || st["error"] != "" {
			t.Errorf("step %d: %v", i, st)
		}
	}
	if _, ok := lead["events"]; ok {
		t.Error("the made-up sources are not in the answer")
	}

	// The controller brings one forward, and writes a message of their own.
	fx.must(200, "POST", path+"/steps/later", leadTok, map[string]any{"action": "start"})
	fx.play()
	r := fx.must(200, "POST", path+"/messages", leadTok, map[string]any{"from": "Mayor", "text": "Well?"})
	if len(r["messages"].([]any)) != 3 || item(r, "messages", 2)["sent_by"] != "lead@example.org" {
		t.Errorf("messages: %v", r["messages"])
	}
	fx.must(409, "POST", path+"/steps/later", leadTok, map[string]any{"action": "skip"})
	fx.must(200, "POST", path+"/notes", teamTok, map[string]any{"text": "The phone list was old."})
	fx.must(403, "POST", path+"/notes", viewerTok, map[string]any{"text": "x"})
	fx.must(403, "POST", path+"/stop", teamTok, nil)

	fx.must(409, "DELETE", path, leadTok, nil)
	fx.add(time.Hour)
	fx.play()
	r = fx.must(200, "GET", path, viewerTok, nil)
	if r["status"] != "ended" || r["ended_by"] != "" || len(r["steps"].([]any)) != 4 || r["scenario"] == nil {
		t.Errorf("after its time everyone sees all of it: %v", r)
	}
	r = fx.must(200, "PUT", path+"/debrief", leadTok, map[string]any{"went_well": "Calm", "improve": "Phones"})
	if r["debrief"].(map[string]any)["improve"] != "Phones" {
		t.Errorf("debrief: %v", r["debrief"])
	}
	fx.must(204, "DELETE", path, leadTok, nil)
}

func TestStepThatDoesNotArrive(t *testing.T) {
	fx := newFixture(t)
	fx.down["/v1/entries"], fx.down["/v1/scans"] = true, true
	id := fx.start([]any{
		map[string]any{"id": "seen", "at_min": 0, "kind": "observation", "title": "Seen", "from": "Post", "text": "Ash", "height_m": 3000},
		map[string]any{"id": "heard", "at_min": 0, "kind": "observation", "title": "Heard", "from": "Post", "text": "Boom"},
		map[string]any{"id": "gas", "at_min": 0, "kind": "gas", "title": "Gas", "duration_min": 5, "so2_t_d": 1000},
	}, nil, nil)
	fx.play()
	r := fx.must(200, "GET", "/v1/runs/"+id, leadTok, nil)
	for i, want := range []string{"done", "failed", "failed"} {
		if st := item(r, "steps", i); st["status"] != want || !strings.Contains(st["error"].(string), "503") {
			t.Errorf("step %d: %v", i, st)
		}
	}
}

func TestEndedRunIsJudgedWhenAnotherStarted(t *testing.T) {
	fx := newFixture(t)
	news := []any{map[string]any{"id": "news", "at_min": 5, "kind": "message", "title": "News", "from": "Post", "text": "Ash"}}
	first := fx.start(news, []any{map[string]any{"id": "phone", "title": "Call", "action": "manual", "within_min": 30}}, nil)
	fx.must(200, "POST", "/v1/runs/"+first+"/stop", leadTok, nil)
	fx.add(time.Second)
	fx.start(news, nil, nil)
	fx.judge()
	if e := item(fx.must(200, "GET", "/v1/runs/"+first, leadTok, nil), "expectations", 0); e["status"] != "not_needed" {
		t.Errorf("the ended exercise's decision: %v", e)
	}
}

func TestStandingAlarms(t *testing.T) {
	fx := newFixture(t)
	alarm := func(title, source string, active bool, closed any) map[string]any {
		return map[string]any{"id": title, "source": source, "title": title, "raised_at": "2026-01-01T00:00:00Z", "active": active, "closed_at": closed, "drill": nil}
	}
	fx.answer("/v1/alarms", map[string]any{"alarms": []any{
		alarm("swarm", "events", true, nil), alarm("resolved, still true", "infrasound", true, "2026-01-01T00:00:00Z"), alarm("over", "gas", false, "2026-01-01T00:00:00Z"), alarm("disk", "health", true, nil)}})
	st := fx.must(200, "GET", "/v1/status", viewerTok, nil)
	if got := fmt.Sprint(st["standing_alarms"]); got != "[swarm resolved, still true]" {
		t.Errorf("standing alarms: %s", got)
	}
}

func TestJudging(t *testing.T) {
	fx := newFixture(t)
	at := func(m float64) string { return began.Add(minutes(m)).Format(time.RFC3339) }
	exp := func(id, action string, within float64, more ...any) map[string]any {
		e := map[string]any{"id": id, "title": id, "action": action, "within_min": within, "after_step": "swarm"}
		for i := 0; i < len(more); i += 2 {
			e[more[i].(string)] = more[i+1]
		}
		return e
	}
	id := fx.start([]any{
		map[string]any{"id": "swarm", "at_min": 2, "kind": "quakes", "title": "Swarm", "duration_min": 10, "quake": "vt", "per_hour": 60, "depth_km": 3, "size": 5},
		map[string]any{"id": "never", "at_min": 55, "kind": "message", "title": "Never", "from": "X", "text": "Y"},
	}, []any{
		exp("ack", "acknowledge", 10), exp("level", "level", 20, "level", "siaga"), exp("red", "aviation", 5, "colour", "red"),
		exp("told", "broadcast", 30), exp("quiet", "eruption", 15, "avoid", true), exp("phone", "manual", 10),
		exp("unused", "manual", 5, "after_step", "never"), exp("assess", "assessment", 5),
	}, nil)
	path := "/v1/runs/" + id
	for range 2 {
		fx.add(time.Minute)
		fx.play()
	}
	alarm := func(id, source string, raised float64, acked any) map[string]any {
		return map[string]any{"id": id, "source": source, "title": id, "raised_at": at(raised), "acknowledged_at": acked, "acknowledged_by": "tia@example.org", "drill": nil,
			"subject": map[string]any{"kind": "volcano", "id": "volcano1"}}
	}
	other := alarm("elsewhere", "events", 3, at(3.5))
	other["subject"] = map[string]any{"kind": "volcano", "id": "volcano2"}
	back := alarm("swarm", "events", -20, nil)
	back["timeline"] = []any{map[string]any{"at": at(-20), "kind": "raised"}, map[string]any{"at": at(5), "kind": "reraised"},
		map[string]any{"at": at(8), "kind": "acknowledged", "by": "tia@example.org"}, map[string]any{"at": at(20), "kind": "reraised"}}
	fx.answer("/v1/alarms", map[string]any{"alarms": []any{alarm("old", "events", -10, at(3)), other, alarm("disk", "health", 2.5, nil), back}})
	fx.answer("/v1/assessments", map[string]any{"assessments": []any{
		map[string]any{"level": "waspada", "author": "tia", "published_at": at(10)}, map[string]any{"level": "siaga", "author": "tia", "reviewer": "lead", "published_at": at(25)}, map[string]any{"level": "awas", "published_at": nil}}})
	fx.answer("/v1/notices", map[string]any{"notices": []any{map[string]any{"sent_at": at(4), "sent_by": "tia", "current_code": "orange", "number": "2026/3"}}})
	fx.answer("/v1/broadcasts", map[string]any{"broadcasts": []any{map[string]any{"title": "a page", "sent_at": at(5), "page": map[string]any{}}, map[string]any{"title": "Ash", "sent_at": at(28), "sent_by": "tia", "page": nil}}})
	fx.add(30 * time.Minute)
	fx.play()
	fx.judge()
	r := fx.must(200, "GET", path, leadTok, nil)
	if st := item(r, "steps", 0); st["detected_at"] != at(5) || st["noticed_at"] != at(8) || st["noticed_by"] != "tia@example.org" || st["alarm_id"] != "swarm" {
		t.Errorf("the swarm: %v", st)
	}
	want := map[string]string{"ack": "done", "level": "late", "red": "missed", "told": "done", "quiet": "done", "phone": "missed", "unused": "waiting", "assess": "late"}
	check := func(r map[string]any) {
		t.Helper()
		for i := range r["expectations"].([]any) {
			if e := item(r, "expectations", i); e["status"] != want[e["id"].(string)] {
				t.Errorf("%s: %v, want %s", e["id"], e, want[e["id"].(string)])
			}
		}
	}
	check(r)

	// What the controller says stands, and can be taken back.
	fx.must(200, "POST", path+"/expectations/phone", leadTok, map[string]any{"status": "done", "at": at(9), "by": "Tia", "note": "By radio"})
	fx.must(200, "POST", path+"/expectations/red", leadTok, map[string]any{"status": "not_needed"})
	fx.must(200, "POST", path+"/steps/swarm", leadTok, map[string]any{"action": "noticed", "at": at(3), "by": "Tia"})
	want["phone"], want["red"] = "done", "not_needed"
	fx.judge()
	r = fx.must(200, "GET", path, leadTok, nil)
	check(r)
	if st := item(r, "steps", 0); st["noticed_at"] != at(3) || st["noticed_by"] != "Tia" {
		t.Errorf("noticed as the controller said: %v", st)
	}
	fx.must(200, "POST", path+"/steps/swarm", leadTok, map[string]any{"action": "clear"})
	fx.must(200, "POST", path+"/expectations/red", leadTok, map[string]any{"status": ""})
	want["red"], want["unused"] = "missed", "not_needed"
	fx.must(200, "POST", path+"/stop", leadTok, nil)

	// An eruption declared after the end counts for nothing, and a service that is down leaves the run unjudged.
	fx.answer("/v1/eruptions", map[string]any{"eruptions": []any{map[string]any{"created_at": at(40)}}})
	fx.add(10 * time.Minute)
	fx.down["/v1/broadcasts"] = true
	fx.judge()
	if r = fx.must(200, "GET", path, leadTok, nil); len(r["problems"].([]any)) != 1 {
		t.Errorf("problems: %v", r["problems"])
	}
	fx.down["/v1/broadcasts"] = false
	fx.judge()
	r = fx.must(200, "GET", path, leadTok, nil)
	check(r)
	if len(r["problems"].([]any)) != 0 || item(r, "steps", 0)["noticed_at"] != at(8) {
		t.Errorf("judged again: %v", r)
	}
}
