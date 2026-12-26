package planner

import (
	"context"
	"log/slog"
	"time"

	"github.com/openkaldera/kaldera/platform/internal/docstore"
	"github.com/openkaldera/kaldera/platform/internal/obszone"
)

// observatory is what the planner last read from the platform settings. It is kept in the database, so a restart
// while IAM is away does not move the calendar day.
type observatory struct {
	Timezone string `json:"timezone"`
}

const observatoryKey = "observatory"

// location is the zone calendar days are counted in: the observatory's, or UTC until it is known.
func (s *Service) location() *time.Location {
	if l := s.zone.Load(); l != nil {
		return l
	}
	return time.UTC
}

// LoadZone takes up the zone that was last read, by this replica or another.
func (s *Service) LoadZone(ctx context.Context) error {
	var name string
	err := s.Store.Read(ctx, func(t tx) error {
		if o, ok := docstore.Get[observatory](t, kSettings, observatoryKey); ok {
			name = o.Timezone
		}
		return nil
	})
	if err != nil {
		return err
	}
	if l, ok := obszone.Load(name); ok {
		s.zone.Store(l)
	}
	return nil
}

// SyncZone reads the observatory's zone from IAM. When IAM does not answer, the last known zone stays.
func (s *Service) SyncZone(ctx context.Context) error {
	if err := s.LoadZone(ctx); err != nil || s.IAM == "" {
		return err
	}
	name, err := obszone.Fetch(ctx, s.IAM)
	if err != nil {
		return err
	}
	loc, _ := obszone.Load(name)
	if known := s.zone.Load(); known != nil && known.String() == name {
		return nil
	}
	if err := s.Store.Write(ctx, func(t tx) error {
		t.Put(kSettings, observatoryKey, &observatory{Timezone: name})
		return nil
	}); err != nil {
		return err
	}
	slog.Info("planner: the observatory's time zone changed", "from", s.location().String(), "to", name)
	s.zone.Store(loc)
	return nil
}

// RunZoneSync follows the observatory's zone until ctx ends.
func (s *Service) RunZoneSync(ctx context.Context, every time.Duration) {
	tick := time.NewTicker(every)
	defer tick.Stop()
	for {
		select {
		case <-ctx.Done():
			return
		case <-tick.C:
		}
		if err := s.SyncZone(ctx); err != nil && ctx.Err() == nil {
			slog.Warn("planner: the observatory's time zone was not read; keeping the last known one", "err", err)
		}
	}
}
