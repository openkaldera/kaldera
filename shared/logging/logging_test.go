package logging

import (
	"bytes"
	"encoding/json"
	"errors"
	"log/slog"
	"strings"
	"testing"
	"time"
)

func TestJSON(t *testing.T) {
	var out bytes.Buffer
	log := slog.New(JSON(&out, slog.LevelInfo)).With("service", "gas")
	log.Debug("hidden")
	log.Warn("upload failed", "err", errors.New("status 401"), "request_id", "r1", "wait", 1500*time.Millisecond,
		"since", time.Date(2026, 12, 26, 20, 0, 0, 0, time.FixedZone("", 7*3600)))
	if strings.Count(out.String(), "\n") != 1 {
		t.Fatalf("not one line:\n%s", out.String())
	}
	var got map[string]any
	if err := json.Unmarshal(out.Bytes(), &got); err != nil {
		t.Fatal(err)
	}
	stamp, _ := got["time"].(string)
	if _, err := time.Parse(time.RFC3339Nano, stamp); err != nil || !strings.HasSuffix(stamp, "Z") {
		t.Errorf("time %q is not RFC 3339 in UTC", stamp)
	}
	for k, want := range map[string]string{
		"level": "warn", "service": "gas", "msg": "upload failed", "error": "status 401", "request_id": "r1",
		"wait": "1.5s", "since": "2026-12-26T13:00:00Z",
	} {
		if got[k] != want {
			t.Errorf("%s = %v, want %s", k, got[k], want)
		}
	}
}

func TestLevelNames(t *testing.T) {
	for l, want := range map[slog.Level]string{-8: "debug", -4: "debug", 0: "info", 2: "info", 4: "warn", 8: "error", 12: "error"} {
		if got := Level(l); got != want {
			t.Errorf("%v = %s, want %s", l, got, want)
		}
	}
}
