package command

import (
	"bytes"
	"context"
	"crypto/sha256"
	"encoding/base64"
	"encoding/json"
	"fmt"
	"io"
	"net/http"
	"net/http/httptest"
	"net/url"
	"os"
	"path/filepath"
	"strings"
	"sync/atomic"
	"testing"
	"time"

	"github.com/openkaldera/kaldera/cli/internal/client"
	"github.com/openkaldera/kaldera/shared/release"
)

type world struct {
	t     *testing.T
	env   *Env
	mux   *http.ServeMux
	url   string
	store client.Store
}

// newWorld is a computer signed in to an installation that answers what the test puts on mux.
func newWorld(t *testing.T) *world {
	t.Helper()
	w := &world{t: t, mux: http.NewServeMux(), store: client.Store{Path: filepath.Join(t.TempDir(), "kaldera", "credentials.json")}}
	srv := httptest.NewServer(w.mux)
	t.Cleanup(srv.Close)
	w.url = srv.URL
	w.env = &Env{Version: "1.2.3", Getenv: func(string) string { return "" }, Store: w.store, Now: time.Now,
		OpenBrowser: func(string) error { t.Error("a browser was opened"); return nil }}
	w.keep("tok", time.Hour)
	return w
}

func (w *world) keep(token string, left time.Duration) {
	w.t.Helper()
	err := w.store.Update(func(c *client.Credentials) {
		c.Current = w.url
		c.Sessions[w.url] = client.Session{Token: token, Subject: "ana@obs", ExpiresAt: time.Now().Add(left)}
	})
	if err != nil {
		w.t.Fatal(err)
	}
}

func (w *world) session() client.Session {
	w.t.Helper()
	c, err := w.store.Load()
	if err != nil {
		w.t.Fatal(err)
	}
	return c.Sessions[w.url]
}

func (w *world) run(input string, args ...string) (code int, out, errs string) {
	w.t.Helper()
	var o, e bytes.Buffer
	w.env.In, w.env.Out, w.env.Err = strings.NewReader(input), &o, &e
	ctx, cancel := context.WithTimeout(context.Background(), 10*time.Second)
	defer cancel()
	code = Run(ctx, w.env, args)
	return code, o.String(), e.String()
}

func answer(w http.ResponseWriter, status int, body string) {
	w.Header().Set("Content-Type", "application/json")
	w.WriteHeader(status)
	io.WriteString(w, body)
}

func TestLoginThroughTheBrowser(t *testing.T) {
	w := newWorld(t)
	var challenge string
	var ended atomic.Int32
	w.mux.HandleFunc("POST /api/iam/v1/auth/cli/token", func(rw http.ResponseWriter, r *http.Request) {
		var b struct {
			Code     string `json:"code"`
			Verifier string `json:"code_verifier"`
		}
		_ = json.NewDecoder(r.Body).Decode(&b)
		sum := sha256.Sum256([]byte(b.Verifier))
		if b.Code != "one-time" || base64.RawURLEncoding.EncodeToString(sum[:]) != challenge {
			answer(rw, 410, `{"detail":"no","code":"iam.cli_code_invalid"}`)
			return
		}
		answer(rw, 200, `{"token":"new","subject":"ana@obs","expires_at":"2099-01-01T00:00:00Z"}`)
	})
	w.mux.HandleFunc("POST /api/iam/v1/auth/logout", func(rw http.ResponseWriter, r *http.Request) {
		if r.Header.Get("Authorization") == "Bearer tok" {
			ended.Add(1)
		}
		rw.WriteHeader(204)
	})
	w.mux.HandleFunc("GET /cli", func(http.ResponseWriter, *http.Request) {})
	w.env.OpenBrowser = func(page string) error {
		u, _ := url.Parse(page)
		q := u.Query()
		challenge = q.Get("challenge")
		back := "http://127.0.0.1:" + q.Get("port") + "/callback?"
		// Another page cannot answer for the console without the state.
		resp, err := http.Get(back + "code=stolen&state=guess")
		if err != nil || resp.StatusCode != 400 {
			t.Errorf("a wrong state: %v %v", resp, err)
		}
		_, err = http.Get(back + url.Values{"code": {"one-time"}, "state": {q.Get("state")}}.Encode())
		return err
	}
	code, out, errs := w.run("", "login", w.url)
	if code != 0 || !strings.Contains(out, "as ana@obs") {
		t.Fatalf("%d %q %q", code, out, errs)
	}
	if w.session().Token != "new" || ended.Load() != 1 {
		t.Fatalf("kept %+v, ended the old session %d times", w.session(), ended.Load())
	}
	st, err := os.Stat(w.store.Path)
	if err != nil || st.Mode().Perm() != 0o600 {
		t.Fatalf("%v %v", st.Mode(), err)
	}
}

func TestLoginByPastingAndRefusal(t *testing.T) {
	w := newWorld(t)
	w.mux.HandleFunc("POST /api/iam/v1/auth/cli/token", func(rw http.ResponseWriter, _ *http.Request) {
		answer(rw, 200, `{"token":"pasted","subject":"ana@obs","expires_at":"2099-01-01T00:00:00Z"}`)
	})
	w.mux.HandleFunc("POST /api/iam/v1/auth/logout", func(rw http.ResponseWriter, _ *http.Request) { rw.WriteHeader(204) })
	code, _, errs := w.run("the-code\n", "login", "--no-browser")
	if code != 0 || w.session().Token != "pasted" || strings.Contains(errs, "port=") {
		t.Fatalf("%d %q", code, errs)
	}
	w.env.OpenBrowser = func(page string) error {
		u, _ := url.Parse(page)
		_, err := http.Get("http://127.0.0.1:" + u.Query().Get("port") + "/callback?error=access_denied&state=" + u.Query().Get("state"))
		return err
	}
	if code, _, errs := w.run("", "login"); code != 1 || !strings.Contains(errs, "refused") || w.session().Token != "pasted" {
		t.Fatalf("%d %q", code, errs)
	}
}

func TestSignedOutAndExpired(t *testing.T) {
	w := newWorld(t)
	w.keep("tok", -time.Minute)
	if code, _, errs := w.run("", "stations", "list"); code != 1 || !strings.Contains(errs, "kaldera login") {
		t.Fatalf("%d %q", code, errs)
	}
	if code, _, errs := w.run("", "stations", "list", "--url", "http://example.test"); code != 1 || !strings.Contains(errs, "not encrypted") {
		t.Fatalf("%d %q", code, errs)
	}
	w.env.Getenv = func(k string) string { return map[string]string{"KALDERA_TOKEN": "svc", "KALDERA_URL": w.url}[k] }
	w.mux.HandleFunc("GET /api/device/v1/stations/status", func(rw http.ResponseWriter, r *http.Request) {
		if r.Header.Get("Authorization") != "Bearer svc" {
			answer(rw, 401, `{}`)
			return
		}
		answer(rw, 200, `{"stations":[{"station_id":"ST01","status":"online","last_seen":"2026-01-01T00:00:00Z","pending_bytes":2048}]}`)
	})
	code, out, errs := w.run("", "stations", "list")
	if code != 0 || !strings.Contains(out, "ST01") || !strings.Contains(out, "2.0 kB") {
		t.Fatalf("%d %q %q", code, out, errs)
	}
	if code, _, _ := w.run("", "stations", "status", "ST99"); code != 1 {
		t.Fatal("an unknown station was found")
	}
}

func TestStepUpRepeatsTheRequestWithItsBody(t *testing.T) {
	w := newWorld(t)
	w.env.Interactive = true
	var bodies []string
	w.mux.HandleFunc("PUT /api/iam/v1/settings", func(rw http.ResponseWriter, r *http.Request) {
		b, _ := io.ReadAll(r.Body)
		bodies = append(bodies, r.Header.Get("Authorization")+" "+string(b))
		if r.Header.Get("Authorization") != "Bearer fresh" {
			answer(rw, 403, `{"detail":"second factor","code":"mfa_required"}`)
			return
		}
		answer(rw, 200, `{"version":2}`)
	})
	w.mux.HandleFunc("POST /api/iam/v1/auth/mfa/verify", func(rw http.ResponseWriter, r *http.Request) {
		b, _ := io.ReadAll(r.Body)
		if !strings.Contains(string(b), `"123456"`) {
			answer(rw, 401, `{"detail":"wrong","code":"iam.mfa_invalid"}`)
			return
		}
		answer(rw, 200, `{"token":"fresh","subject":"ana@obs","expires_at":"2099-01-01T00:00:00Z"}`)
	})
	code, out, errs := w.run("000000\n123 456\n", "api", "PUT", "iam/v1/settings", "--data", `{"a":1}`)
	if code != 0 || !strings.Contains(out, `"version": 2`) {
		t.Fatalf("%d %q %q", code, out, errs)
	}
	if want := []string{`Bearer tok {"a":1}`, `Bearer fresh {"a":1}`}; fmt.Sprint(bodies) != fmt.Sprint(want) || w.session().Token != "fresh" {
		t.Fatalf("%q", bodies)
	}
	w.env.Interactive = false
	w.keep("tok", time.Hour)
	if code, _, errs := w.run("", "api", "PUT", "iam/v1/settings", "--data", "{}"); code != 1 || !strings.Contains(errs, "kaldera login") {
		t.Fatalf("%d %q", code, errs)
	}
}

func TestRevokingAsksFirst(t *testing.T) {
	w := newWorld(t)
	revoked := 0
	w.mux.HandleFunc("GET /api/iam/v1/service-tokens", func(rw http.ResponseWriter, _ *http.Request) {
		answer(rw, 200, `{"tokens":[{"id":"tk1","principal":"device:ST01","issued_at":"2026-01-01T00:00:00Z","expires_at":"2099-01-01T00:00:00Z"}]}`)
	})
	w.mux.HandleFunc("DELETE /api/iam/v1/service-tokens/tk1", func(rw http.ResponseWriter, _ *http.Request) { revoked++; rw.WriteHeader(204) })
	if code, _, errs := w.run("", "tokens", "revoke", "tk1"); code != 1 || !strings.Contains(errs, "--yes") {
		t.Fatalf("%d %q", code, errs)
	}
	w.env.Interactive = true
	if code, _, errs := w.run("n\n", "tokens", "revoke", "tk1"); code != 1 || !strings.Contains(errs, "device:ST01") || revoked != 0 {
		t.Fatalf("%d %q, revoked %d", code, errs, revoked)
	}
	if code, _, _ := w.run("y\n", "tokens", "revoke", "tk1"); code != 0 || revoked != 1 {
		t.Fatalf("%d, revoked %d", code, revoked)
	}
	w.env.Interactive = false
	if code, _, _ := w.run("", "tokens", "revoke", "--yes", "tk1"); code != 0 || revoked != 2 {
		t.Fatalf("%d, revoked %d", code, revoked)
	}
}

func TestIssuedTokenIsAloneOnTheOutput(t *testing.T) {
	w := newWorld(t)
	w.mux.HandleFunc("POST /api/iam/v1/service-tokens", func(rw http.ResponseWriter, r *http.Request) {
		var b map[string]any
		_ = json.NewDecoder(r.Body).Decode(&b)
		if b["subject"] != "ST01" || b["kind"] != "device" || b["ttl_hours"] != float64(24*30) {
			t.Errorf("%v", b)
		}
		answer(rw, 201, `{"token":"secret","principal":"device:ST01","expires_at":"2099-01-01T00:00:00Z"}`)
	})
	if code, out, errs := w.run("", "tokens", "issue", "ST01", "--days", "30"); code != 0 || out != "secret\n" || strings.Contains(errs, "secret") {
		t.Fatalf("%d %q %q", code, out, errs)
	}
}

func TestFollowingLogsPrintsEachLineOnce(t *testing.T) {
	w := newWorld(t)
	prev := pollEvery
	pollEvery = time.Millisecond
	t.Cleanup(func() { pollEvery = prev })
	base := time.Now().Add(-time.Minute).UTC()
	line := func(s int, text string) string {
		b, _ := json.Marshal(map[string]any{"time": base.Add(time.Duration(s) * time.Second), "service": "agent", "station": "ST01", "level": "info", "message": text, "fields": map[string]string{}})
		return string(b)
	}
	ctx, cancel := context.WithTimeout(context.Background(), 10*time.Second)
	defer cancel()
	polls := 0
	w.mux.HandleFunc("GET /api/logs/v1/logs/lines", func(rw http.ResponseWriter, r *http.Request) {
		if r.URL.Query().Get("station") != "ST01" {
			t.Errorf("%s", r.URL)
		}
		if r.URL.Query().Get("direction") == "backward" {
			answer(rw, 200, `{"lines":[`+line(2, "two")+","+line(1, "one")+`],"truncated":true}`)
			return
		}
		polls++
		switch polls {
		case 1:
			answer(rw, 503, `{"detail":"away"}`)
		case 2:
			answer(rw, 200, `{"lines":[`+line(2, "two")+","+line(4, "four")+`]}`)
		case 3: // three arrives after four
			answer(rw, 200, `{"lines":[`+line(2, "two")+","+line(3, "three \\u001b[2J")+","+line(4, "four")+`]}`)
		default:
			cancel()
			answer(rw, 200, `{"lines":[]}`)
		}
	})
	var out, errs bytes.Buffer
	w.env.In, w.env.Out, w.env.Err = strings.NewReader(""), &out, &errs
	if code := Run(ctx, w.env, []string{"logs", "ST01", "-f"}); code != 0 {
		t.Fatalf("%d %q", code, errs.String())
	}
	var got []string
	for l := range strings.Lines(out.String()) {
		_, text, _ := strings.Cut(strings.TrimSpace(l), "agent  ")
		got = append(got, strings.Fields(text)[0])
	}
	if strings.Join(got, " ") != "one two four three" || !strings.Contains(errs.String(), "trying again") {
		t.Fatalf("%q %q", got, errs.String())
	}
}

func TestPublishSignsTheBuild(t *testing.T) {
	w := newWorld(t)
	dir := t.TempDir()
	priv, pub, err := release.GenerateKey()
	if err != nil {
		t.Fatal(err)
	}
	key, file := filepath.Join(dir, "release.key"), filepath.Join(dir, "agent")
	for p, text := range map[string]string{key: priv, file: "the build"} {
		if err := os.WriteFile(p, []byte(text), 0o600); err != nil {
			t.Fatal(err)
		}
	}
	w.mux.HandleFunc("POST /api/fleet/v1/releases", func(rw http.ResponseWriter, r *http.Request) {
		b, _ := io.ReadAll(r.Body)
		k, err := release.ParsePublicKeys(pub)
		if err != nil {
			t.Error(err)
		}
		sum := fmt.Sprintf("%x", sha256.Sum256(b))
		h := r.Header
		if err := release.Verify(k, h.Get("X-Release-Flavor"), h.Get("X-Release-Version"), h.Get("X-Release-Platform"), sum, h.Get("X-Release-Signature")); err != nil || string(b) != "the build" {
			t.Errorf("%v %q", err, b)
		}
		answer(rw, 201, `{}`)
	})
	if code, out, errs := w.run("", "releases", "publish", file, "--version", "0.2.0", "--platform", "linux-arm64", "--key", key); code != 0 || !strings.Contains(out, "standard agent 0.2.0") {
		t.Fatalf("%d %q %q", code, out, errs)
	}
	if code, _, _ := w.run("", "releases", "publish", file, "--version", "0.2.0", "--platform", "linux-arm64"); code != 2 {
		t.Fatal("published without a signature")
	}
}

func TestUsage(t *testing.T) {
	w := newWorld(t)
	for _, args := range [][]string{{"nothing"}, {"stations"}, {"stations", "status"}, {"logs", "--since", "400h"}, {"api", "nowhere"}, {"api", "FETCH", "iam/v1/me"}, {"tokens", "issue", "x", "--wrong"}} {
		if code, _, errs := w.run("", args...); code != 2 || errs == "" {
			t.Errorf("%v: %d %q", args, code, errs)
		}
	}
	for _, c := range commands() {
		if code, out, _ := w.run("", append(strings.Fields(c.name), "--help")...); code != 0 || !strings.Contains(out, "--json") {
			t.Errorf("%s --help: %d %q", c.name, code, out)
		}
	}
	if code, out, _ := w.run("", "api", "list", "acknowledge", "alarm"); code != 0 || !strings.Contains(out, "alarms/v1/alarms/{id}/acknowledge") {
		t.Errorf("%d %q", code, out)
	}
}

func TestCleanKeepsTheTerminalSafe(t *testing.T) {
	if got := clean("a\x1b]0;x\x07b\u009bc\u202ed\te"); got != "a]0;xbcd e" {
		t.Errorf("%q", got)
	}
	if got := escapeJSON("{\"a\":\"\u009b\"}\n"); got != "{\"a\":\"\\u009b\"}\n" {
		t.Errorf("%q", got)
	}
}

func TestAWebPageIsNotAnAnswer(t *testing.T) {
	w := newWorld(t)
	w.mux.HandleFunc("/", func(rw http.ResponseWriter, _ *http.Request) {
		rw.Header().Set("Content-Type", "text/html; charset=utf-8")
		io.WriteString(rw, "<html></html>")
	})
	if code, out, errs := w.run("", "api", "GET", "/v1/alarms"); code != 2 || out != "" || !strings.Contains(errs, `no service "v1"`) {
		t.Errorf("a path without its service: %d %q %q", code, out, errs)
	}
	for _, args := range [][]string{{"api", "alarms/v1/alarms"}, {"whoami"}} {
		if code, out, errs := w.run("", args...); code != 1 || out != "" || !strings.Contains(errs, "web page") {
			t.Errorf("%v: %d %q %q", args, code, out, errs)
		}
	}
}

func TestLogsSaysWhenThereAreNone(t *testing.T) {
	w := newWorld(t)
	w.mux.HandleFunc("GET /api/logs/v1/logs/lines", func(rw http.ResponseWriter, _ *http.Request) {
		answer(rw, 200, `{"lines":[],"truncated":false}`)
	})
	if code, out, errs := w.run("", "logs", "ST01", "--since", "90m"); code != 0 || out != "" || !strings.Contains(errs, "in the last 1 h 30 min") {
		t.Errorf("%d %q %q", code, out, errs)
	}
}
