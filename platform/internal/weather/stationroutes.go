package weather

import (
	"net/http"
	"time"

	"github.com/openkaldera/kaldera/platform/internal/api"
	"github.com/openkaldera/kaldera/platform/internal/docstore"
)

const (
	pStations      = "weather.stations.read"
	pStationUpdate = "weather.stations.update"
)

func (c *call) write(fn func(t tx)) { docstore.Run(c.Ctx(), c.s.Store.Write, fn) }

// window reads from and to, at most maxWindow apart.
func (c *call) window(from, to time.Time) (time.Time, time.Time) {
	from, to = c.time("from", from), c.time("to", to)
	if !from.Before(to) {
		api.BadField("to", "to must be after from")
	}
	if to.Sub(from) > maxWindow {
		api.BadField("to", "the window may be at most %d days", int(maxWindow.Hours()/24))
	}
	return from, to
}

func (s *Service) stationRoutes(mux *http.ServeMux) {
	s.handle(mux, "GET /v1/stations", pStations, func(c *call) {
		volcano := c.Query("volcano")
		out := []shownStation{}
		c.read(func(t tx) {
			for _, st := range allStations(t) {
				if volcano == "" || st.Volcano == volcano {
					out = append(out, showStation(t, st, c.Now))
				}
			}
		})
		c.Reply(200, map[string]any{"configured": s.Readings != nil, "simulated": isSimulated(s.Readings), "stations": out})
	})
	s.handle(mux, "POST /v1/stations", pStationUpdate, func(c *call) {
		st := stationInput(c.Object(false), nil)
		var out shownStation
		c.write(func(t tx) {
			t.Add(kStations, st.ID, &st)
			out = showStation(t, st, c.Now)
		})
		c.Audit("station created", st.Name)
		c.Reply(201, out)
	})
	s.handle(mux, "PATCH /v1/stations/{id}", pStationUpdate, func(c *call) {
		b := c.Object(false)
		var out shownStation
		c.write(func(t tx) {
			cur := getStation(t, c.Path("id"))
			st := stationInput(b, cur)
			t.Put(kStations, st.ID, &st)
			if !sameSource(*cur, st) {
				t.Del(kCopies, st.ID)
			}
			out = showStation(t, st, c.Now)
		})
		c.Audit("station updated", out.Name)
		c.Reply(200, out)
	})
	s.handle(mux, "DELETE /v1/stations/{id}", pStationUpdate, func(c *call) {
		var name string
		c.write(func(t tx) {
			st := getStation(t, c.Path("id"))
			name = st.Name
			dropRecords(t, st.ID)
			t.Del(kCopies, st.ID)
			t.Del(kStations, st.ID)
		})
		c.Audit("station deleted", name)
		c.Reply(204, nil)
	})
	s.handle(mux, "GET /v1/stations/{id}/records", pStations, func(c *call) {
		from, to := c.window(c.Now.Add(-24*time.Hour), c.Now)
		var records []Record
		c.read(func(t tx) { records = recordsOf(t, getStation(t, c.Path("id")).ID, from, to) })
		c.Reply(200, map[string]any{"station": c.Path("id"), "from": from, "to": to, "step_minutes": int(step.Minutes()), "records": records})
	})
	s.handle(mux, "GET /v1/stations/{id}/wind", pStations, func(c *call) {
		from, to := c.window(c.Now.Add(-time.Hour), c.Now)
		var records []Record
		c.read(func(t tx) { records = recordsOf(t, getStation(t, c.Path("id")).ID, from.Truncate(step), to) })
		speed, dir, gust, n := meanWind(records)
		if n == 0 {
			api.NotFound("measured wind for that time")
		}
		c.Reply(200, map[string]any{"station": c.Path("id"), "from": from, "to": to, "speed_ms": round1(speed), "gust_ms": gust, "direction_deg": bearing(dir),
			"toward_deg": bearing(dir + 180), "records": n})
	})
}
