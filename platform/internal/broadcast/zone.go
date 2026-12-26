package broadcast

import (
	"context"
	"encoding/json"
	"fmt"
	"io"
	"log/slog"
	"net/http"
	"strings"
	"sync"
	"time"
	_ "time/tzdata"

	"github.com/openkaldera/kaldera/platform/internal/api"
)

var locations sync.Map

func loadZone(name string) (*time.Location, bool) {
	if l, ok := locations.Load(name); ok {
		return l.(*time.Location), true
	}
	if name == "" || name == "Local" {
		return nil, false
	}
	l, err := time.LoadLocation(name)
	if err != nil {
		return nil, false
	}
	locations.Store(name, l)
	return l, true
}

func location(name string) *time.Location {
	if l, ok := loadZone(name); ok {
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
	if _, ok := loadZone(s); !ok {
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
	ctx, cancel := context.WithTimeout(ctx, 5*time.Second)
	defer cancel()
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, strings.TrimRight(s.IAM, "/")+"/v1/settings/public", nil)
	if err != nil {
		return err
	}
	res, err := http.DefaultClient.Do(req)
	if err != nil {
		return err
	}
	defer res.Body.Close()
	if res.StatusCode != http.StatusOK {
		return fmt.Errorf("IAM answered %d", res.StatusCode)
	}
	var out struct {
		Settings *struct {
			Defaults struct {
				TimeZone string `json:"time_zone"`
			} `json:"defaults"`
		} `json:"settings"`
	}
	if err := json.NewDecoder(io.LimitReader(res.Body, 1<<20)).Decode(&out); err != nil {
		return err
	}
	if out.Settings == nil {
		return fmt.Errorf("IAM's answer has no settings")
	}
	zone := out.Settings.Defaults.TimeZone
	if zone == "" {
		zone = "UTC"
	}
	if _, ok := loadZone(zone); !ok {
		return fmt.Errorf("unknown time zone %q", zone)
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
