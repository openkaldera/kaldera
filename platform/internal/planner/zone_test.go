package planner

import (
	"context"
	"net/http"
	"net/http/httptest"
	"testing"
	"time"
)

func TestDaysFollowTheObservatorysZone(t *testing.T) {
	fx := newFixture(t)
	ctx := context.Background()
	answer, status := `{"settings":{"defaults":{"time_zone":"Pacific/Auckland"}}}`, 200
	iam := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, _ *http.Request) {
		w.WriteHeader(status)
		_, _ = w.Write([]byte(answer))
	}))
	defer iam.Close()
	fx.svc.IAM = iam.URL
	fx.clock = time.Date(2026, 11, 2, 20, 0, 0, 0, time.UTC)
	sync := func(ok bool, day string) {
		t.Helper()
		if err := fx.svc.SyncZone(ctx); (err == nil) != ok {
			t.Fatalf("%s (%d): %v", answer, status, err)
		}
		if got := fx.svc.today(); got != day {
			t.Fatalf("%s (%d): today is %s, want %s", answer, status, got, day)
		}
	}

	if d := fx.svc.today(); d != "2026-11-02" {
		t.Fatalf("before IAM answered, days are UTC's: %s", d)
	}
	sync(true, "2026-11-03")
	c := &call{Call: fx.svc.server().Job(ctx, "service:planner"), s: fx.svc, today: fx.svc.today()}
	if at := c.performedAt("2026-11-02"); at != "2026-11-01T23:00:00Z" {
		t.Errorf("noon of the day in Auckland: %s", at)
	}

	answer, status = `{"detail":"no"}`, 503
	sync(false, "2026-11-03")
	answer, status = `{"settings":{"defaults":{"time_zone":"Mars/Olympus"}}}`, 200
	sync(false, "2026-11-03")

	restarted := &Service{Store: fx.svc.Store, Now: fx.svc.Now}
	if err := restarted.LoadZone(ctx); err != nil || restarted.today() != "2026-11-03" {
		t.Fatalf("a restart without IAM lost the zone: %s, %v", restarted.today(), err)
	}

	answer = `{"settings":{"defaults":{"time_zone":""}}}`
	sync(true, "2026-11-02")
}
