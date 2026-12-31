package weather

import (
	"math"
	"time"

	"github.com/openkaldera/kaldera/contracts/go/resname"
)

// Forecast is the state of one volcano's forecast: where it is for, where it came from and how fresh it is.
type Forecast struct {
	Name        string   `json:"name"`
	Volcano     string   `json:"volcano"`
	DisplayName string   `json:"display_name"`
	Lat         float64  `json:"lat"`
	Lon         float64  `json:"lon"`
	ElevationM  *float64 `json:"elevation_m"`
	Origin
	// State is ok, stale or none (nothing fetched yet), judged when served.
	State       string     `json:"state"`
	FetchedAt   *time.Time `json:"fetched_at"`
	AttemptedAt *time.Time `json:"attempted_at"`
	NextAt      *time.Time `json:"next_at"`
	// Until is the last hour the newest fetch covers.
	Until *time.Time `json:"until"`
	// Problem is why the last fetch failed; empty after one that worked.
	Problem string `json:"problem"`
}

// Origin is where a forecast came from.
type Origin struct {
	// Source is online, file or simulated.
	Source string `json:"source"`
	Model  string `json:"model"`
	// Attribution is the credit the data's licence asks for.
	Attribution    string `json:"attribution"`
	AttributionURL string `json:"attribution_url"`
}

// Hour is the weather over a volcano at one hour. Directions are where the wind comes from.
type Hour struct {
	At        time.Time `json:"at"`
	FetchedAt time.Time `json:"fetched_at"`
	// RainMM fell in the hour before At.
	RainMM       *float64 `json:"rain_mm"`
	TemperatureC *float64 `json:"temperature_c"`
	SpeedMS      *float64 `json:"speed_ms"`
	DirectionDeg *float64 `json:"direction_deg"`
	Levels       []Level  `json:"levels"`
}

// Level is the wind on one pressure level, lowest first.
type Level struct {
	PressureHPa  int      `json:"pressure_hpa"`
	HeightM      float64  `json:"height_m"`
	SpeedMS      float64  `json:"speed_ms"`
	DirectionDeg float64  `json:"direction_deg"`
	TemperatureC *float64 `json:"temperature_c"`
}

func (f Forecast) shown(now time.Time) Forecast {
	f.Name = resname.MustBuild("weather_forecast", f.Volcano)
	switch {
	case f.FetchedAt == nil:
		f.State = "none"
	case now.Sub(*f.FetchedAt) > staleAfter:
		f.State = "stale"
	default:
		f.State = "ok"
	}
	return f
}

func round1(v float64) float64 { return math.Round(v*10) / 10 }

// bearing is a whole number of degrees from 0 to 359.
func bearing(deg float64) float64 { return math.Mod(math.Round(math.Mod(deg, 360)+360), 360) }

func ptr[T any](v T) *T { return &v }
