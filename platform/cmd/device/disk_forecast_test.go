package main

import (
	"encoding/json"
	"net/http"
	"strings"
	"testing"
	"time"

	"github.com/openkaldera/kaldera/contracts/go/wire"
	"github.com/openkaldera/kaldera/platform/internal/devicestore"
)

const gb = int64(1_000_000_000)

// diskHours is a 100 GB disk by the hour; used gives the gigabytes at each.
func diskHours(hours int, used func(h int) float64) []devicestore.DiskUse {
	out := make([]devicestore.DiskUse, hours)
	for h := range out {
		out[h] = devicestore.DiskUse{Hour: time.Date(2026, 5, 1, h, 0, 0, 0, time.UTC), Used: int64(used(h) * float64(gb)), Total: 100 * gb}
	}
	return out
}

func TestDiskForecast(t *testing.T) {
	perHour := func(from, perDay float64) func(int) float64 {
		return func(h int) float64 { return from + perDay*float64(h)/24 }
	}
	for name, c := range map[string]struct {
		h    []devicestore.DiskUse
		days float64 // 0 for no forecast
	}{
		"steady":               {diskHours(73, perHour(50, 5)), 7},
		"under a day":          {diskHours(20, perHour(50, 5)), 0},
		"not filling":          {diskHours(73, perHour(50, 0)), 0},
		"emptying":             {diskHours(73, perHour(50, -0.4)), 0},
		"far away":             {diskHours(73, perHour(50, 0.1)), 0},
		"one large copy":       {diskHours(73, func(h int) float64 { return map[bool]float64{false: 50, true: 70}[h > 40] }), 0},
		"stopped filling":      {diskHours(73, func(h int) float64 { return min(70, 50+float64(h)) }), 0},
		"cleaned once by hand": {diskHours(97, func(h int) float64 { return map[bool]float64{true: 90, false: 20 + 10*float64(h-48)/24}[h < 48] }), 6},
		// Recordings that fill 20 GB a day and are cleaned every night never fill the disk.
		"cleaned every night": {diskHours(300, func(h int) float64 { return 60 + 20*float64(h%24)/24 }), 0},
		// The same, with what is left growing by 1 GB a day: the last peak of 90.2 GB was 12 hours ago.
		"cleaned, yet growing": {diskHours(300, func(h int) float64 { return 60 + float64(h/24) + 20*float64(h%24)/24 }), 9.3},
	} {
		f := forecastDisk(c.h)
		switch {
		case c.days == 0 && f != nil:
			t.Errorf("%s: %+v, want none", name, *f)
		case c.days != 0 && (f == nil || f.Days < c.days-0.2 || f.Days > c.days+0.2):
			t.Errorf("%s: %+v, want %g days", name, f, c.days)
		}
	}
	grown := diskHours(73, perHour(50, 5))
	for i := 60; i < len(grown); i++ {
		grown[i].Total = 200 * gb
	}
	if f := forecastDisk(grown); f != nil {
		t.Errorf("a larger disk since 13 hours: %+v", *f)
	}
}

func TestDiskAlarmHoldsBetweenItsLimits(t *testing.T) {
	filling := func(from float64) []devicestore.DiskUse {
		return diskHours(97, func(h int) float64 { return from + 5*float64(h)/24 })
	}
	for name, c := range map[string]struct {
		h     []devicestore.DiskUse
		level string
	}{
		"8 days away":                      {filling(40), ""},
		"5 days away":                      {filling(55), "watch"},
		"a day and a half away":            {filling(72), "warning"},
		"cleaned up in the hour before":    {append(filling(55)[:96], devicestore.DiskUse{Hour: time.Date(2026, 5, 5, 0, 0, 0, 0, time.UTC), Used: 20 * gb, Total: 100 * gb}), ""},
		"within its limit for an hour now": {diskHours(97, func(h int) float64 { return 45 + 5*float64(h)/24 + 0.1 }), ""},
	} {
		if got := diskStateOf(c.h); got.level != c.level {
			t.Errorf("%s: level %q with %+v, want %q", name, got.level, got.now, c.level)
		}
	}
}

func TestDiskHasOneAlarm(t *testing.T) {
	full := func(percent int64) []computerAlarm {
		var samples []wire.ComputerSample
		for i := range computerHeld {
			samples = append(samples, wire.ComputerSample{Time: time.Date(2026, 5, 4, 0, i, 0, 0, time.UTC), DiskUsed: percent, DiskTotal: 100})
		}
		return computerAlarmsOf("ST01", samples)
	}
	soon := diskStateOf(diskHours(73, func(h int) float64 { return 76 + 5*float64(h)/24 }))
	if got := withDisk(full(50), "ST01", soon); len(got) != 1 || got[0].ID != "ST01.disk" || got[0].Level != "warning" || got[0].Unit != "days" || got[0].Limit != 2 ||
		got[0].Name != "//device.openkaldera.org/alarms/ST01.disk" || !strings.Contains(got[0].Detail, "91% full and fills by 5.0 GB a day: full in about 2 days, on 2026-05-05; raised from 2 days") {
		t.Errorf("filling: %+v", got)
	}
	if got := withDisk(full(91), "ST01", soon); len(got) != 1 || got[0].Level != "warning" || got[0].Unit != "days" {
		t.Errorf("nearly full and soon full: %+v", got)
	}
	if got := withDisk(full(98), "ST01", soon); len(got) != 1 || got[0].Unit != "%" || !strings.HasSuffix(got[0].Detail, "; full in about 2 days, on 2026-05-05") {
		t.Errorf("full: %+v", got)
	}
	if got := withDisk(full(50), "ST01", diskState{}); len(got) != 0 {
		t.Errorf("no forecast: %+v", got)
	}
}

func TestDiskForecastIsInTheStatusAndTheAlarms(t *testing.T) {
	srv, s := testServiceWith(t)
	now := time.Now()
	for h := 72; h >= 0; h-- {
		if err := s.store.PutComputer(t.Context(), "ST02", now.Add(-time.Duration(h)*time.Hour), wire.ComputerStatus{DiskUsed: (700 - int64(h)) * gb, DiskTotal: 800 * gb}); err != nil {
			t.Fatal(err)
		}
	}
	call(t, srv, "POST", "/v1/stations/ST02/heartbeat", "device-token-2", `{}`)
	if err := s.forecastDisks(t.Context()); err != nil {
		t.Fatal(err)
	}
	var status struct {
		Stations []struct {
			Forecast *diskForecast `json:"disk_forecast"`
		} `json:"stations"`
	}
	_, b := call(t, srv, "GET", "/v1/stations/status", "viewer-token-1", "")
	if err := json.Unmarshal(b, &status); err != nil || len(status.Stations) != 1 || status.Stations[0].Forecast == nil || status.Stations[0].Forecast.BytesPerDay != 24*gb {
		t.Fatalf("status: %s %v", b, err)
	}
	var out struct {
		Alarms []computerAlarm `json:"alarms"`
	}
	code, b := call(t, srv, "GET", "/v1/alarms", "viewer-token-1", "")
	if err := json.Unmarshal(b, &out); err != nil || code != http.StatusOK || len(out.Alarms) != 1 || out.Alarms[0].Level != "watch" || out.Alarms[0].Unit != "days" {
		t.Fatalf("alarms: %d %s %v", code, b, err)
	}
}
