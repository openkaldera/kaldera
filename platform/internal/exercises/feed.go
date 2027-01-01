package exercises

import (
	"bytes"
	"context"
	"errors"
	"fmt"
	"log/slog"
	"math"
	"net/http"
	"time"

	"github.com/openkaldera/kaldera/platform/internal/docstore"
	"github.com/openkaldera/kaldera/shared/mseed3"
	"github.com/openkaldera/kaldera/shared/synth"
)

// The feed is the copy's stations: every few seconds it sends each waveform channel's signal to ingest, a quiet station
// by itself, and with a run's earthquakes, tremor and explosions, or its recorded signals, while one goes on. A sample
// depends only on its stream and time, so a stretch sent twice is the same.

const (
	feedEvery = 5 * time.Second
	feedKeep  = 10 * time.Minute // the longest stretch caught up after a pause
	// lead is how far ahead of now a new event begins, so that no part of it falls in a stretch already sent.
	lead        = feedEvery + 3*time.Second
	uploadLimit = 8 << 20
	replayPart  = time.Minute
)

type feeder struct {
	s       *Service
	streams []stream
	listed  time.Time
	sentTo  time.Time
	replay  map[string]*part
}

// part is a minute of a recorded stream.
type part struct {
	from    time.Time
	records []*mseed3.Record
}

type feedDoc struct {
	SentTo time.Time `json:"sent_to"`
}

var kState = docstore.Kind{Table: "exercises_state"}

func (s *Service) newFeeder(ctx context.Context) *feeder {
	f := &feeder{s: s, replay: map[string]*part{}}
	docstore.Run(ctx, s.Store.Read, func(t tx) {
		if d, ok := docstore.Get[feedDoc](t, kState, "feed"); ok {
			f.sentTo = d.SentTo
		}
	})
	return f
}

// Feed runs until ctx ends.
func (s *Service) Feed(ctx context.Context) {
	f := s.newFeeder(ctx)
	tick := time.NewTicker(feedEvery)
	defer tick.Stop()
	for {
		if err := f.round(ctx); err != nil && ctx.Err() == nil {
			slog.Warn("exercises: signals not sent", "err", err)
		}
		select {
		case <-ctx.Done():
			return
		case <-tick.C:
		}
	}
}

func (f *feeder) round(ctx context.Context) error {
	err := f.send(ctx)
	f.s.mu.Lock()
	defer f.s.mu.Unlock()
	f.s.feed = FeedState{Streams: len(f.streams)}
	if !f.sentTo.IsZero() {
		at := f.sentTo
		f.s.feed.SentTo = &at
	}
	if err != nil {
		f.s.feed.Error = err.Error()
	}
	return err
}

func (f *feeder) send(ctx context.Context) error {
	now := f.s.now()
	if now.Sub(f.listed) > 5*time.Minute || len(f.streams) == 0 {
		list, err := f.s.Platform.streams(ctx, now)
		f.s.heard("registry", err)
		if err != nil && len(f.streams) == 0 {
			return err
		}
		if err == nil {
			f.streams, f.listed = list, now
		}
	}
	if len(f.streams) == 0 {
		return errors.New("the inventory has no waveform streams")
	}
	to := now.Truncate(feedEvery)
	if f.sentTo.Before(to.Add(-feedKeep)) {
		f.sentTo = to.Add(-time.Minute)
	}
	for f.sentTo.Before(to) {
		from := f.sentTo
		if err := f.stretch(ctx, from, from.Add(feedEvery)); err != nil {
			return err
		}
		f.sentTo = from.Add(feedEvery)
	}
	return f.s.Store.Write(ctx, func(t tx) error {
		t.Put(kState, "feed", &feedDoc{SentTo: f.sentTo})
		return nil
	})
}

// playing is the run whose signals fall in [from, to), if any.
func (s *Service) playing(ctx context.Context, from time.Time) (r *Run, err error) {
	err = s.Store.Read(ctx, func(t tx) error {
		var last []*Run
		t.List(kRuns, docstore.Query{}.Top(1), &last)
		if len(last) > 0 && (last[0].EndedAt == nil || last[0].EndedAt.Add(fade).After(from)) {
			r = last[0]
		}
		return nil
	})
	return r, err
}

func (f *feeder) stretch(ctx context.Context, from, to time.Time) error {
	r, err := f.s.playing(ctx, from)
	if err != nil {
		return err
	}
	var sig *signal
	if r != nil {
		sig = newSignal(r, f.streams, from, to)
	}
	var body bytes.Buffer
	flush := func() error {
		if body.Len() == 0 {
			return nil
		}
		_, err := f.s.Platform.send(ctx, "ingest", http.MethodPost, "/v1/waveforms:upload", "application/vnd.fdsn.mseed3", bytes.NewReader(body.Bytes()))
		f.s.heard("ingest", err)
		body.Reset()
		return err
	}
	for _, st := range f.streams {
		var recorded []*mseed3.Record
		if r != nil && r.Scenario.ReplayFrom != nil {
			if recorded, err = f.recorded(ctx, r, st.sid, from, to); err != nil {
				return err
			}
		}
		rec := record(st, from, to, sig, recorded, r)
		b, err := mseed3.Encode(rec)
		if err != nil {
			return fmt.Errorf("%s: %w", st.sid, err)
		}
		if body.Len()+len(b) > uploadLimit {
			if err := flush(); err != nil {
				return err
			}
		}
		body.Write(b)
	}
	return flush()
}

// fade is how long a run's signals take to die away after it is stopped.
const fade = 15 * time.Second

// signal is the part of a run's events that reaches a stretch.
type signal struct {
	geo    *synth.Geometry
	events []synth.Event
	ended  float64 // Unix seconds; 0 while it runs
}

func newSignal(r *Run, streams []stream, from, to time.Time) *signal {
	v := r.Volcano
	g := &synth.Geometry{Summit: synth.GeoPoint{Lat: v.Lat, Lon: v.Lon, ElevM: v.ElevationM}, Stations: map[string]synth.GeoPoint{}, VpKmS: 2.5, VpVs: 1.73}
	for _, s := range streams {
		g.Stations[s.station] = synth.GeoPoint{Lat: s.lat, Lon: s.lon, ElevM: s.elevM}
	}
	out := &signal{geo: g}
	if r.EndedAt != nil {
		out.ended = unix(*r.EndedAt)
	}
	for _, e := range r.Events {
		// The pressure wave of an explosion needs up to five minutes to cross 100 km.
		if e.Onset < unix(to) && e.Onset+e.Duration+330 > unix(from) && (out.ended == 0 || e.Onset <= out.ended) {
			out.events = append(out.events, e)
		}
	}
	return out
}

func unix(t time.Time) float64 { return float64(t.UnixNano()) / 1e9 }

func (s *signal) at(st stream, t float64) float64 {
	v := 0.0
	for _, e := range s.events {
		v += s.geo.Value(e, st.station, st.comp, t)
	}
	if s.ended > 0 && t > s.ended {
		v *= math.Exp(-(t - s.ended) / 3)
	}
	return v
}

// record is a stream's samples in [from, to): sample i of the day falls at i/rate.
func record(st stream, from, to time.Time, sig *signal, recorded []*mseed3.Record, r *Run) *mseed3.Record {
	day := from.Truncate(24 * time.Hour)
	first := int(math.Ceil(from.Sub(day).Seconds()*st.rate - 1e-6))
	last := int(math.Ceil(to.Sub(day).Seconds()*st.rate - 1e-6))
	base := unix(day)
	out := &mseed3.Record{SID: st.sid, Start: day.Add(mseed3.SampleOffset(first, st.rate)), SampleRate: st.rate, Samples: make([]int32, 0, last-first)}
	for i := first; i < last; i++ {
		t := base + float64(i)/st.rate
		v, ok := 0.0, false
		if len(recorded) > 0 && (sig.ended == 0 || t <= sig.ended) {
			v, ok = recordedAt(recorded, day.Add(mseed3.SampleOffset(i, st.rate)).Add(-r.StartedAt.Sub(*r.Scenario.ReplayFrom)))
		}
		if !ok {
			v = synth.Background(st.station, st.comp, t)
		}
		if sig != nil {
			v += sig.at(st, t)
		}
		out.Samples = append(out.Samples, synth.Counts(v))
	}
	return out
}

// recordedAt is the recorded sample nearest to t.
func recordedAt(recs []*mseed3.Record, t time.Time) (float64, bool) {
	for _, r := range recs {
		i := int(math.Round(t.Sub(r.Start).Seconds() * r.SampleRate))
		if i >= 0 && i < len(r.Samples) {
			return float64(r.Samples[i]), true
		}
	}
	return 0, false
}

// recorded returns the archive's records for the stretch of a run, read a minute at a time.
func (f *feeder) recorded(ctx context.Context, r *Run, sid string, from, to time.Time) ([]*mseed3.Record, error) {
	if from.Before(r.StartedAt) || r.Status != statusRunning {
		return nil, nil
	}
	shift := r.StartedAt.Sub(*r.Scenario.ReplayFrom)
	a, b := from.Add(-shift), to.Add(-shift)
	if p := f.replay[sid]; p != nil && !a.Before(p.from) && !b.After(p.from.Add(replayPart)) {
		return p.records, nil
	}
	recs, err := f.s.Platform.recorded(ctx, sid, a, a.Add(replayPart+feedEvery))
	f.s.heard("fdsnws", err)
	if err != nil {
		return nil, err
	}
	f.replay[sid] = &part{from: a, records: recs}
	return recs, nil
}
