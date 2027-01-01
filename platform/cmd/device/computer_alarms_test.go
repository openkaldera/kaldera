package main

import (
	"encoding/json"
	"net/http"
	"slices"
	"testing"
	"time"

	"github.com/openkaldera/kaldera/contracts/go/wire"
)

func temperatures(values ...float64) []wire.ComputerSample {
	out := make([]wire.ComputerSample, len(values))
	for i, v := range values {
		out[i] = wire.ComputerSample{Time: time.Date(2026, 5, 1, 0, i, 0, 0, time.UTC), TemperatureC: &v}
	}
	return out
}

func TestComputerAlarmsHoldBetweenTheirLimits(t *testing.T) {
	hot := []float64{81, 82, 83, 82, 81}
	for name, c := range map[string]struct {
		values []float64
		level  string
	}{
		"a short peak":                {[]float64{60, 95, 95, 95, 95, 60}, ""},
		"five minutes":                {hot, "watch"},
		"a peak on a hot computer":    {append(slices.Clone(hot), 91, 91), "watch"},
		"very hot":                    {[]float64{91, 92, 91, 90, 93}, "warning"},
		"back to hot":                 {[]float64{91, 92, 91, 90, 93, 82, 82, 82, 82, 82}, "watch"},
		"a little cooler":             {append(slices.Clone(hot), 77, 77, 77, 77, 77, 77), "watch"},
		"four cool minutes":           {append(slices.Clone(hot), 60, 60, 60, 60), "watch"},
		"cool for five":               {append(slices.Clone(hot), 60, 60, 60, 60, 60), ""},
		"cool minutes not in a row":   {append(slices.Clone(hot), 60, 60, 60, 76, 60, 60, 60), "watch"},
		"warm but never at the limit": {[]float64{79, 79, 79, 79, 79, 79}, ""},
	} {
		got := computerAlarmsOf("ST01", temperatures(c.values...))
		switch {
		case c.level == "" && len(got) != 0, c.level != "" && (len(got) != 1 || got[0].Level != c.level || got[0].Kind != "temperature"):
			t.Errorf("%s: %+v, want level %q", name, got, c.level)
		}
	}
}

func TestComputerAlarmOfAFullDisk(t *testing.T) {
	var samples []wire.ComputerSample
	for i := range 6 {
		samples = append(samples, wire.ComputerSample{Time: time.Date(2026, 5, 1, 0, i, 0, 0, time.UTC), DiskUsed: 29_400_000_000, DiskTotal: 30_000_000_000})
	}
	// A minute without a measurement neither raises nor clears.
	samples = append(samples, wire.ComputerSample{Time: samples[5].Time.Add(time.Minute)})
	got := computerAlarmsOf("ST01", samples)
	if len(got) != 1 || got[0].ID != "ST01.disk" || got[0].Name != "//device.openkaldera.org/alarms/ST01.disk" || got[0].Level != "warning" ||
		got[0].Value != 98 || !got[0].MeasuredAt.Equal(samples[5].Time) || got[0].Detail != "the disk is 98% full, 0.6 GB left; raised from 97%" {
		t.Fatalf("%+v", got)
	}
}

func TestComputerAlarmsAreForTheStationsViewers(t *testing.T) {
	srv, s := testServiceWith(t)
	now := time.Now()
	for _, id := range []string{"ST01", "ST02"} {
		for i := range computerHeld {
			if err := s.store.PutComputer(t.Context(), id, now.Add(time.Duration(i-computerHeld+1)*time.Minute), wire.ComputerStatus{DiskUsed: 91, DiskTotal: 100}); err != nil {
				t.Fatal(err)
			}
		}
	}
	call(t, srv, "POST", "/v1/stations/ST01/heartbeat", "device-token-1", `{}`)
	call(t, srv, "POST", "/v1/stations/ST02/heartbeat", "device-token-2", `{}`)
	code, b := call(t, srv, "GET", "/v1/alarms", "viewer-token-1", "")
	var out struct {
		Alarms []computerAlarm `json:"alarms"`
	}
	if err := json.Unmarshal(b, &out); err != nil || code != http.StatusOK || len(out.Alarms) != 1 || out.Alarms[0].ID != "ST02.disk" || out.Alarms[0].Level != "watch" {
		t.Fatalf("%d %s %v", code, b, err)
	}
	if code, _ := call(t, srv, "GET", "/v1/alarms", "", ""); code != http.StatusUnauthorized {
		t.Fatalf("without a token: %d", code)
	}
}
