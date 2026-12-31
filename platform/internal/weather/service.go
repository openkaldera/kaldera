// Package weather keeps the forecast wind by height, temperature and rain over each volcano of the registry, copied
// from a weather model at a set interval. contracts/openapi/weather.yaml is its contract.
package weather

import (
	"net/http"
	"strconv"
	"time"

	"github.com/openkaldera/kaldera/platform/internal/api"
	"github.com/openkaldera/kaldera/platform/internal/auth"
	"github.com/openkaldera/kaldera/platform/internal/authz"
	"github.com/openkaldera/kaldera/platform/internal/docstore"
)

const (
	pRead = "weather.forecasts.read"

	// staleAfter is how old the last fetch may be before a forecast is called stale: models run every six hours.
	staleAfter = 12 * time.Hour
	maxWindow  = 14 * 24 * time.Hour
	maxHeightM = 35000
)

type Service struct {
	Store Store
	Auth  *auth.Store
	Authz *authz.Authorizer
	Now   func() time.Time
	// Source is where forecasts come from. Nil: none is configured, and only what is already kept is served.
	Source Source
	// Volcanoes lists the registry's placed volcanoes.
	Volcanoes Volcanoes
	// Every is the time between two fetches of a volcano's forecast.
	Every time.Duration

	routes []Route
}

// Route is one operation, with the permission it needs.
type Route = api.Route

func (s *Service) now() time.Time { return api.Clock(s.Now) }

func (s *Service) server() api.Server {
	return api.Server{Name: "weather", Title: "the weather service", Auth: s.Auth, Authz: s.Authz, Now: s.Now}
}

func (s *Service) handle(mux *http.ServeMux, pattern, permission string, fn func(c *call)) {
	s.routes = append(s.routes, s.server().Handle(mux, pattern, permission, func(c *api.Call) { fn(&call{Call: c, s: s}) }))
}

type call struct {
	*api.Call
	s *Service
}

func (c *call) read(fn func(t tx)) { docstore.Run(c.Ctx(), c.s.Store.Read, fn) }

func (c *call) time(key string, def time.Time) time.Time {
	v := c.Query(key)
	if v == "" {
		return def
	}
	t, err := time.Parse(time.RFC3339Nano, v)
	if err != nil {
		api.BadField(key, "%s must be an RFC 3339 time", key)
	}
	return t.UTC()
}

// Routes registers every operation of the contract.
func (s *Service) Routes(mux *http.ServeMux) []Route {
	s.routes = nil
	s.handle(mux, "GET /v1/forecasts", pRead, func(c *call) {
		out := []Forecast{}
		c.read(func(t tx) {
			for _, f := range allForecasts(t) {
				out = append(out, f.shown(c.Now))
			}
		})
		c.Reply(200, map[string]any{"configured": s.Source != nil, "forecasts": out})
	})
	s.handle(mux, "GET /v1/forecasts/{volcano}", pRead, func(c *call) {
		from := c.time("from", c.Now.Add(-24*time.Hour))
		to := c.time("to", from.Add(96*time.Hour))
		if !from.Before(to) {
			api.BadField("to", "to must be after from")
		}
		if to.Sub(from) > maxWindow {
			api.BadField("to", "the window may be at most %d days", int(maxWindow.Hours()/24))
		}
		var f *Forecast
		var hours []Hour
		c.read(func(t tx) {
			f = getForecast(t, c.Path("volcano"))
			hours = hoursOf(t, f.Volcano, from, to)
		})
		c.Reply(200, map[string]any{"forecast": f.shown(c.Now), "from": from, "to": to, "hours": hours})
	})
	s.handle(mux, "GET /v1/forecasts/{volcano}/wind", pRead, func(c *call) {
		at := c.time("at", c.Now)
		raw := c.Query("height_m")
		if raw == "" {
			api.Required("height_m")
		}
		height, err := strconv.ParseFloat(raw, 64)
		if err != nil || !(height >= 0 && height <= maxHeightM) {
			api.BadField("height_m", "height_m must be a number from 0 to %d", maxHeightM)
		}
		var f *Forecast
		var hours []Hour
		c.read(func(t tx) {
			f = getForecast(t, c.Path("volcano"))
			first := at.Truncate(time.Hour)
			hours = hoursOf(t, f.Volcano, first, first.Add(time.Hour+time.Second))
		})
		w, ok := windAt(hours, at, height)
		if !ok {
			api.NotFound("wind for that time and height")
		}
		shown := f.shown(c.Now)
		c.Reply(200, map[string]any{"volcano": f.Volcano, "at": at, "height_m": height, "speed_ms": round1(w.speed), "direction_deg": bearing(w.from),
			"toward_deg": bearing(w.from + 180), "temperature_c": w.temperature, "fetched_at": f.FetchedAt, "state": shown.State})
	})
	return s.routes
}
