package weather

import (
	"context"
	"hash/fnv"
	"math"
	"time"

	"github.com/openkaldera/kaldera/contracts/go/resname"
	"github.com/openkaldera/kaldera/platform/internal/observations"
)

// Simulated makes up a plausible tropical forecast for demonstrations: light easterlies low down, strong westerlies
// near 12 km, easterlies in the stratosphere, and afternoon rain. The same hour always has the same weather.
type Simulated struct{}

func (Simulated) Origin() Origin { return Origin{Source: "simulated"} }

var standardHeights = map[int]float64{1000: 110, 925: 780, 850: 1500, 700: 3110, 600: 4380, 500: 5840, 400: 7560, 300: 9640, 250: 10900, 200: 12380,
	150: 14180, 100: 16610, 70: 18700, 50: 20700, 30: 23950, 10: 31200}

func (Simulated) Fetch(_ context.Context, v Volcano, now time.Time, pastDays int) ([]Hour, error) {
	start := now.UTC().Truncate(24*time.Hour).AddDate(0, 0, -pastDays)
	out := make([]Hour, 0, (pastDays+forecastDays)*24)
	for i := range (pastDays + forecastDays) * 24 {
		out = append(out, simulatedHour(v, start.Add(time.Duration(i)*time.Hour)))
	}
	return out, nil
}

func simulatedHour(v Volcano, at time.Time) Hour {
	days := float64(at.Unix()) / 86400
	phase := chance(v.ID, 0) * 2 * math.Pi
	slow := math.Sin(2*math.Pi*days/5.3 + phase)
	quick := math.Sin(2*math.Pi*days/1.7 + 2*phase)
	h := Hour{At: at, Levels: make([]Level, 0, len(pressures))}
	for _, p := range pressures {
		z := standardHeights[p] / 1000
		jet := math.Exp(-math.Pow((z-12.5)/4.5, 2))
		upper := 1 / (1 + math.Exp(-(z-19)/1.2))
		u := -4 - 1.5*slow + (24+7*slow)*jet - 13*upper
		w := 2*quick + 5*jet*math.Sin(2*math.Pi*days/3.1+phase) + 1.5*slow
		vec := vector{u, w}
		temp := 27 - 6.3*z
		if z > 16.6 {
			temp = -78 + 2.2*(z-16.6)
		}
		h.Levels = append(h.Levels, Level{PressureHPa: p, HeightM: standardHeights[p] + round1(12*slow), SpeedMS: round1(vec.speed()), DirectionDeg: bearing(vec.from()),
			TemperatureC: ptr(round1(temp + quick))})
	}
	local := math.Mod(days*24+v.Lon/15+48, 24)
	day := int64(math.Floor(days + v.Lon/360))
	rain := 0.0
	if size := chance(v.ID, day); size > 0.45 {
		peak := 14 + 4*chance(v.ID, -day)
		rain = (size - 0.4) * 32 * math.Exp(-math.Pow((local-peak)/1.6, 2))
	}
	if rain < 0.1 {
		rain = 0
	}
	elevation := 0.0
	if v.ElevationM != nil {
		elevation = *v.ElevationM / 1000
	}
	low := h.Levels[1]
	h.RainMM = ptr(round1(rain))
	h.TemperatureC = ptr(round1(27 - 6.3*elevation + 4*math.Sin(2*math.Pi*(local-9)/24)))
	h.SpeedMS, h.DirectionDeg = ptr(round1(low.SpeedMS*0.6)), ptr(low.DirectionDeg)
	return h
}

// chance is a number from 0 to 1 fixed by a volcano and a day.
func chance(id string, day int64) float64 {
	h := fnv.New32a()
	h.Write([]byte(id + time.Unix(day*86400, 0).UTC().Format("2006-01-02")))
	return float64(h.Sum32()%1000) / 999
}

// SimulatedReadings makes up what a station would measure, for demonstrations: the simulated weather, a little off and
// gusty, one sample a minute. The same minute always reads the same.
type SimulatedReadings struct{}

func isSimulated(r Readings) bool {
	_, ok := r.(SimulatedReadings)
	return ok
}

func (SimulatedReadings) Samples(_ context.Context, st Station, quantity string, from, to time.Time) ([]observations.Sample, error) {
	v := Volcano{ID: st.Volcano, Lat: st.Lat, Lon: st.Lon, ElevationM: st.ElevationM}
	own := chance(st.ID, 0)
	hours := map[int64]Hour{}
	hour := func(at time.Time) Hour {
		h, ok := hours[at.Unix()]
		if !ok {
			h = simulatedHour(v, at)
			hours[at.Unix()] = h
		}
		return h
	}
	first := from.Truncate(time.Minute)
	if first.Before(from) {
		first = first.Add(time.Minute)
	}
	begin, total := first, 0.0
	if quantity == qRain && st.RainTotal {
		begin = first.Truncate(24 * time.Hour)
	}
	var out []observations.Sample
	for at := begin; at.Before(to); at = at.Add(time.Minute) {
		a, b := hour(at.Truncate(time.Hour)), hour(at.Truncate(time.Hour).Add(time.Hour))
		f := float64(at.Minute()) / 60
		m := float64(at.Unix() / 60)
		wave := math.Sin(m/47+own*6) + 0.5*math.Sin(m/13+own*3)
		noise := chance(st.ID+quantity, at.Unix()/60) - 0.5
		wind := vectorOf(*a.SpeedMS, *a.DirectionDeg).toward(vectorOf(*b.SpeedMS, *b.DirectionDeg), f)
		speed := math.Max(0, wind.speed()*(0.75+0.5*own)*(1+0.18*wave))
		s := observations.Sample{At: at}
		switch quantity {
		case qSpeed:
			s.Value, s.Unit = math.Max(0, speed*(1+0.3*noise)), "m/s"
		case qGust:
			s.Value, s.Unit = speed*(1.35+0.4*noise), "m/s"
		case qDirection:
			s.Value, s.Unit = bearing(wind.from()+25*(own-0.5)+12*wave+20*noise), "deg"
		case qTemperature:
			s.Value, s.Unit = *a.TemperatureC+(*b.TemperatureC-*a.TemperatureC)*f+2*(own-0.5)+0.4*wave, "C"
		case qHumidity:
			s.Value, s.Unit = math.Min(100, 78+6*wave+math.Min(16, 8**b.RainMM)), "%"
		case qPressure:
			height := 0.0
			if st.ElevationM != nil {
				height = *st.ElevationM
			}
			s.Value, s.Unit = 1011*math.Exp(-height/8400)+0.8*math.Sin(m/114.6), "hPa"
		case qRain:
			s.Value, s.Unit = math.Round(*b.RainMM/60*(0.6+0.8*own)*(1+1.6*noise)*100)/100, "mm"
			if st.RainTotal {
				if at.Equal(at.Truncate(24 * time.Hour)) {
					total = 0
				}
				total += s.Value
				s.Value = total
			}
		}
		if !at.Before(first) {
			out = append(out, s)
		}
	}
	return out, nil
}

// SeedStations writes two made-up stations at the demonstration volcano when there are none.
func (s *Service) SeedStations(ctx context.Context) error {
	channels := func(skip ...string) map[string]string {
		out := map[string]string{qSpeed: "wind-speed", qGust: "wind-gust", qDirection: "wind-direction", qTemperature: "air-temp", qHumidity: "humidity", qPressure: "pressure", qRain: "rain"}
		for _, q := range skip {
			delete(out, q)
		}
		return out
	}
	return s.Store.Write(ctx, func(t tx) error {
		if len(allStations(t)) > 0 {
			return nil
		}
		for _, st := range []Station{
			{ID: "ws-sample-post", DisplayName: "Post Bravo", SiteID: ptr("site-pos-bravo"), Station: "WX01", Lat: -7.48, Lon: 100.42, ElevationM: ptr(1300.0), Channels: channels()},
			{ID: "ws-sample-summit", DisplayName: "Summit east", SiteID: ptr("site-st02"), Station: "WX02", Lat: -7.5216, Lon: 100.4621, ElevationM: ptr(2280.0),
				Channels: channels(qPressure), RainTotal: true},
		} {
			st.Name, st.Volcano, st.Active = resname.MustBuild("weather_station", st.ID), "volcano1", true
			t.Add(kStations, st.ID, &st)
		}
		return nil
	})
}
