package main

import (
	"context"
	"fmt"
	"log/slog"
	"math"
	"slices"
	"time"

	"github.com/openkaldera/kaldera/contracts/go/resname"
	"github.com/openkaldera/kaldera/platform/internal/devicestore"
)

const (
	diskDay = 24 * time.Hour
	// The pace comes from this much of the latest history, and the latest day must fill too, so that one large copy is
	// not taken for a trend.
	diskPaceOver = 3 * diskDay
	diskPaceLast = diskDay
	// Fewer measured hours than this tell nothing.
	diskFewest = 12
	// A forecast further away than this says more about the noise than about the disk.
	diskFurthest = 90.0
	// Using this much less of the disk than the hour before is a clean-up.
	diskCleaned = 0.02
	// The alarm is decided again over this many hours, and a level starts and ends after diskHeld of them in a row.
	diskReplayed = 24
	diskHeld     = 3
)

// diskLimits have their highest level first. A level starts at raise days and ends over clear days. The console colours
// the same raise values (apps/stations/src/computer/measures.ts).
var diskLimits = []computerLimit{{"warning", 2, 3}, {"watch", 7, 10}}

// diskForecast is when a disk is full if it goes on filling as it does.
type diskForecast struct {
	FullAt      time.Time `json:"full_at"`
	Days        float64   `json:"days"`
	BytesPerDay int64     `json:"bytes_per_day"`
	MeasuredAt  time.Time `json:"measured_at"`
	percent     float64
}

type diskState struct {
	now *diskForecast
	// level is the alarm's, empty for none, and why the forecast it rests on.
	level string
	why   *diskForecast
}

func isCleanUp(before, after devicestore.DiskUse) bool {
	return float64(before.Used-after.Used) > diskCleaned*float64(after.Total)
}

func since(h []devicestore.DiskUse, d time.Duration) []devicestore.DiskUse {
	from := h[len(h)-1].Hour.Add(-d)
	i := slices.IndexFunc(h, func(u devicestore.DiskUse) bool { return !u.Hour.Before(from) })
	return h[i:]
}

// medianPace is the middle of the paces between every two hours, in bytes per day: a few odd hours do not move it.
func medianPace(h []devicestore.DiskUse) float64 {
	paces := make([]float64, 0, len(h)*(len(h)-1)/2)
	for i := range h {
		for j := i + 1; j < len(h); j++ {
			paces = append(paces, float64(h[j].Used-h[i].Used)/(h[j].Hour.Sub(h[i].Hour).Hours()/24))
		}
	}
	if len(paces) == 0 {
		return 0
	}
	slices.Sort(paces)
	return paces[len(paces)/2]
}

// forecastDisk needs the history by hour, oldest first. It is nil when the disk does not fill or not enough is known.
func forecastDisk(h []devicestore.DiskUse) *diskForecast {
	if len(h) == 0 {
		return nil
	}
	last := h[len(h)-1]
	// Another disk, or one made larger, starts a new history.
	for i := len(h) - 1; i > 0; i-- {
		if h[i-1].Total != last.Total {
			h = h[i:]
			break
		}
	}
	var cleaned []int
	for i := 1; i < len(h); i++ {
		if isCleanUp(h[i-1], h[i]) {
			cleaned = append(cleaned, i)
		}
	}
	from, used, pace := last.Hour, last.Used, 0.0
	if n := len(cleaned); n >= 2 && last.Used <= h[cleaned[n-1]-1].Used {
		// Something cleans up again and again: the disk is full when what it holds before a clean-up has grown that far.
		first, latest := h[cleaned[0]-1], h[cleaned[n-1]-1]
		from, used = latest.Hour, latest.Used
		pace = float64(latest.Used-first.Used) / (latest.Hour.Sub(first.Hour).Hours() / 24)
	} else {
		if n > 0 {
			h = h[cleaned[n-1]:]
		}
		h = since(h, diskPaceOver)
		if len(h) < diskFewest || last.Hour.Sub(h[0].Hour) < diskPaceLast {
			return nil
		}
		pace = min(medianPace(h), medianPace(since(h, diskPaceLast)))
	}
	if pace <= 0 || last.Total <= 0 {
		return nil
	}
	left := float64(last.Total-used) / pace
	if left > diskFurthest {
		return nil
	}
	full := from.Add(time.Duration(left * float64(diskDay)))
	return &diskForecast{FullAt: full, Days: max(0, full.Sub(last.Hour).Hours()/24), BytesPerDay: int64(math.Round(pace)), MeasuredAt: last.Hour,
		percent: 100 * float64(last.Used) / float64(last.Total)}
}

// diskStateOf forecasts the disk as it was known at each of the latest hours, so that an alarm does not come and go
// with a forecast that moves around its limit.
func diskStateOf(h []devicestore.DiskUse) diskState {
	var s diskState
	on, near, far := make([]bool, len(diskLimits)), make([]int, len(diskLimits)), make([]int, len(diskLimits))
	for i := max(0, len(h)-diskReplayed); i < len(h); i++ {
		s.now = forecastDisk(h[:i+1])
		if s.now != nil {
			s.why = s.now
		}
		cleaned := i > 0 && isCleanUp(h[i-1], h[i])
		for k, l := range diskLimits {
			if near[k]++; s.now == nil || s.now.Days > l.raise {
				near[k] = 0
			}
			if far[k]++; s.now != nil && s.now.Days <= l.clear {
				far[k] = 0
			}
			on[k] = !cleaned && (near[k] >= diskHeld || on[k] && far[k] < diskHeld)
		}
	}
	if k := slices.Index(on, true); k >= 0 {
		s.level = diskLimits[k].level
	}
	return s
}

func (s *service) forecastDisks(ctx context.Context) error {
	use, err := s.store.DiskUseByHour(ctx, time.Now().Add(-devicestore.ComputerHistoryKept))
	if err != nil {
		return err
	}
	disks := make(map[string]diskState, len(use))
	for id, h := range use {
		disks[id] = diskStateOf(h)
	}
	s.disks.Store(&disks)
	return nil
}

func (s *service) forecastDisksEvery(ctx context.Context, every time.Duration) {
	for {
		if err := s.forecastDisks(ctx); err != nil {
			slog.Warn("disks not forecast", "err", err)
		}
		select {
		case <-ctx.Done():
			return
		case <-time.After(every):
		}
	}
}

func (s *service) disk(station string) diskState {
	if disks := s.disks.Load(); disks != nil {
		return (*disks)[station]
	}
	return diskState{}
}

func (f diskForecast) text() string {
	day := f.FullAt.UTC().Format("2006-01-02")
	if f.Days < 1 {
		return "full in less than a day, on " + day
	}
	if f.Days < 1.5 {
		return "full in about a day, on " + day
	}
	return fmt.Sprintf("full in about %.0f days, on %s", f.Days, day)
}

// withDisk adds a filling disk to a station's alarms. A disk has one alarm, at the higher level of how full it is and
// how soon it will be, so that nobody is called twice for it.
func withDisk(alarms []computerAlarm, station string, d diskState) []computerAlarm {
	rank := func(level string) int {
		return slices.IndexFunc(diskLimits, func(l computerLimit) bool { return l.level == level })
	}
	i := slices.IndexFunc(alarms, func(a computerAlarm) bool { return a.Kind == "disk" })
	if i >= 0 && (d.level == "" || rank(alarms[i].Level) <= rank(d.level)) {
		if d.now != nil {
			alarms[i].Detail += "; " + d.now.text()
		}
		return alarms
	}
	if d.level == "" {
		return alarms
	}
	limit, f := diskLimits[rank(d.level)].raise, d.why
	a := computerAlarm{ID: station + ".disk", StationID: station, Kind: "disk", Level: d.level, Value: f.Days, Limit: limit, Unit: "days", MeasuredAt: f.MeasuredAt,
		Detail: fmt.Sprintf("the disk is %.0f%% full and fills by %.1f GB a day: %s; raised from %g days", f.percent, float64(f.BytesPerDay)/1e9, f.text(), limit)}
	a.Name, _ = resname.Build("computer_alarm", a.ID)
	if i >= 0 {
		alarms[i] = a
		return alarms
	}
	return append(alarms, a)
}
