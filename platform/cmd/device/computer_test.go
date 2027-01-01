package main

import (
	"encoding/json"
	"net/http"
	"testing"
	"time"

	"github.com/openkaldera/kaldera/contracts/go/wire"
)

func TestComputerIsInTheStatusAndItsHistory(t *testing.T) {
	srv := testService(t)
	call(t, srv, "POST", "/v1/stations/ST02/heartbeat", "device-token-2",
		`{"computer":{"cpu_percent":40,"cores":4,"memory_used":3,"memory_total":4,"disk_used":9,"disk_total":8,"temperature_c":900}}`)
	code, b := call(t, srv, "GET", "/v1/stations/ST02/computer?hours=1", "viewer-token-1", "")
	var out struct {
		StepSeconds int                   `json:"step_seconds"`
		Samples     []wire.ComputerSample `json:"samples"`
	}
	if err := json.Unmarshal(b, &out); err != nil || code != http.StatusOK || out.StepSeconds != 60 || len(out.Samples) != 1 {
		t.Fatalf("history: %d %s %v", code, b, err)
	}
	// More used than there is and 900 degrees are not measurements.
	if s := out.Samples[0]; *s.CPUPercent != 40 || s.MemoryUsed != 3 || s.DiskTotal != 0 || s.TemperatureC != nil {
		t.Fatalf("sample %+v", s)
	}
	_, b = call(t, srv, "GET", "/v1/stations/status", "viewer-token-1", "")
	var status struct {
		Stations []struct {
			Computer *wire.ComputerStatus `json:"computer"`
		} `json:"stations"`
	}
	if err := json.Unmarshal(b, &status); err != nil || len(status.Stations) != 1 || status.Stations[0].Computer == nil || status.Stations[0].Computer.Cores != 4 {
		t.Fatalf("status: %s %v", b, err)
	}
}

func TestComputerHistoryIsForTheStationsViewers(t *testing.T) {
	srv := testService(t)
	for path, want := range map[string]int{
		"/v1/stations/ST01/computer":           http.StatusForbidden,
		"/v1/stations/NONE/computer":           http.StatusNotFound,
		"/v1/stations/ST02/computer?hours=0":   http.StatusBadRequest,
		"/v1/stations/ST02/computer?hours=337": http.StatusBadRequest,
		"/v1/stations/ST02/computer?hours=336": http.StatusOK,
	} {
		if code, b := call(t, srv, "GET", path, "viewer-token-1", ""); code != want {
			t.Errorf("%s: %d %s, want %d", path, code, b, want)
		}
	}
}

func TestComputerStep(t *testing.T) {
	for hours, want := range map[int]time.Duration{1: time.Minute, 5: time.Minute, 24: 5 * time.Minute, 72: 15 * time.Minute, 336: 2 * time.Hour} {
		if got := computerStep(hours); got != want {
			t.Errorf("%d h: %s, want %s", hours, got, want)
		}
	}
}
