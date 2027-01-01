package main

import (
	"bytes"
	"log/slog"
	"strings"
	"testing"

	"github.com/openkaldera/kaldera/shared/logging"
)

func TestRefusedHeartbeatsAreLoggedForTheStation(t *testing.T) {
	srv := testService(t)
	var buf bytes.Buffer
	was := slog.Default()
	slog.SetDefault(slog.New(logging.JSON(&buf, slog.LevelInfo)))
	defer slog.SetDefault(was)
	call(t, srv, "POST", "/v1/stations/ST01/heartbeat", "not-a-token-0001", `{}`)
	call(t, srv, "POST", "/v1/stations/ST01/heartbeat", "device-token-2", `{}`)
	call(t, srv, "POST", "/v1/stations/ST01/heartbeat", "device-token-1", `{}`)
	call(t, srv, "GET", "/v1/stations/ST01/desired-state", "viewer-token-1", "")
	srv.Close() // waits for the handlers, which log after they answer
	out := buf.String()
	if strings.Count(out, `"msg":"agent request"`) != 2 || !strings.Contains(out, `"status":401`) || !strings.Contains(out, `"status":403`) || strings.Contains(out, "vera") {
		t.Fatalf("want the two refused heartbeats only:\n%s", out)
	}
}
