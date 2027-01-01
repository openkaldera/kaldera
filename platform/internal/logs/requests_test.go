package logs

import (
	"encoding/json"
	"fmt"
	"net/http"
	"strings"
	"testing"
	"time"
)

func TestAgentRequests(t *testing.T) {
	t0 := now.Add(-time.Minute).UnixNano()
	f := &fakeLoki{body: func(*http.Request) string {
		var res []string
		for i, l := range []struct{ service, line string }{
			{"ingest", `{"time":"x","level":"warn","service":"ingest","msg":"agent request","station":"ST01","request_id":"r1","method":"POST","path":"/v1/batches","status":200,"duration_ms":4,"body_bytes":90,"caller":"device:ST01","accepted":1,"rejected":2,"rejections":[{"reason":"unknown_channel","channel_id":"so2","count":2,"detail":"unknown channel so2"}]}`},
			{"device", `{"level":"warn","msg":"agent request","station":"ST01","request_id":"r2","method":"POST","path":"/v1/stations/ST01/heartbeat","status":401,"duration_ms":1,"body_bytes":0,"code":"unauthenticated","error":"unauthorized"}`},
			{"device", `{"level":"warn","msg":"agent request","station":"ST02","request_id":"r3"}`},
			{"device", `not json`},
		} {
			ln, _ := json.Marshal(l.line)
			res = append(res, fmt.Sprintf(`{"stream":{"service":%q},"values":[["%d",%s]]}`, l.service, t0+int64(i), ln))
		}
		return `{"status":"success","data":{"resultType":"streams","result":[` + strings.Join(res, ",") + `]}}`
	}}
	h := setup(t, f)
	const path = "/v1/logs/agent-requests?station=ST01"

	rec := get(h, limitedToken, path+"&outcome=problems&limit=10")
	if rec.Code != 200 {
		t.Fatalf("%d %s", rec.Code, rec.Body)
	}
	var out agentRequestsOut
	if err := json.Unmarshal(rec.Body.Bytes(), &out); err != nil {
		t.Fatal(err)
	}
	if len(out.Requests) != 2 || out.Truncated {
		t.Fatalf("%+v", out)
	}
	hb, b := out.Requests[0], out.Requests[1]
	if hb.Service != "device" || hb.Status != 401 || hb.Code != "unauthenticated" || hb.Error != "unauthorized" || hb.Accepted != nil {
		t.Errorf("heartbeat %+v", hb)
	}
	if b.Service != "ingest" || b.Accepted == nil || *b.Accepted != 1 || *b.Rejected != 2 || len(b.Rejections) != 1 || b.Rejections[0].Count != 2 ||
		b.Time != time.Unix(0, t0).UTC().Format(time.RFC3339Nano) {
		t.Errorf("batch %+v", b)
	}
	if q := f.last().URL.Query().Get("query"); q != `{service=~"ingest|device|logs", level=~"warn"} |= "\"msg\":\"agent request\"" |= "\"station\":\"ST01\""` {
		t.Errorf("query %s", q)
	}

	for _, c := range []struct {
		token, path string
		want        int
	}{
		{"", path, 401},
		{limitedToken, "/v1/logs/agent-requests?station=ST02", 403},
		{adminToken, "/v1/logs/agent-requests", 400},
		{adminToken, "/v1/logs/agent-requests?station=ST01%22", 400},
		{adminToken, path + "&outcome=some", 400},
		{adminToken, path + "&limit=0", 400},
		{adminToken, path + "&start=yesterday", 400},
	} {
		if rec := get(h, c.token, c.path); rec.Code != c.want {
			t.Errorf("%s: %d, want %d", c.path, rec.Code, c.want)
		}
	}
	f.status = 500
	if rec := get(h, adminToken, path); rec.Code != 502 {
		t.Errorf("loki down: %d", rec.Code)
	}
}
