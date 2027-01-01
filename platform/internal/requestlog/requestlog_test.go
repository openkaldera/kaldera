package requestlog

import (
	"bytes"
	"encoding/json"
	"io"
	"log/slog"
	"net/http/httptest"
	"strings"
	"testing"
	"time"

	"github.com/openkaldera/kaldera/contracts/go/wire"
)

func TestWhichRequestsAreWritten(t *testing.T) {
	var buf bytes.Buffer
	was := slog.Default()
	slog.SetDefault(slog.New(slog.NewJSONHandler(&buf, nil)))
	defer slog.SetDefault(was)
	for _, c := range []struct {
		name, caller, via string
		asked             bool
		status            int
		want              bool
	}{
		{"a person's refusal", "user:a@x", "", false, 403, false},
		{"a person who asked", "user:a@x", "", true, 200, true},
		{"a program's success", "service:x", "", false, 200, false},
		{"a program's refusal", "service:x", "", false, 400, true},
		{"an app's refusal", "user:a@x", "app:map", false, 403, true},
		{"a station", "device:ST01", "", true, 400, false},
		{"no valid token", "", "", false, 401, false},
		{"no valid token, asked", "", "", true, 401, true},
	} {
		buf.Reset()
		r := httptest.NewRequest("POST", "/v1/things?token=hidden&b=2", strings.NewReader("12345"))
		r.Header.Set("Authorization", "Bearer hidden")
		if c.asked {
			r.Header.Set(wire.LogRequestHeader, "1")
		}
		r, e := Watch(r)
		if c.caller != "" {
			Caller(r.Context(), c.caller, c.via)
		}
		_, _ = io.ReadAll(r.Body)
		if c.status >= 400 {
			e.Refusal([]byte(`{"code":"invalid_field","detail":"b is wrong","field":"b"}`))
		}
		e.Done(r, "r1", c.status)
		if got := buf.Len() > 0; got != c.want {
			t.Errorf("%s: written %v", c.name, got)
		}
		if !c.want {
			continue
		}
		var l struct {
			Msg, Level, Code, Error, Field, Caller, Via string
			Query                                       []string
			BodyBytes                                   int `json:"body_bytes"`
		}
		if err := json.Unmarshal(buf.Bytes(), &l); err != nil {
			t.Fatal(err)
		}
		if l.Msg != Message || l.BodyBytes != 5 || l.Caller != c.caller || l.Via != c.via || strings.Join(l.Query, ",") != "b,token" || (c.status >= 400) != (l.Field == "b" && l.Level == "WARN") {
			t.Errorf("%s: %s", c.name, buf.String())
		}
		if strings.Contains(buf.String(), "hidden") {
			t.Errorf("%s: a value was written: %s", c.name, buf.String())
		}
	}
}

func TestLimit(t *testing.T) {
	var l limiter
	at := time.Unix(600, 0)
	n := 0
	for range PerMinute + 50 {
		if l.allow("service:x", at) {
			n++
		}
	}
	if n != PerMinute || !l.allow("service:y", at) || !l.allow("service:x", at.Add(time.Minute)) {
		t.Errorf("%d lines in a minute", n)
	}
}
