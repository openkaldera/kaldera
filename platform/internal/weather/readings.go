package weather

import (
	"context"
	"fmt"
	"log/slog"
	"math"
	"slices"
	"time"

	"github.com/openkaldera/kaldera/platform/internal/docstore"
	"github.com/openkaldera/kaldera/platform/internal/observations"
)

const (
	copyEvery = 50 * time.Second
	copyLease = 5 * time.Minute
	// firstCopy is how far back a new station's readings are copied.
	firstCopy = 7 * 24 * time.Hour
	// overlap is copied again each time, for samples that came a little late.
	overlap = 20 * time.Minute
	// readBack is copied again every readBackEvery, for a station that was cut off and sent its readings afterwards.
	readBack      = 24 * time.Hour
	readBackEvery = time.Hour
)

// Readings is where stations' samples come from. to is not included.
type Readings interface {
	Samples(ctx context.Context, st Station, quantity string, from, to time.Time) ([]observations.Sample, error)
}

// Telemetry reads the channels from the data API.
type Telemetry struct{ observations.Client }

func (d *Telemetry) Samples(ctx context.Context, st Station, quantity string, from, to time.Time) ([]observations.Sample, error) {
	return d.Fetch(ctx, st.Station, st.Channels[quantity], from, to)
}

// measure is how a quantity is read: the factor and offset of each unit, and the values a sensor can give.
type measure struct {
	units  map[string][2]float64
	lo, hi float64
}

var (
	speedUnits = map[string][2]float64{"m/s": {1, 0}, "km/h": {1 / 3.6, 0}, "kn": {1852.0 / 3600, 0}, "kt": {1852.0 / 3600, 0}, "[kn_i]": {1852.0 / 3600, 0}, "mph": {0.44704, 0}}
	measures   = map[string]measure{
		qSpeed:     {speedUnits, 0, 120},
		qGust:      {speedUnits, 0, 120},
		qDirection: {map[string][2]float64{"deg": {1, 0}, "°": {1, 0}}, 0, 360},
		qTemperature: {map[string][2]float64{"C": {1, 0}, "Cel": {1, 0}, "°C": {1, 0}, "degC": {1, 0}, "K": {1, -273.15},
			"F": {5.0 / 9, -160.0 / 9}, "°F": {5.0 / 9, -160.0 / 9}, "[degF]": {5.0 / 9, -160.0 / 9}}, -60, 60},
		qHumidity: {map[string][2]float64{"%": {1, 0}, "%RH": {1, 0}}, 0, 105},
		qPressure: {map[string][2]float64{"hPa": {1, 0}, "mbar": {1, 0}, "kPa": {10, 0}, "Pa": {0.01, 0}}, 300, 1100},
		qRain:     {map[string][2]float64{"mm": {1, 0}, "cm": {10, 0}, "in": {25.4, 0}, "[in_i]": {25.4, 0}}, 0, 1e6},
	}
)

// convert brings samples to the service's units and leaves out values no sensor gives, such as a logger's -999. It also
// returns a unit it does not know.
func convert(quantity string, in []observations.Sample) (out []observations.Sample, unknown *string) {
	m := measures[quantity]
	for _, s := range in {
		u, ok := m.units[s.Unit]
		if !ok {
			unknown = &s.Unit
			continue
		}
		if s.Value = s.Value*u[0] + u[1]; s.Value >= m.lo && s.Value <= m.hi {
			out = append(out, s)
		}
	}
	return out, unknown
}

// RunStations copies the stations' readings, every minute, until ctx ends.
func (s *Service) RunStations(ctx context.Context) {
	tick := time.NewTicker(time.Minute)
	defer tick.Stop()
	for {
		s.CopyReadings(ctx)
		select {
		case <-ctx.Done():
			return
		case <-tick.C:
		}
	}
}

// CopyReadings brings each active station's records up to date.
func (s *Service) CopyReadings(ctx context.Context) {
	if s.Readings == nil {
		return
	}
	var stations []Station
	if err := s.Store.Read(ctx, func(t tx) error { stations = allStations(t); return nil }); err != nil {
		slog.Error("weather: storage", "err", err)
		return
	}
	for _, st := range stations {
		if ctx.Err() != nil {
			return
		}
		if !st.Active {
			continue
		}
		if err := s.copyStation(ctx, st); err != nil {
			slog.Error("weather: storage", "station", st.ID, "err", err)
		}
	}
}

func (s *Service) copyStation(ctx context.Context, st Station) error {
	now := s.now()
	var claimed *copied
	err := s.Store.Write(ctx, func(t tx) error {
		c, ok := docstore.Get[copied](t, kCopies, st.ID)
		if !ok {
			c = &copied{}
		}
		if c.NextAt != nil && c.NextAt.After(now) {
			return nil
		}
		c.NextAt = ptr(now.Add(copyLease))
		t.Put(kCopies, st.ID, c)
		claimed = c
		return nil
	})
	if err != nil || claimed == nil {
		return err
	}
	from, back, whole := now.Add(-firstCopy), time.Duration(0), true
	switch {
	case claimed.Through == nil:
	case claimed.ReadBack == nil || now.Sub(*claimed.ReadBack) >= readBackEvery:
		if from = now.Add(-readBack); claimed.Through.Before(from) {
			from = maxTime(*claimed.Through, now.Add(-firstCopy))
		}
		back = readBack
	default:
		from, back, whole = claimed.Through.Add(-overlap), time.Hour, false
	}
	from = from.Truncate(step)
	records, last, problems, failure := s.gather(ctx, st, from, now, back)
	if ctx.Err() != nil {
		return nil
	}
	return s.Store.Write(ctx, func(t tx) error {
		cur, ok := docstore.Get[Station](t, kStations, st.ID)
		c, has := docstore.Get[copied](t, kCopies, st.ID)
		if !ok || !has || !sameSource(*cur, st) {
			return nil
		}
		c.NextAt = ptr(now.Add(copyEvery))
		if failure != nil {
			slog.Warn("weather: readings not copied", "station", st.ID, "err", failure)
			c.Problems = []string{failure.Error()}
			t.Put(kCopies, st.ID, c)
			return nil
		}
		for _, r := range records {
			t.Put(kRecords, recordID(st.ID, r.At), &recordDoc{StationID: st.ID, Record: r})
		}
		c.Through, c.Problems = &now, problems
		if whole {
			c.ReadBack = &now
		}
		if last != nil && (c.LastAt == nil || last.After(*c.LastAt)) {
			c.LastAt = last
		}
		t.Put(kCopies, st.ID, c)
		return nil
	})
}

func maxTime(a, b time.Time) time.Time {
	if a.After(b) {
		return a
	}
	return b
}

// sameSource: the readings of a and b come from the same channels, read the same way.
func sameSource(a, b Station) bool {
	if a.Station != b.Station || a.RainTotal != b.RainTotal || len(a.Channels) != len(b.Channels) {
		return false
	}
	for q, ch := range a.Channels {
		if b.Channels[q] != ch {
			return false
		}
	}
	return true
}

// gather reads every channel of a station in [from, to) and sums it up in records. back is how much earlier a running
// total is read, to know what it was before from.
func (s *Service) gather(ctx context.Context, st Station, from, to time.Time, back time.Duration) (records []Record, last *time.Time, problems []string, err error) {
	bins := map[time.Time]*bin{}
	problems = []string{}
	for _, q := range quantities {
		if st.Channels[q] == "" {
			continue
		}
		start, total := from, q == qRain && st.RainTotal
		if total {
			start = from.Add(-back)
		}
		raw, err := s.Readings.Samples(ctx, st, q, start, to)
		if err != nil {
			return nil, nil, nil, fmt.Errorf("channel %s: %w", st.Channels[q], err)
		}
		samples, unknown := convert(q, raw)
		if unknown != nil {
			problems = append(problems, fmt.Sprintf("channel %s has the unit %q, which is not one for %s", st.Channels[q], *unknown, q))
		}
		if n := len(samples); n > 0 && (last == nil || samples[n-1].At.After(*last)) {
			last = ptr(samples[n-1].At)
		}
		if total {
			samples = observations.Increments(samples)
		}
		for _, x := range samples {
			if x.At.Before(from) {
				continue
			}
			at := x.At.Truncate(step)
			if bins[at] == nil {
				bins[at] = &bin{at: at, of: map[string]*tally{}}
			}
			bins[at].add(q, x.Value)
		}
	}
	for _, b := range bins {
		records = append(records, b.record())
	}
	slices.SortFunc(records, func(a, b Record) int { return a.At.Compare(b.At) })
	return records, last, problems, nil
}

type tally struct {
	n        int
	sum, max float64
	dir      vector
}

type bin struct {
	at time.Time
	of map[string]*tally
}

func (b *bin) add(q string, v float64) {
	c := b.of[q]
	if c == nil {
		c = &tally{max: v}
		b.of[q] = c
	}
	c.n++
	c.sum += v
	c.max = math.Max(c.max, v)
	if q == qDirection {
		d := vectorOf(1, v)
		c.dir.u, c.dir.v = c.dir.u+d.u, c.dir.v+d.v
	}
}

func (b *bin) record() Record {
	mean := func(q string) *float64 {
		if c := b.of[q]; c != nil {
			return ptr(round1(c.sum / float64(c.n)))
		}
		return nil
	}
	r := Record{At: b.at, SpeedMS: mean(qSpeed), TemperatureC: mean(qTemperature), HumidityPct: mean(qHumidity), PressureHPa: mean(qPressure)}
	if c := b.of[qDirection]; c != nil {
		r.DirectionDeg = ptr(bearing(c.dir.from()))
	}
	if c := b.of[qRain]; c != nil {
		r.RainMM = ptr(round2(c.sum))
	}
	for _, q := range []string{qGust, qSpeed} {
		if c := b.of[q]; c != nil {
			r.GustMS = ptr(round1(c.max))
			break
		}
	}
	return r
}

func round2(v float64) float64 { return math.Round(v*100) / 100 }
