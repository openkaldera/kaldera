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

func TestAPIRequests(t *testing.T) {
	t0 := now.Add(-time.Minute).UnixNano()
	f := &fakeLoki{body: func(r *http.Request) string {
		lines := []string{`{"level":"warn","msg":"api request","request_id":"r1","method":"POST","path":"/v1/events","query":["dry_run"],"status":400,"duration_ms":4,"body_bytes":90,"caller":"user:me@x.test","via":"app:map","code":"invalid_field","error":"type is wrong","field":"type"}`,
			`{"level":"info","msg":"api request","request_id":"r2","method":"GET","path":"/v1/events","status":200,"caller":"user:me@x.test.evil"}`}
		var vals []string
		for i, l := range lines {
			b, _ := json.Marshal(l)
			vals = append(vals, fmt.Sprintf(`["%d",%s]`, t0+int64(i), b))
		}
		return `{"status":"success","data":{"resultType":"streams","result":[{"stream":{"service":"events"},"values":[` + strings.Join(vals, ",") + `]}]}}`
	}}
	h := setup(t, f)
	const path = "/v1/logs/requests"
	var out struct {
		Requests []APIRequest `json:"requests"`
	}
	rec := get(h, adminToken, path+"?caller=user:me@x.test&service=events&outcome=problems&request_id=r1")
	if rec.Code != 200 || json.Unmarshal(rec.Body.Bytes(), &out) != nil || len(out.Requests) != 1 {
		t.Fatalf("%d %s", rec.Code, rec.Body)
	}
	if a := out.Requests[0]; a.Service != "events" || a.Code != "invalid_field" || a.Field != "type" || a.Via != "app:map" || a.Query[0] != "dry_run" {
		t.Errorf("%+v", a)
	}
	if q := f.last().URL.Query().Get("query"); q != `{service=~"events", level=~"warn", station=""} |= "\"msg\":\"api request\"" |= "\"caller\":\"user:me@x.test\"" |= "\"request_id\":\"r1\""` {
		t.Errorf("query %s", q)
	}
	if rec := get(h, adminToken, path+"?caller=*"); rec.Code != 200 || strings.Count(rec.Body.String(), "request_id") != 2 {
		t.Errorf("everyone: %d %s", rec.Code, rec.Body)
	}
	if rec := get(h, readerToken, path); rec.Code != 200 || !strings.Contains(f.last().URL.Query().Get("query"), `caller`) {
		t.Errorf("own: %d %s", rec.Code, rec.Body)
	}
	for _, c := range []struct {
		token, path string
		want        int
	}{
		{"", path, 401},
		{readerToken, path + "?caller=*", 403},
		{readerToken, path + "?caller=service:rsam", 403},
		{adminToken, path + `?caller=user:a%22b`, 400},
		{adminToken, path + "?caller=device:ST01", 400},
		{adminToken, path + "?service=a%7C.*", 400},
		{adminToken, path + "?request_id=a%22", 400},
		{adminToken, path + "?limit=5000", 400},
	} {
		if rec := get(h, c.token, c.path); rec.Code != c.want {
			t.Errorf("%s: %d, want %d", c.path, rec.Code, c.want)
		}
	}
}
