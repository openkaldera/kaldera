package lahar

import (
	"context"
	"log/slog"
	"sync"
	"time"

	"github.com/openkaldera/kaldera/platform/internal/observations"
)

// totalLookBack is how much earlier a running total is read, to know what it was before.
const totalLookBack = 24 * time.Hour

// Puller copies the platform telemetry of gauges and detectors that name a station and channel into their
// readings, through the data API as the service's own principal. A rain gauge's channel reports the rain since its
// previous sample, or a running total, in mm; a detector's its amplitude.
type Puller struct {
	observations.Client

	mu   sync.Mutex
	last map[string]time.Time
}

type pullTarget struct {
	source, station, channel string
	total                    bool
}

func (p *Puller) Once(ctx context.Context, s *Service) {
	var targets []pullTarget
	err := s.Store.Read(ctx, func(t tx) error {
		for _, g := range allGauges(t) {
			if g.Active && g.Station != nil && g.Channel != nil {
				targets = append(targets, pullTarget{"gauge:" + g.ID, *g.Station, *g.Channel, g.RainTotal})
			}
		}
		for _, d := range allDetectors(t, "") {
			if d.Active && d.Station != nil && d.Channel != nil {
				targets = append(targets, pullTarget{"detector:" + d.ID, *d.Station, *d.Channel, false})
			}
		}
		return nil
	})
	if err != nil {
		slog.Error("lahar: pull: storage", "err", err)
		return
	}
	p.mu.Lock()
	if p.last == nil {
		p.last = map[string]time.Time{}
	}
	p.mu.Unlock()
	now := s.now()
	for _, tg := range targets {
		p.mu.Lock()
		from, ok := p.last[tg.source]
		p.mu.Unlock()
		if !ok {
			from = now.Add(-3 * time.Hour)
		}
		rs, err := p.fetch(ctx, tg, from, now)
		if err != nil {
			slog.Warn("lahar: pull failed", "source", tg.source, "err", err)
			continue
		}
		if len(rs) > 0 {
			if err := s.Store.Write(ctx, func(t tx) error { t.addReadings(tg.source, rs); return nil }); err != nil {
				slog.Error("lahar: pull: storage", "err", err)
				continue
			}
		}
		p.mu.Lock()
		p.last[tg.source] = now
		p.mu.Unlock()
	}
}

func (p *Puller) fetch(ctx context.Context, tg pullTarget, from, to time.Time) ([]reading, error) {
	start := from
	if tg.total {
		start = from.Add(-totalLookBack)
	}
	samples, err := p.Fetch(ctx, tg.station, tg.channel, start, to)
	if err != nil {
		return nil, err
	}
	if tg.total {
		samples = observations.Increments(samples)
	}
	out := make([]reading, 0, len(samples))
	for _, x := range samples {
		if !x.At.Before(from) {
			out = append(out, reading{x.At, x.Value})
		}
	}
	return out, nil
}
