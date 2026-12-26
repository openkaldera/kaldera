package broadcast

import (
	"context"
	"log/slog"
	"time"
	_ "time/tzdata"

	"github.com/openkaldera/kaldera/platform/internal/api"
	"github.com/openkaldera/kaldera/platform/internal/obszone"
)

func location(name string) *time.Location {
	if l, ok := obszone.Load(name); ok {
		return l
	}
	return time.UTC
}

// zoneField reads an IANA time zone; absent, null and "" mean the observatory's own.
func zoneField(v any, field string) string {
	s := text(v, field, 64)
	if s == "" {
		return ""
	}
	if _, ok := obszone.Load(s); !ok {
		api.BadField(field, "%s must be an IANA time zone, such as Asia/Tokyo", field)
	}
	return s
}

// observatory is what Broadcast last read from the platform settings. It is kept in the database, so every replica
// uses the same zone and a restart while IAM is away does not move the quiet hours.
type observatory struct {
	Timezone string `json:"timezone"`
}

const observatoryKey = "observatory"

func observatoryZone(t tx) string {
	if o, ok := get[observatory](t, kSettings, observatoryKey); ok && o.Timezone != "" {
		return o.Timezone
	}
	return "UTC"
}

// SyncZone reads the observatory's time zone from IAM's public settings.
func (s *Service) SyncZone(ctx context.Context) error {
	if s.IAM == "" {
		return nil
	}
	zone, err := obszone.Fetch(ctx, s.IAM)
	if err != nil {
		return err
	}
	var known string
	if err := s.Store.Read(ctx, func(t tx) error { known = observatoryZone(t); return nil }); err != nil || known == zone {
		return err
	}
	if err := s.Store.Write(ctx, func(t tx) error { t.Put(kSettings, observatoryKey, &observatory{Timezone: zone}); return nil }); err != nil {
		return err
	}
	slog.Info("broadcast: the observatory's time zone changed", "from", known, "to", zone)
	return nil
}
