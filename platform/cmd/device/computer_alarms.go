package main

import (
	"fmt"
	"net/http"
	"sort"
	"time"

	"github.com/openkaldera/kaldera/contracts/go/resname"
	"github.com/openkaldera/kaldera/contracts/go/wire"
	"github.com/openkaldera/kaldera/platform/internal/apierr"
	"github.com/openkaldera/kaldera/platform/internal/auth"
)

const (
	// An alarm is raised, and cleared, by this many reported minutes in a row.
	computerHeld = 5
	// How much of a station's latest history is looked at. In between its two limits an alarm lasts at most this long.
	computerWindow = time.Hour
)

// computerLimit raises an alarm from one value and clears it under a lower one, so that a value around the limit does
// not raise it again and again. The console colours the same raise values (apps/stations/src/computer/measures.ts).
type computerLimit struct {
	level        string
	raise, clear float64
}

// computerConditions have their highest level first.
var computerConditions = []struct {
	kind, space, unit string
	value             func(wire.ComputerSample) (float64, bool)
	limits            []computerLimit
}{
	{"disk", "", "%", diskPercent, []computerLimit{{"warning", 97, 95}, {"watch", 90, 88}}},
	{"temperature", " ", "°C", temperature, []computerLimit{{"warning", 90, 85}, {"watch", 80, 75}}},
}

func diskPercent(s wire.ComputerSample) (float64, bool) {
	if s.DiskTotal <= 0 {
		return 0, false
	}
	return 100 * float64(s.DiskUsed) / float64(s.DiskTotal), true
}

func temperature(s wire.ComputerSample) (float64, bool) {
	if s.TemperatureC == nil {
		return 0, false
	}
	return *s.TemperatureC, true
}

type computerAlarm struct {
	Name       string    `json:"name"`
	ID         string    `json:"id"`
	StationID  string    `json:"station_id"`
	Kind       string    `json:"kind"`
	Level      string    `json:"level"`
	Value      float64   `json:"value"`
	Limit      float64   `json:"limit"`
	Unit       string    `json:"unit"`
	MeasuredAt time.Time `json:"measured_at"`
	Detail     string    `json:"detail"`
}

// holds tells whether the limit's alarm is on after the samples, which are oldest first.
func (l computerLimit) holds(samples []wire.ComputerSample, value func(wire.ComputerSample) (float64, bool)) bool {
	on, above, below := false, 0, 0
	for _, s := range samples {
		v, ok := value(s)
		if !ok {
			continue
		}
		if above++; v < l.raise {
			above = 0
		}
		if below++; v >= l.clear {
			below = 0
		}
		on = above >= computerHeld || on && below < computerHeld
	}
	return on
}

// computerAlarmsOf are a station's alarms from its latest samples, at most one of each kind.
func computerAlarmsOf(station string, samples []wire.ComputerSample) []computerAlarm {
	var out []computerAlarm
	for _, c := range computerConditions {
		for _, l := range c.limits {
			if !l.holds(samples, c.value) {
				continue
			}
			a := computerAlarm{ID: station + "." + c.kind, StationID: station, Kind: c.kind, Level: l.level, Limit: l.raise, Unit: c.unit}
			a.Name, _ = resname.Build("computer_alarm", a.ID)
			for _, s := range samples {
				if v, ok := c.value(s); ok {
					a.Value, a.MeasuredAt = v, s.Time
					if c.kind == "disk" {
						a.Detail = fmt.Sprintf("the disk is %.0f%% full, %.1f GB left", v, float64(s.DiskTotal-s.DiskUsed)/1e9)
					} else {
						a.Detail = fmt.Sprintf("the computer is at %.0f °C", v)
					}
				}
			}
			a.Detail += fmt.Sprintf("; raised from %g%s", l.raise, c.space+c.unit)
			out = append(out, a)
			break
		}
	}
	return out
}

func (s *service) computerAlarms(w http.ResponseWriter, r *http.Request) {
	tok, ok := s.auth.Require(w, r, func(auth.Token) bool { return true })
	if !ok {
		return
	}
	viewable, err := s.viewableStations(r.Context(), tok)
	if err != nil {
		apierr.Write(w, apierr.AuthorizationUnavailable, "authorization unavailable")
		return
	}
	recent, err := s.store.RecentComputer(r.Context(), computerWindow)
	if err != nil {
		apierr.Error(w, "state unavailable", http.StatusServiceUnavailable)
		return
	}
	now, out := time.Now(), []computerAlarm{}
	for _, st := range s.reg.All() {
		if viewable != nil && !viewable[st.ID] {
			continue
		}
		for _, a := range withDisk(computerAlarmsOf(st.ID, recent[st.ID]), st.ID, s.disk(st.ID)) {
			late := computerHeld * time.Minute
			if a.Unit == "days" {
				late = 2 * time.Hour // measured by the hour
			}
			if now.Sub(a.MeasuredAt) > late {
				a.Detail += "; not measured since " + a.MeasuredAt.UTC().Format("2006-01-02 15:04Z")
			}
			out = append(out, a)
		}
	}
	sort.Slice(out, func(i, j int) bool { return out[i].ID < out[j].ID })
	writeJSON(w, map[string]any{"alarms": out})
}
