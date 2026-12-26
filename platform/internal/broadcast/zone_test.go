package broadcast

import (
	"context"
	"net/http"
	"net/http/httptest"
	"testing"
)

func TestObservatoryZone(t *testing.T) {
	fx := newFixture(t)
	answer, status := `{"version":3,"settings":{"observatory":{},"defaults":{"time_zone":"Europe/Rome"}}}`, 200
	iam := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.URL.Path != "/v1/settings/public" {
			t.Errorf("asked %s", r.URL.Path)
		}
		w.WriteHeader(status)
		_, _ = w.Write([]byte(answer))
	}))
	defer iam.Close()
	fx.svc.IAM = iam.URL
	policy := func() map[string]any { return fx.must(200, "GET", "/v1/settings", operatorTok, nil) }
	if z := policy()["observatory_timezone"]; z != "UTC" {
		t.Fatalf("before IAM answered: %v", z)
	}
	if err := fx.svc.SyncZone(context.Background()); err != nil {
		t.Fatal(err)
	}
	s := policy()
	if s["observatory_timezone"] != "Europe/Rome" || s["default_timezone"] != "Asia/Jakarta" {
		t.Fatalf("a named zone stays, the observatory's is read: %v", s)
	}

	s["default_timezone"] = ""
	s["quiet_hours"] = map[string]any{"enabled": true, "start": "21:00", "end": "06:00", "timezone": ""}
	s["observatory_timezone"] = "Asia/Tokyo"
	if s = fx.must(200, "PUT", "/v1/settings", adminTok, s); s["default_timezone"] != "" || s["observatory_timezone"] != "Europe/Rome" {
		t.Fatalf("saved: %v", s)
	}
	_ = fx.svc.Store.Read(context.Background(), func(x tx) error {
		if p := getSettings(x); p.QuietHours.Timezone != "Europe/Rome" || p.DefaultTimezone != "Europe/Rome" {
			t.Errorf("acted on: %+v", p)
		}
		return nil
	})
	b := fx.must(201, "POST", "/v1/broadcasts", adminTok, map[string]any{"title": "Zone"})
	if b["timezone"] != "Europe/Rome" {
		t.Fatalf("a new broadcast: %v", b["timezone"])
	}
	b = fx.must(201, "POST", "/v1/broadcasts", adminTok, map[string]any{"title": "Zone", "timezone": "Pacific/Auckland"})
	if b["timezone"] != "Pacific/Auckland" {
		t.Fatalf("a named zone: %v", b["timezone"])
	}
	for _, z := range []string{"Local", "Mars/Olympus", "../etc/passwd"} {
		fx.refused(400, "must be an IANA time zone", "POST", "/v1/broadcasts", adminTok, map[string]any{"title": "Zone", "timezone": z})
	}

	for _, c := range []struct {
		answer string
		status int
	}{{`{}`, 200}, {`oops`, 200}, {`{"detail":"no"}`, 503}, {`{"settings":{"defaults":{"time_zone":"Mars/Olympus"}}}`, 200}} {
		answer, status = c.answer, c.status
		if err := fx.svc.SyncZone(context.Background()); err == nil {
			t.Errorf("%s (%d) was taken", c.answer, c.status)
		}
		if z := policy()["observatory_timezone"]; z != "Europe/Rome" {
			t.Fatalf("the last known zone was lost to %s: %v", c.answer, z)
		}
	}
	answer, status = `{"settings":{"defaults":{"time_zone":""}}}`, 200
	if err := fx.svc.SyncZone(context.Background()); err != nil || policy()["observatory_timezone"] != "UTC" {
		t.Fatalf("an observatory without a zone counts in UTC: %v", err)
	}
}
