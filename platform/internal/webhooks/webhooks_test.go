package webhooks

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/http"
	"net/http/httptest"
	"net/netip"
	"os"
	"path/filepath"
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
	"github.com/openkaldera/kaldera/platform/internal/docstore"
	"github.com/openkaldera/kaldera/platform/internal/seal"
)

const (
	adminTok    = "tok-admin"
	operatorTok = "tok-operator"
	viewerTok   = "tok-viewer"
)

type clock struct {
	mu sync.Mutex
	t  time.Time
}

func (c *clock) now() time.Time {
	c.mu.Lock()
	defer c.mu.Unlock()
	return c.t
}

func (c *clock) add(d time.Duration) {
	c.mu.Lock()
	defer c.mu.Unlock()
	c.t = c.t.Add(d)
}

type fixture struct {
	t     *testing.T
	svc   *Service
	srv   *httptest.Server
	clock *clock
}

func newFixture(t *testing.T) *fixture {
	t.Helper()
	file := filepath.Join(t.TempDir(), "tokens.json")
	tokens := `[{"token":"tok-admin","principal":"user:admin@example.org"},{"token":"tok-operator","principal":"user:oki@example.org"},{"token":"tok-viewer","principal":"user:vera@example.org"}]`
	if err := os.WriteFile(file, []byte(tokens), 0o600); err != nil {
		t.Fatal(err)
	}
	a, err := auth.LoadTokens(file)
	if err != nil {
		t.Fatal(err)
	}
	az := authztest.New(t, authz.Tuple{User: "user:admin@example.org", Relation: "admin", Object: authz.Platform},
		authz.Tuple{User: "user:oki@example.org", Relation: "operator", Object: authz.Platform},
		authz.Tuple{User: "user:vera@example.org", Relation: "viewer", Object: authz.Platform})
	sealer, err := seal.New([]byte(strings.Repeat("ab", 32)))
	if err != nil {
		t.Fatal(err)
	}
	c := &clock{t: time.Date(2026, 12, 5, 9, 0, 0, 0, time.UTC)}
	fx := &fixture{t: t, clock: c, svc: &Service{Store: testStore(t), Auth: a, Authz: az, Sealer: sealer, Region: "dev", Now: c.now,
		Private: []netip.Prefix{netip.MustParsePrefix("127.0.0.0/8")}}}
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
	if _, err := pool.Exec(ctx, "DROP TABLE IF EXISTS webhooks_endpoints, webhooks_deliveries, webhooks_state, "+schema.MigrationTable()); err != nil {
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
	var r io.Reader
	if body != nil {
		b, _ := json.Marshal(body)
		r = strings.NewReader(string(b))
	}
	req, _ := http.NewRequest(method, fx.srv.URL+path, r)
	req.Header.Set("Authorization", "Bearer "+tok)
	res, err := http.DefaultClient.Do(req)
	if err != nil {
		fx.t.Fatal(err)
	}
	defer res.Body.Close()
	b, _ := io.ReadAll(res.Body)
	apierrtest.Check(fx.t, res, b)
	if res.StatusCode != want {
		fx.t.Fatalf("%s %s: got %d, want %d: %s", method, path, res.StatusCode, want, b)
	}
	var out map[string]any
	_ = json.Unmarshal(b, &out)
	return out
}

func (fx *fixture) endpoint(url string, more map[string]any) map[string]any {
	fx.t.Helper()
	b := map[string]any{"display_name": "Pager", "url": url, "types": []string{"id.kaldera.alarm.*"}}
	for k, v := range more {
		b[k] = v
	}
	return fx.must(201, "POST", "/v1/endpoints", adminTok, b)
}

// round sends everything due once.
func (fx *fixture) round() int {
	fx.t.Helper()
	ctx := context.Background()
	jobs, err := fx.svc.claim(ctx, map[string]int{}, atOnce)
	if err != nil {
		fx.t.Fatal(err)
	}
	clients := map[bool]*http.Client{true: fx.svc.client(true), false: fx.svc.client(false)}
	for _, j := range jobs {
		if err := fx.svc.record(ctx, j, fx.svc.attempt(ctx, clients, j)); err != nil {
			fx.t.Fatal(err)
		}
	}
	return len(jobs)
}

type receiver struct {
	*httptest.Server
	mu     sync.Mutex
	status int
	got    []*http.Request
	bodies []string
}

func newReceiver(t *testing.T) *receiver {
	r := &receiver{status: 200}
	r.Server = httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, q *http.Request) {
		b, _ := io.ReadAll(q.Body)
		r.mu.Lock()
		defer r.mu.Unlock()
		r.got, r.bodies = append(r.got, q), append(r.bodies, string(b))
		if r.status == 302 {
			w.Header().Set("Location", "/elsewhere")
		}
		w.WriteHeader(r.status)
		_, _ = io.WriteString(w, strings.Repeat("x", 5000))
	}))
	t.Cleanup(r.Close)
	return r
}

func TestOpenAPIContractMatchesRoutes(t *testing.T) {
	raw, err := os.ReadFile("../../../contracts/openapi/webhooks.yaml")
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
				P string `yaml:"x-permission"`
			}
			if err := node.Decode(&op); err != nil {
				t.Fatal(err)
			}
			ops[strings.ToUpper(method)+" "+path] = op.P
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

func TestStandardWebhooksSignature(t *testing.T) {
	// The example of the Standard Webhooks specification.
	got := Sign("whsec_MfKQ9r8GKYqrTwjUPD8ILPZIo2LaLaSw", "msg_p5jXN8AQM9LWM0D4loKWxJek", time.Unix(1614265330, 0), []byte(`{"test": 2432232314}`))
	if want := "v1,g0hM9SsE+OTPJTGt/tmIKtSyZlE3uFJELVlNIOLJ1OE="; got != want {
		t.Fatalf("got %s, want %s", got, want)
	}
}

func TestEndpoints(t *testing.T) {
	fx := newFixture(t)
	fx.must(403, "GET", "/v1/endpoints", viewerTok, nil)
	fx.must(403, "POST", "/v1/endpoints", operatorTok, map[string]any{})
	e := fx.endpoint("https://example.org/hook?key=abc", nil)
	secret, _ := e["secret"].(string)
	if !strings.HasPrefix(secret, "whsec_") {
		t.Fatalf("no secret: %v", e)
	}
	path := "/v1/endpoints/" + e["id"].(string)

	if got := fx.must(200, "GET", path, operatorTok, nil); got["secret"] != nil {
		t.Error("the secret is shown again")
	}
	_ = fx.svc.Store.Read(context.Background(), func(t2 tx) error {
		if x := mustEndpoint(t2, e["id"].(string)); strings.Contains(x.Secret, secret[6:20]) {
			t.Error("the secret is stored in the clear")
		}
		return nil
	})
	for _, b := range []map[string]any{{"url": "ftp://example.org"}, {"url": "https://u:p@example.org/"}, {"url": "example.org"}, {"types": []string{}}, {"types": []string{"id.kaldera.registry.*"}},
		{"types": []string{"*"}}, {"min_severity": "huge"}, {"volcanoes": []string{"A B"}}, {"display_name": ""}} {
		b["version"] = 1
		fx.must(400, "PATCH", path, adminTok, b)
	}
	if got := fx.must(200, "PATCH", path, adminTok, map[string]any{"version": 1, "active": false, "note": ""}); got["note"] != "" {
		t.Errorf("note: %v", got["note"])
	}
	fx.must(409, "PATCH", path, adminTok, map[string]any{"version": 1, "active": true})
	fx.must(409, "POST", path+"/ping", adminTok, nil)
	if got := fx.must(200, "POST", path+"/rotate-secret", adminTok, nil); got["secret"] == secret || got["old_secret_until"] == nil {
		t.Errorf("rotate: %v", got)
	}
	fx.must(204, "DELETE", path, adminTok, nil)
	fx.must(404, "GET", path, adminTok, nil)

	fx.svc.Private = nil
	fx.must(400, "POST", "/v1/endpoints", adminTok, map[string]any{"display_name": "x", "url": "http://example.org", "types": []string{"id.kaldera.alarm.raised"}})
}

func TestDeliverySignedOnceAndRetried(t *testing.T) {
	fx, rc := newFixture(t), newReceiver(t)
	e := fx.endpoint(rc.URL+"/hook", nil)
	id := e["id"].(string)
	fx.must(403, "POST", "/v1/endpoints/"+id+"/ping", operatorTok, nil)
	fx.must(202, "POST", "/v1/endpoints/"+id+"/ping", adminTok, nil)
	rc.status = 503
	if n := fx.round(); n != 1 {
		t.Fatalf("%d sent", n)
	}
	if n := fx.round(); n != 0 {
		t.Fatal("tried again at once")
	}
	fx.clock.add(11 * time.Second)
	rc.status = 204
	rotated := fx.must(200, "POST", "/v1/endpoints/"+id+"/rotate-secret", adminTok, nil)["secret"].(string)
	if fx.round() != 1 || fx.round() != 0 {
		t.Fatal("not tried again once")
	}
	q := rc.got[1]
	if q.Header.Get("webhook-id") != rc.got[0].Header.Get("webhook-id") || q.Header.Get("Content-Type") != "application/cloudevents+json" {
		t.Errorf("headers: %v", q.Header)
	}
	sigs := strings.Fields(q.Header.Get("webhook-signature"))
	at := fx.clock.now()
	if len(sigs) != 2 || sigs[0] != Sign(rotated, q.Header.Get("webhook-id"), at, []byte(rc.bodies[1])) || sigs[1] != Sign(e["secret"].(string), q.Header.Get("webhook-id"), at, []byte(rc.bodies[1])) {
		t.Errorf("signatures: %v", sigs)
	}
	list := fx.must(200, "GET", "/v1/deliveries?endpoint="+id, operatorTok, nil)["deliveries"].([]any)
	d := list[0].(map[string]any)
	if d["status"] != "delivered" || len(d["attempts"].([]any)) != 2 || d["body"] != nil {
		t.Errorf("delivery: %v", d)
	}
	first := d["attempts"].([]any)[0].(map[string]any)
	if first["status"] != 503.0 || first["error"] != "it answered 503" || len(first["response"].(string)) != maxResponse {
		t.Errorf("first try: %v %v", first["status"], first["error"])
	}
	one := fx.must(200, "GET", "/v1/deliveries/"+d["id"].(string), operatorTok, nil)
	if one["body"].(map[string]any)["type"] != pingType {
		t.Errorf("body: %v", one["body"])
	}
	fx.must(202, "POST", "/v1/deliveries/"+d["id"].(string)+"/redeliver", adminTok, nil)
	if fx.round() != 1 {
		t.Error("not sent again")
	}
	if got := fx.must(200, "GET", "/v1/endpoints/"+id, operatorTok, nil); got["last_success_at"] == nil || got["failing_since"] != nil {
		t.Errorf("endpoint: %v", got)
	}
}

func TestFailureEndsAndTurnsOff(t *testing.T) {
	fx, rc := newFixture(t), newReceiver(t)
	id := fx.endpoint(rc.URL, nil)["id"].(string)
	rc.status = 302
	fx.must(202, "POST", "/v1/endpoints/"+id+"/ping", adminTok, nil)
	for _, w := range waits {
		if fx.round() != 1 {
			t.Fatal("nothing was due")
		}
		fx.clock.add(w)
	}
	fx.round()
	if d := fx.must(200, "GET", "/v1/deliveries", adminTok, nil)["deliveries"].([]any)[0].(map[string]any); d["status"] != "failed" || d["next_at"] != nil {
		t.Fatalf("after the last try: %v", d)
	}
	fx.clock.add(4 * 24 * time.Hour)
	fx.must(202, "POST", "/v1/endpoints/"+id+"/ping", adminTok, nil)
	fx.round()
	got := fx.must(200, "GET", "/v1/endpoints/"+id, adminTok, nil)
	if got["active"] != false || got["stopped"] != "nothing was delivered for five days" {
		t.Fatalf("after five days: %v", got)
	}
	got = fx.must(200, "PATCH", "/v1/endpoints/"+id, adminTok, map[string]any{"version": got["version"], "active": true})
	if got["stopped"] != "" || got["failing_since"] != nil {
		t.Errorf("turned on: %v", got)
	}
	rc.status = 410
	fx.must(202, "POST", "/v1/endpoints/"+id+"/ping", adminTok, nil)
	fx.round()
	if got := fx.must(200, "GET", "/v1/endpoints/"+id, adminTok, nil); got["active"] != false {
		t.Errorf("after 410: %v", got)
	}
	if n := len(rc.got); n != len(waits)+3 {
		t.Errorf("%d requests; was the redirect followed?", n)
	}
	if err := fx.svc.sweep(context.Background()); err != nil {
		t.Fatal(err)
	}
	fx.clock.add(15 * 24 * time.Hour)
	if err := fx.svc.sweep(context.Background()); err != nil {
		t.Fatal(err)
	}
	if l := fx.must(200, "GET", "/v1/deliveries", adminTok, nil)["deliveries"].([]any); len(l) != 0 {
		t.Errorf("%d deliveries kept", len(l))
	}
}

func TestOneSlowEndpointLeavesRoom(t *testing.T) {
	fx := newFixture(t)
	a, b := fx.endpoint("https://a.example.org", nil)["id"].(string), fx.endpoint("https://b.example.org", map[string]any{"types": []string{"id.kaldera.assessment.publish"}})["id"].(string)
	for i := range 20 {
		if err := fx.svc.Offer(context.Background(), Event{ID: fmt.Sprint("x", i), Type: "id.kaldera.alarm.raised", Data: json.RawMessage(`{}`)}); err != nil {
			t.Fatal(err)
		}
	}
	_ = fx.svc.Offer(context.Background(), Event{ID: "y", Type: "id.kaldera.assessment.publish", Data: json.RawMessage(`{}`)})
	jobs, err := fx.svc.claim(context.Background(), map[string]int{a: 1}, atOnce)
	if err != nil {
		t.Fatal(err)
	}
	n := map[string]int{}
	for _, j := range jobs {
		n[j.e.ID]++
	}
	if n[a] != perEndpoint-1 || n[b] != 1 {
		t.Errorf("claimed %v", n)
	}
}

func TestAddressGuard(t *testing.T) {
	s := &Service{}
	for _, a := range []string{"127.0.0.1", "::1", "10.1.2.3", "172.16.0.1", "192.168.1.1", "169.254.169.254", "fe80::1", "fc00::1", "0.0.0.0", "100.64.0.1", "::ffff:10.0.0.1",
		"64:ff9b::a00:1", "224.0.0.1", "255.255.255.255", "198.18.0.1"} {
		if err := s.reachable(netip.MustParseAddr(a), true); !errors.Is(err, errAddress) {
			t.Errorf("%s: %v", a, err)
		}
	}
	if err := s.reachable(netip.MustParseAddr("93.184.216.34"), true); err != nil {
		t.Error(err)
	}
	if s.reachable(netip.MustParseAddr("93.184.216.34"), false) == nil {
		t.Error("plain http to a public address")
	}
	s.Private = []netip.Prefix{netip.MustParsePrefix("10.20.0.0/16")}
	if s.reachable(netip.MustParseAddr("10.20.1.1"), false) != nil || s.reachable(netip.MustParseAddr("10.21.1.1"), true) == nil {
		t.Error("the allowed network")
	}

	fx, rc := newFixture(t), newReceiver(t)
	fx.svc.Private = []netip.Prefix{netip.MustParsePrefix("10.20.0.0/16")}
	id := fx.endpoint(strings.Replace(rc.URL, "127.0.0.1", "localhost", 1), nil)["id"].(string)
	fx.must(202, "POST", "/v1/endpoints/"+id+"/ping", adminTok, nil)
	fx.round()
	if len(rc.got) != 0 {
		t.Fatal("a name that resolves to this machine was reached")
	}
	if got := fx.must(200, "GET", "/v1/endpoints/"+id, adminTok, nil); got["last_error"] != errAddress.Error() {
		t.Errorf("last error: %v", got["last_error"])
	}
}

func TestWants(t *testing.T) {
	al := func(sev, kind, id string) Event {
		return Event{Type: "id.kaldera.alarm.raised", Data: json.RawMessage(fmt.Sprintf(`{"severity":%q,"subject":{"kind":%q,"id":%q}}`, sev, kind, id))}
	}
	e := &Endpoint{Types: []string{"id.kaldera.alarm.*", "id.kaldera.event.create"}, Volcanoes: []string{"volcano1"}, MinSeverity: "high"}
	for _, c := range []struct {
		ev   Event
		want bool
	}{
		{al("high", "volcano", "volcano1"), true},
		{al("critical", "volcano", "volcano1"), true},
		{al("medium", "volcano", "volcano1"), false},
		{al("high", "volcano", "volcano2"), false},
		{al("high", "station", "volcano1"), false},
		{Event{Type: "id.kaldera.event.create", Data: json.RawMessage(`{"volcano":"volcano1"}`)}, true},
		{Event{Type: "id.kaldera.event.update", Data: json.RawMessage(`{"volcano":"volcano1"}`)}, false},
	} {
		if got := e.wants(c.ev.Type, factsOf(c.ev)); got != c.want {
			t.Errorf("%s %s: %v", c.ev.Type, c.ev.Data, got)
		}
	}
}

func TestAlarmsBecomeEvents(t *testing.T) {
	fx, ctx := newFixture(t), context.Background()
	fx.endpoint("https://example.org", nil)
	at := fx.clock.now()
	board := func(state, sev string, flaps int) alarm {
		a := alarm{ID: "al-1", State: state, Severity: sev, RaisedAt: at, flaps: flaps}
		if state == "acknowledged" {
			a.AckedAt = &at
		}
		if state == "cleared" {
			a.ClosedAt = &at
		}
		return a
	}
	types := func() string {
		var list []*Delivery
		_ = fx.svc.Store.Read(ctx, func(t2 tx) error { t2.List(kDeliveries, docstore.Query{}, &list); return nil })
		n := map[string]int{}
		for _, d := range list {
			n[strings.TrimPrefix(d.EventType, alarmPrefix)]++
		}
		return fmt.Sprint(n)
	}
	for _, step := range []struct {
		board []alarm
		want  string
	}{
		{[]alarm{board("raised", "high", 0)}, "map[]"}, // the first reading is not news
		{[]alarm{board("raised", "high", 0)}, "map[]"},
		{[]alarm{board("raised", "critical", 0)}, "map[updated:1]"},
		{[]alarm{board("acknowledged", "critical", 0)}, "map[acknowledged:1 updated:1]"},
		{[]alarm{board("cleared", "critical", 0)}, "map[acknowledged:1 cleared:1 updated:1]"},
		{[]alarm{board("raised", "critical", 1)}, "map[acknowledged:1 cleared:1 raised:1 updated:1]"},
		{[]alarm{board("raised", "critical", 1), {ID: "al-2", State: "cleared", Severity: "low", RaisedAt: at, ClosedAt: &at}}, "map[acknowledged:1 cleared:2 raised:2 updated:1]"},
	} {
		if err := fx.svc.applyAlarms(ctx, step.board); err != nil {
			t.Fatal(err)
		}
		if got := types(); got != step.want {
			t.Errorf("%+v: %s, want %s", step.board[0].State, got, step.want)
		}
	}
}

func TestStoppedEndpointRaisesAnAlarm(t *testing.T) {
	fx := newFixture(t)
	var got []string
	board := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		var b struct{ Key, State string }
		_ = json.NewDecoder(r.Body).Decode(&b)
		got = append(got, b.State)
		_, _ = io.WriteString(w, `{"alarm":null}`)
	}))
	defer board.Close()
	tok := filepath.Join(t.TempDir(), "token")
	_ = os.WriteFile(tok, []byte("t"), 0o600)
	fx.svc.Alarms = &AlarmSource{URL: board.URL, TokenFile: tok}
	e := fx.endpoint("https://example.org", nil)
	set := func(why string) {
		_ = fx.svc.Store.Write(context.Background(), func(t2 tx) error {
			x := mustEndpoint(t2, e["id"].(string))
			x.Stopped = why
			t2.Put(kEndpoints, x.ID, x)
			return nil
		})
		for range 2 {
			if err := fx.svc.reportStopped(context.Background()); err != nil {
				t.Fatal(err)
			}
		}
	}
	set("")
	set("gone")
	set("")
	if strings.Join(got, " ") != "raise clear" {
		t.Errorf("signals: %v", got)
	}
}

func TestSamplesAreWhatEndpointsGet(t *testing.T) {
	for _, x := range eventTypes {
		if x.Type != x.Sample.Type || !json.Valid(x.Sample.Data) || x.Description == "" {
			t.Errorf("%s: %s", x.Type, x.Sample.Data)
		}
		if !strings.HasPrefix(x.Type, alarmPrefix) {
			continue
		}
		dec := json.NewDecoder(strings.NewReader(string(x.Sample.Data)))
		dec.DisallowUnknownFields()
		if err := dec.Decode(&alarm{}); err != nil {
			t.Errorf("%s: %v", x.Type, err)
		}
	}
}

func TestRunSendsWhatArrives(t *testing.T) {
	fx, rc := newFixture(t), newReceiver(t)
	fx.endpoint(rc.URL, nil)
	ctx, stop := context.WithCancel(context.Background())
	done := make(chan struct{})
	go func() { fx.svc.Run(ctx); close(done) }()
	for range 2 {
		if err := fx.svc.Offer(ctx, Event{SpecVersion: "1.0", ID: "one", Type: "id.kaldera.alarm.raised", Data: json.RawMessage(`{"severity":"high"}`)}); err != nil {
			t.Fatal(err)
		}
	}
	deadline := time.Now().Add(5 * time.Second)
	for time.Now().Before(deadline) {
		rc.mu.Lock()
		n := len(rc.got)
		rc.mu.Unlock()
		if n > 0 {
			break
		}
		time.Sleep(10 * time.Millisecond)
	}
	stop()
	<-done
	if len(rc.got) != 1 {
		t.Errorf("%d requests, want one", len(rc.got))
	}
}

func TestExerciseCopySendsNothing(t *testing.T) {
	fx, rc := newFixture(t), newReceiver(t)
	fx.svc.Exercise = true
	id := fx.endpoint(rc.URL+"/hook", nil)["id"].(string)
	fx.must(202, "POST", "/v1/endpoints/"+id+"/ping", adminTok, nil)
	fx.round()
	d := fx.must(200, "GET", "/v1/deliveries?endpoint="+id, operatorTok, nil)["deliveries"].([]any)[0].(map[string]any)
	if len(rc.got) != 0 || d["status"] != "cancelled" {
		t.Fatalf("%d requests left, delivery %v", len(rc.got), d["status"])
	}
}
