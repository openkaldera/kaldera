package agentlog

import (
	"bytes"
	"encoding/json"
	"io"
	"log/slog"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"time"

	"github.com/openkaldera/kaldera/contracts/go/wire"
	"github.com/openkaldera/kaldera/platform/internal/apierr"
	"github.com/openkaldera/kaldera/platform/internal/auth"
	"github.com/openkaldera/kaldera/platform/internal/server"
	"github.com/openkaldera/kaldera/platform/internal/signedtoken"
	"github.com/openkaldera/kaldera/shared/logging"
)

var (
	device = auth.Token{Token: "secret-token", Principal: "device:ST01", Subject: "ST01", Kind: signedtoken.KindDevice}
	person = auth.Token{Principal: "user:a@example.org", Subject: "a@example.org", Kind: signedtoken.KindUser}
)

func run(t *testing.T, header bool, h http.HandlerFunc) map[string]any {
	t.Helper()
	lines = limiter{}
	var buf bytes.Buffer
	was := slog.Default()
	slog.SetDefault(slog.New(logging.JSON(&buf, slog.LevelInfo)))
	defer slog.SetDefault(was)
	r := httptest.NewRequest("POST", "/v1/batches", strings.NewReader("12345"))
	r.Header.Set("Authorization", "Bearer secret-token")
	if header {
		r.Header.Set(wire.LogRequestHeader, "1")
	}
	server.Middleware("ingest", Handler(h)).ServeHTTP(httptest.NewRecorder(), r)
	if strings.Contains(buf.String(), "secret-token") {
		t.Errorf("the token is in the log: %s", buf.String())
	}
	for _, l := range strings.Split(buf.String(), "\n") {
		var m map[string]any
		if json.Unmarshal([]byte(l), &m) == nil && m["msg"] == Message {
			return m
		}
	}
	return nil
}

func TestWhatIsLogged(t *testing.T) {
	accepted := func(w http.ResponseWriter, r *http.Request) {
		_, _ = io.ReadAll(r.Body)
		Caller(r.Context(), device)
		Result(r.Context(), wire.BatchResult{Accepted: 3})
	}
	if l := run(t, false, accepted); l != nil {
		t.Errorf("a request that succeeded was logged unasked: %v", l)
	}
	if l := run(t, true, accepted); l == nil || l["level"] != "info" || l["station"] != "ST01" || l["accepted"] != 3.0 || l["body_bytes"] != 5.0 || l["request_id"] == "" {
		t.Errorf("asked for: %v", l)
	}

	l := run(t, false, func(w http.ResponseWriter, r *http.Request) {
		Caller(r.Context(), device)
		Result(r.Context(), wire.BatchResult{Accepted: 1, Rejected: 2, Rejections: []wire.Rejection{{Reason: "unknown_channel", ChannelID: "so2", Count: 2}}})
	})
	if l == nil || l["level"] != "warn" || l["rejected"] != 2.0 || len(l["rejections"].([]any)) != 1 {
		t.Errorf("rejected readings: %v", l)
	}

	l = run(t, false, func(w http.ResponseWriter, r *http.Request) {
		Station(r.Context(), "ST01")
		apierr.Error(w, "unauthorized", http.StatusUnauthorized)
	})
	if l == nil || l["level"] != "warn" || l["status"] != 401.0 || l["code"] != "unauthenticated" || l["error"] != "unauthorized" || l["caller"] != nil {
		t.Errorf("no valid token: %v", l)
	}

	l = run(t, true, func(w http.ResponseWriter, r *http.Request) {
		Station(r.Context(), "ST01")
		Caller(r.Context(), person)
		apierr.Error(w, "forbidden", http.StatusForbidden)
	})
	if l != nil {
		t.Errorf("a person's request: %v", l)
	}

	l = run(t, true, func(w http.ResponseWriter, r *http.Request) {
		Station(r.Context(), `x","station":"ST02`)
		apierr.Error(w, "forbidden", http.StatusForbidden)
	})
	if l != nil {
		t.Errorf("a name no station has: %v", l)
	}
}

func TestLimits(t *testing.T) {
	var l limiter
	now := time.Unix(1_800_000_000, 0)
	count := func(station string, known bool, at time.Time) (n int) {
		for range 2 * PerMinute {
			if l.allow(station, known, at) {
				n++
			}
		}
		return n
	}
	if n := count("ST01", true, now); n != PerMinute {
		t.Errorf("one station: %d", n)
	}
	if n := count("ST02", true, now); n != PerMinute {
		t.Errorf("another station: %d", n)
	}
	if n := count("ST01", false, now) + count("ST03", false, now); n != UnknownPerMinute {
		t.Errorf("without a token: %d", n)
	}
	if !l.allow("ST01", true, now.Add(time.Minute)) {
		t.Error("the next minute starts afresh")
	}
}
