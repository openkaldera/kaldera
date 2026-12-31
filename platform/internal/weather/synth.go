package weather

import (
	"context"
	"hash/fnv"
	"math"
	"time"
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
