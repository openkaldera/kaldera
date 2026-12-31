package weather

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"log/slog"
	"math"
	"net/http"
	"os"
	"strings"
	"time"

	"github.com/openkaldera/kaldera/platform/internal/docstore"
)

const (
	retryAfter = 10 * time.Minute
	// lease keeps a second replica from fetching what this one is fetching.
	lease   = 3 * time.Minute
	maxPast = 7
)

// Volcanoes lists the volcanoes to fetch forecasts for.
type Volcanoes func(ctx context.Context) ([]Volcano, error)

// Registry lists the placed volcanoes of the registry.
func Registry(url, tokenFile string) Volcanoes {
	return func(ctx context.Context) ([]Volcano, error) {
		tok, err := os.ReadFile(tokenFile)
		if err != nil || strings.TrimSpace(string(tok)) == "" {
			return nil, errors.New("no service token")
		}
		ctx, cancel := context.WithTimeout(ctx, 15*time.Second)
		defer cancel()
		req, err := http.NewRequestWithContext(ctx, http.MethodGet, strings.TrimRight(url, "/")+"/v1/network", nil)
		if err != nil {
			return nil, err
		}
		req.Header.Set("Authorization", "Bearer "+strings.TrimSpace(string(tok)))
		res, err := http.DefaultClient.Do(req)
		if err != nil {
			return nil, err
		}
		defer res.Body.Close()
		if res.StatusCode != http.StatusOK {
			return nil, fmt.Errorf("the registry answered %d", res.StatusCode)
		}
		var doc struct {
			Volcanoes []struct {
				ID          string `json:"id"`
				DisplayName string `json:"display_name"`
				Placement   *struct {
					Lat        *float64 `json:"lat"`
					Lon        *float64 `json:"lon"`
					ElevationM *float64 `json:"elevation_m"`
				} `json:"placement"`
			} `json:"volcanoes"`
		}
		if err := json.NewDecoder(res.Body).Decode(&doc); err != nil {
			return nil, err
		}
		var out []Volcano
		for _, v := range doc.Volcanoes {
			if p := v.Placement; p != nil && p.Lat != nil && p.Lon != nil {
				out = append(out, Volcano{ID: v.ID, DisplayName: v.DisplayName, Lat: *p.Lat, Lon: *p.Lon, ElevationM: p.ElevationM})
			}
		}
		return out, nil
	}
}

// Run fetches what is due, every minute, until ctx ends.
func (s *Service) Run(ctx context.Context) {
	tick := time.NewTicker(time.Minute)
	defer tick.Stop()
	for {
		s.Once(ctx)
		select {
		case <-ctx.Done():
			return
		case <-tick.C:
		}
	}
}

// Once fetches the forecast of each volcano that is due.
func (s *Service) Once(ctx context.Context) {
	if s.Source == nil {
		return
	}
	volcanoes, err := s.Volcanoes(ctx)
	if err != nil {
		slog.Warn("weather: the registry cannot be read; using the volcanoes already known", "err", err)
		if volcanoes, err = s.known(ctx); err != nil {
			slog.Error("weather: storage", "err", err)
			return
		}
	}
	for _, v := range volcanoes {
		if ctx.Err() != nil {
			return
		}
		if err := s.fetch(ctx, v); err != nil {
			slog.Error("weather: storage", "volcano", v.ID, "err", err)
		}
	}
}

func (s *Service) known(ctx context.Context) ([]Volcano, error) {
	var out []Volcano
	err := s.Store.Read(ctx, func(t tx) error {
		for _, f := range allForecasts(t) {
			out = append(out, Volcano{ID: f.Volcano, DisplayName: f.DisplayName, Lat: f.Lat, Lon: f.Lon, ElevationM: f.ElevationM})
		}
		return nil
	})
	return out, err
}

// fetch brings one volcano's forecast up to date when it is due. The error is the storage's: a source that fails is
// recorded on the forecast and tried again.
func (s *Service) fetch(ctx context.Context, v Volcano) error {
	now := s.now()
	past, due := 0, false
	err := s.Store.Write(ctx, func(t tx) error {
		f, ok := docstore.Get[Forecast](t, kForecasts, v.ID)
		if !ok {
			f = &Forecast{Volcano: v.ID}
		}
		moved := f.Lat != v.Lat || f.Lon != v.Lon
		if f.NextAt != nil && f.NextAt.After(now) && !moved {
			return nil
		}
		due, past = true, maxPast
		if f.FetchedAt != nil && !moved {
			past = min(maxPast, 1+int(math.Ceil(now.Sub(*f.FetchedAt).Hours()/24)))
		}
		f.DisplayName, f.Lat, f.Lon, f.ElevationM = v.DisplayName, v.Lat, v.Lon, v.ElevationM
		f.AttemptedAt, f.NextAt = &now, ptr(now.Add(lease))
		t.Put(kForecasts, v.ID, f)
		return nil
	})
	if err != nil || !due {
		return err
	}
	hours, failure := s.Source.Fetch(ctx, v, now, past)
	if ctx.Err() != nil {
		return nil
	}
	return s.Store.Write(ctx, func(t tx) error {
		f, ok := docstore.Get[Forecast](t, kForecasts, v.ID)
		if !ok {
			return nil
		}
		f.Origin = s.Source.Origin()
		if failure != nil {
			slog.Warn("weather: forecast not fetched", "volcano", v.ID, "err", failure)
			f.Problem, f.NextAt = failure.Error(), ptr(now.Add(min(retryAfter, s.Every)))
			t.Put(kForecasts, v.ID, f)
			return nil
		}
		for _, h := range hours {
			h.FetchedAt = now
			putHour(t, v.ID, h)
		}
		f.Problem, f.FetchedAt, f.NextAt, f.Until = "", &now, ptr(now.Add(s.Every)), &hours[len(hours)-1].At
		t.Put(kForecasts, v.ID, f)
		return nil
	})
}
