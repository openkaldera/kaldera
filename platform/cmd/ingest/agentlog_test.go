package main

import (
	"bytes"
	"log/slog"
	"net/http/httptest"
	"strings"
	"testing"

	"github.com/openkaldera/kaldera/platform/internal/agentlog"
	"github.com/openkaldera/kaldera/shared/logging"
)

// A refused upload names its station in the log, whether the platform knows it from the body or from the token.
func TestRefusedUploadsAreLoggedForTheStation(t *testing.T) {
	h := testHandler(t)
	batches, files := agentlog.Handler(h.postBatch), agentlog.Handler(h.postSegment)
	for _, c := range []struct {
		name, path, token, body string
		want                    []string
	}{
		{"wrong token", "/v1/batches", "not-a-token-0001", `{"station_id":"ST01"}`, []string{`"station":"ST01"`, `"status":401`}},
		{"not JSON", "/v1/batches", "device-st01-0001", `{`, []string{`"station":"ST01"`, `"status":400`, `"caller":"device:ST01"`, "bad batch"}},
		{"another station's token", "/v1/batches", "gateway-a-00001", `{"station_id":"ST01"}`, []string{`"station":"ST01"`, `"status":403`, `"caller":"device:gw-a"`}},
		{"a file", "/v1/segments:upload", "device-st01-0001", "", []string{`"station":"ST01"`, `"status":503`}},
	} {
		var buf bytes.Buffer
		was := slog.Default()
		slog.SetDefault(slog.New(logging.JSON(&buf, slog.LevelInfo)))
		handle := batches
		if strings.Contains(c.path, "segments") {
			handle = files
		}
		handle(httptest.NewRecorder(), request("POST", c.path, c.token, nil, c.body))
		slog.SetDefault(was)
		for _, w := range append(c.want, `"msg":"agent request"`, `"level":"warn"`) {
			if !strings.Contains(buf.String(), w) {
				t.Errorf("%s: no %s in %s", c.name, w, buf.String())
			}
		}
	}
}
