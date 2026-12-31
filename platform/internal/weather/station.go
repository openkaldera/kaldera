package weather

import (
	"slices"
	"strings"
	"time"

	"github.com/openkaldera/kaldera/contracts/go/resname"
	"github.com/openkaldera/kaldera/platform/internal/api"
	"github.com/openkaldera/kaldera/platform/internal/docstore"
)

// Quantities a station can measure.
const (
	qSpeed       = "wind_speed"
	qGust        = "wind_gust"
	qDirection   = "wind_direction"
	qTemperature = "temperature"
	qHumidity    = "humidity"
	qPressure    = "pressure"
	qRain        = "rain"
)

var quantities = []string{qSpeed, qGust, qDirection, qTemperature, qHumidity, qPressure, qRain}

const (
	step = 10 * time.Minute
	// lateAfter is how old the newest sample may be before a station is called late.
	lateAfter = 20 * time.Minute
)

// Station is a weather station: where it stands and which telemetry channel holds each quantity.
type Station struct {
	Name        string  `json:"name"`
	ID          string  `json:"id"`
	DisplayName string  `json:"display_name"`
	Volcano     string  `json:"volcano"`
	SiteID      *string `json:"site_id"`
	// Station is the station's code in the telemetry.
	Station    string   `json:"station"`
	Lat        float64  `json:"lat"`
	Lon        float64  `json:"lon"`
	ElevationM *float64 `json:"elevation_m"`
	// Channels holds a telemetry channel by quantity, for the quantities the station measures.
	Channels map[string]string `json:"channels"`
	// RainTotal: the rain channel is a running total, not the rain since the sample before.
	RainTotal bool `json:"rain_total"`
	Active    bool `json:"active"`
}

// Record is ten minutes of a station's readings, from At. A quantity without a sample is null.
type Record struct {
	At           time.Time `json:"at"`
	SpeedMS      *float64  `json:"speed_ms"`
	GustMS       *float64  `json:"gust_ms"`
	DirectionDeg *float64  `json:"direction_deg"`
	TemperatureC *float64  `json:"temperature_c"`
	HumidityPct  *float64  `json:"humidity_pct"`
	PressureHPa  *float64  `json:"pressure_hpa"`
	RainMM       *float64  `json:"rain_mm"`
}

// copied is how far a station's readings have been copied, and what is wrong with them.
type copied struct {
	Through  *time.Time `json:"through"`
	ReadBack *time.Time `json:"read_back"`
	NextAt   *time.Time `json:"next_at"`
	LastAt   *time.Time `json:"last_at"`
	Problems []string   `json:"problems"`
}

// recordDoc is a record as stored: with the station it belongs to.
type recordDoc struct {
	StationID string `json:"station"`
	Record
}

var (
	kStations = docstore.Kind{Table: "weather_stations"}
	kCopies   = docstore.Kind{Table: "weather_station_copies"}
	kRecords  = docstore.Kind{Table: "weather_records", Cols: []string{"station", "sort_at"}, Order: "sort_at", Index: func(v any) map[string]string {
		r := v.(*recordDoc)
		return map[string]string{"station": r.StationID, "sort_at": docstore.Stamp(r.At)}
	}}
)

func allStations(t tx) []Station {
	var out []Station
	t.List(kStations, docstore.Query{}, &out)
	slices.SortFunc(out, func(a, b Station) int { return strings.Compare(a.DisplayName+a.ID, b.DisplayName+b.ID) })
	return out
}

func getStation(t tx, id string) *Station {
	st, ok := docstore.Get[Station](t, kStations, id)
	if !ok {
		api.NotFound("weather station", id)
	}
	return st
}

// recordsOf are a station's records in [from, to), earliest first.
func recordsOf(t tx, station string, from, to time.Time) []Record {
	var docs []recordDoc
	t.List(kRecords, docstore.Match("station", station).Between(from, to), &docs)
	slices.Reverse(docs)
	out := make([]Record, len(docs))
	for i, d := range docs {
		out[i] = d.Record
	}
	return out
}

func recordID(station string, at time.Time) string {
	return station + "/" + at.UTC().Format("2006-01-02T15:04")
}

func dropRecords(t tx, station string) {
	var docs []recordDoc
	t.List(kRecords, docstore.Match("station", station), &docs)
	ids := make([]string, len(docs))
	for i, d := range docs {
		ids[i] = recordID(station, d.At)
	}
	t.Del(kRecords, ids...)
}

func stationInput(b api.Object, cur *Station) Station {
	isNew := cur == nil
	st := Station{Active: true, Channels: map[string]string{}}
	if !isNew {
		st = *cur
	}
	for _, f := range []struct {
		key string
		to  *string
	}{{"display_name", &st.DisplayName}, {"volcano", &st.Volcano}, {"station", &st.Station}} {
		if v := b.Text(f.key, 80, isNew); v != nil {
			if *v == "" {
				api.Required(f.key)
			}
			*f.to = *v
		}
	}
	st.SiteID = b.OptText("site_id", 80, st.SiteID)
	if v := b.Number("lat", -90, 90, isNew); v != nil {
		st.Lat = *v
	}
	if v := b.Number("lon", -180, 180, isNew); v != nil {
		st.Lon = *v
	}
	st.ElevationM = b.OptNumber("elevation_m", -500, 9000, st.ElevationM)
	if isNew || b.Has("channels") {
		st.Channels = channelsInput(b.Sub("channels"))
	}
	st.RainTotal = b.Bool("rain_total", st.RainTotal)
	st.Active = b.Bool("active", st.Active)
	if isNew {
		st.ID = api.NewID("ws")
		st.Name = resname.MustBuild("weather_station", st.ID)
	}
	return st
}

func channelsInput(b api.Object) map[string]string {
	out := map[string]string{}
	for q := range b {
		if !slices.Contains(quantities, q) {
			api.BadField("channels", "channels may name %s", strings.Join(quantities, ", "))
		}
		if v := b.Text(q, 80, false); v != nil && *v != "" {
			out[q] = *v
		}
	}
	if len(out) == 0 {
		api.BadField("channels", "channels must name at least one channel")
	}
	return out
}

type shownStation struct {
	Station
	// State is ok, late or none (no reading yet), judged when served.
	State    string     `json:"state"`
	LastAt   *time.Time `json:"last_at"`
	Problems []string   `json:"problems"`
	Latest   *latest    `json:"latest"`
}

// latest is the newest reading of each quantity, and the rain up to now.
type latest struct {
	Record
	Rain1hMM  *float64 `json:"rain_1h_mm"`
	Rain24hMM *float64 `json:"rain_24h_mm"`
}

func showStation(t tx, st Station, now time.Time) shownStation {
	out := shownStation{Station: st, State: "none", Problems: []string{}}
	if c, ok := docstore.Get[copied](t, kCopies, st.ID); ok {
		out.LastAt = c.LastAt
		out.Problems = append(out.Problems, c.Problems...)
	}
	if out.LastAt == nil {
		return out
	}
	out.State = "ok"
	if now.Sub(*out.LastAt) > lateAfter {
		out.State = "late"
	}
	out.Latest = latestOf(recordsOf(t, st.ID, now.Add(-24*time.Hour), now.Add(step)), now)
	return out
}

// latestOf reads the newest record, filled from the one before: a record that has just begun may lack a quantity.
func latestOf(rs []Record, now time.Time) *latest {
	if len(rs) == 0 {
		return nil
	}
	l := latest{Record: rs[len(rs)-1], Rain1hMM: rainSince(rs, now.Add(-time.Hour)), Rain24hMM: rainSince(rs, now.Add(-24*time.Hour))}
	if len(rs) > 1 {
		if b := rs[len(rs)-2]; l.At.Sub(b.At) == step {
			for _, f := range []struct{ to, from **float64 }{{&l.SpeedMS, &b.SpeedMS}, {&l.GustMS, &b.GustMS}, {&l.DirectionDeg, &b.DirectionDeg},
				{&l.TemperatureC, &b.TemperatureC}, {&l.HumidityPct, &b.HumidityPct}, {&l.PressureHPa, &b.PressureHPa}} {
				if *f.to == nil {
					*f.to = *f.from
				}
			}
		}
	}
	return &l
}

func rainSince(rs []Record, from time.Time) *float64 {
	var sum *float64
	for _, r := range rs {
		if r.RainMM != nil && !r.At.Before(from) {
			if sum == nil {
				sum = ptr(0.0)
			}
			*sum += *r.RainMM
		}
	}
	if sum != nil {
		*sum = round2(*sum)
	}
	return sum
}

// meanWind is the mean speed over records and the direction of their mean vector.
func meanWind(rs []Record) (speed, from float64, gust *float64, n int) {
	var sum vector
	for _, r := range rs {
		if r.SpeedMS == nil || r.DirectionDeg == nil {
			continue
		}
		v := vectorOf(*r.SpeedMS, *r.DirectionDeg)
		sum.u, sum.v = sum.u+v.u, sum.v+v.v
		speed += *r.SpeedMS
		if r.GustMS != nil && (gust == nil || *r.GustMS > *gust) {
			gust = r.GustMS
		}
		n++
	}
	if n > 0 {
		speed /= float64(n)
	}
	return speed, sum.from(), gust, n
}
