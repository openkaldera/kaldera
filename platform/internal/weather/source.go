package weather

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/http"
	"net/url"
	"os"
	"path/filepath"
	"slices"
	"strconv"
	"strings"
	"time"
)

// Volcano is a volcano the registry places.
type Volcano struct {
	ID, DisplayName string
	Lat, Lon        float64
	ElevationM      *float64
}

// Source gives the hours of a forecast over a volcano, pastDays before today included.
type Source interface {
	Fetch(ctx context.Context, v Volcano, now time.Time, pastDays int) ([]Hour, error)
	Origin() Origin
}

const (
	attribution    = "Weather data by Open-Meteo.com"
	attributionURL = "https://open-meteo.com/"
	forecastDays   = 7
	maxAnswer      = 16 << 20
)

// pressures are the levels asked for, from near sea level to about 30 km.
var pressures = []int{1000, 925, 850, 700, 600, 500, 400, 300, 250, 200, 150, 100, 70, 50, 30, 10}

// OpenMeteo reads the Open-Meteo forecast API: the public one, or a copy the observatory runs itself.
type OpenMeteo struct {
	URL string
	// Model is a weather model the API names; empty lets it choose the best for the place.
	Model string
	// APIKeyFile holds the key of a paid plan, read on every use.
	APIKeyFile string
	HTTP       *http.Client
}

func (o *OpenMeteo) Origin() Origin {
	return Origin{Source: "online", Model: o.Model, Attribution: attribution, AttributionURL: attributionURL}
}

func (o *OpenMeteo) Fetch(ctx context.Context, v Volcano, _ time.Time, pastDays int) ([]Hour, error) {
	names := []string{"precipitation", "temperature_2m", "wind_speed_10m", "wind_direction_10m"}
	for _, p := range pressures {
		for _, k := range []string{"geopotential_height", "wind_speed", "wind_direction", "temperature"} {
			names = append(names, levelName(k, p))
		}
	}
	q := url.Values{"latitude": {decimal(v.Lat)}, "longitude": {decimal(v.Lon)}, "hourly": {strings.Join(names, ",")}, "wind_speed_unit": {"ms"},
		"timeformat": {"unixtime"}, "timezone": {"GMT"}, "past_days": {strconv.Itoa(pastDays)}, "forecast_days": {strconv.Itoa(forecastDays)}}
	if o.Model != "" {
		q.Set("models", o.Model)
	}
	if o.APIKeyFile != "" {
		b, err := os.ReadFile(o.APIKeyFile)
		if err != nil {
			return nil, errors.New("the API key file cannot be read")
		}
		q.Set("apikey", strings.TrimSpace(string(b)))
	}
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, strings.TrimRight(o.URL, "/")+"/v1/forecast?"+q.Encode(), nil)
	if err != nil {
		return nil, errors.New("the source's address is not valid")
	}
	hc := o.HTTP
	if hc == nil {
		hc = &http.Client{Timeout: 30 * time.Second}
	}
	res, err := hc.Do(req)
	if err != nil {
		// The address holds the key: keep only the cause.
		var ue *url.Error
		if errors.As(err, &ue) {
			err = ue.Err
		}
		return nil, fmt.Errorf("the source cannot be reached: %w", err)
	}
	defer res.Body.Close()
	body, err := io.ReadAll(io.LimitReader(res.Body, maxAnswer))
	if err != nil {
		return nil, fmt.Errorf("the source's answer was cut short: %w", err)
	}
	if res.StatusCode != http.StatusOK {
		var e struct {
			Reason string `json:"reason"`
		}
		_ = json.Unmarshal(body, &e)
		if len(e.Reason) > 200 {
			e.Reason = e.Reason[:200]
		}
		return nil, errors.New(strings.TrimSuffix(fmt.Sprintf("the source answered %d: %s", res.StatusCode, e.Reason), ": "))
	}
	return parse(body)
}

// Files reads the same answers from a folder, one <volcano>.json each, for a site without internet access.
type Files struct {
	Dir   string
	Model string
}

func (f *Files) Origin() Origin {
	return Origin{Source: "file", Model: f.Model, Attribution: attribution, AttributionURL: attributionURL}
}

func (f *Files) Fetch(_ context.Context, v Volcano, now time.Time, _ int) ([]Hour, error) {
	if v.ID == "" || v.ID != filepath.Base(v.ID) || strings.HasPrefix(v.ID, ".") {
		return nil, errors.New("the volcano's id cannot name a file")
	}
	file, err := os.Open(filepath.Join(f.Dir, v.ID+".json"))
	if errors.Is(err, os.ErrNotExist) {
		return nil, fmt.Errorf("there is no file %s.json", v.ID)
	}
	if err != nil {
		return nil, fmt.Errorf("%s.json cannot be opened", v.ID)
	}
	defer file.Close()
	body, err := io.ReadAll(io.LimitReader(file, maxAnswer))
	if err != nil {
		return nil, fmt.Errorf("%s.json cannot be read", v.ID)
	}
	hours, err := parse(body)
	if err != nil {
		return nil, err
	}
	if last := hours[len(hours)-1].At; last.Before(now) {
		return nil, fmt.Errorf("%s.json ends at %s: copy a newer forecast", v.ID, last.Format(time.RFC3339))
	}
	return hours, nil
}

func levelName(kind string, pressure int) string { return fmt.Sprintf("%s_%dhPa", kind, pressure) }

func decimal(f float64) string { return strconv.FormatFloat(f, 'f', 3, 64) }

// parse reads an answer whose times are Unix seconds and whose wind speeds are in m/s.
func parse(body []byte) ([]Hour, error) {
	var doc struct {
		Units  map[string]string          `json:"hourly_units"`
		Hourly map[string]json.RawMessage `json:"hourly"`
	}
	if err := json.Unmarshal(body, &doc); err != nil {
		return nil, errors.New("the forecast is not valid JSON")
	}
	var times []int64
	if err := json.Unmarshal(doc.Hourly["time"], &times); err != nil || len(times) == 0 {
		return nil, errors.New("the forecast has no hours, or its times are not Unix seconds")
	}
	if u, ok := doc.Units["wind_speed_10m"]; ok && u != "m/s" {
		return nil, fmt.Errorf("the forecast's wind speeds are in %s, not m/s", u)
	}
	column := func(name string) ([]*float64, error) {
		raw, ok := doc.Hourly[name]
		if !ok {
			return make([]*float64, len(times)), nil
		}
		var c []*float64
		if err := json.Unmarshal(raw, &c); err != nil || len(c) != len(times) {
			return nil, fmt.Errorf("the forecast's %s does not match its hours", name)
		}
		return c, nil
	}
	columns := map[string][]*float64{}
	names := []string{"precipitation", "temperature_2m", "wind_speed_10m", "wind_direction_10m"}
	for _, p := range pressures {
		names = append(names, levelName("geopotential_height", p), levelName("wind_speed", p), levelName("wind_direction", p), levelName("temperature", p))
	}
	for _, n := range names {
		c, err := column(n)
		if err != nil {
			return nil, err
		}
		columns[n] = c
	}
	out := make([]Hour, 0, len(times))
	withWind := false
	for i, sec := range times {
		h := Hour{At: time.Unix(sec, 0).UTC(), RainMM: columns["precipitation"][i], TemperatureC: columns["temperature_2m"][i],
			SpeedMS: columns["wind_speed_10m"][i], DirectionDeg: columns["wind_direction_10m"][i], Levels: []Level{}}
		for _, p := range pressures {
			height, speed, dir := columns[levelName("geopotential_height", p)][i], columns[levelName("wind_speed", p)][i], columns[levelName("wind_direction", p)][i]
			if height == nil || speed == nil || dir == nil {
				continue
			}
			h.Levels = append(h.Levels, Level{PressureHPa: p, HeightM: *height, SpeedMS: *speed, DirectionDeg: *dir, TemperatureC: columns[levelName("temperature", p)][i]})
		}
		slices.SortFunc(h.Levels, func(a, b Level) int {
			if a.HeightM < b.HeightM {
				return -1
			}
			return 1
		})
		withWind = withWind || len(h.Levels) > 0
		out = append(out, h)
	}
	if !withWind {
		return nil, errors.New("the forecast has no wind by height: choose a model with pressure levels")
	}
	slices.SortFunc(out, func(a, b Hour) int { return a.At.Compare(b.At) })
	return out, nil
}
