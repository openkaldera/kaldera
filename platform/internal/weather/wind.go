package weather

import (
	"math"
	"time"
)

type wind struct {
	speed, from float64
	temperature *float64
}

type vector struct{ u, v float64 }

// Wind is averaged as a vector: halfway between 350° and 10° is north, not south.
func vectorOf(speed, from float64) vector {
	r := from * math.Pi / 180
	return vector{-speed * math.Sin(r), -speed * math.Cos(r)}
}

func (a vector) toward(b vector, f float64) vector {
	return vector{a.u + (b.u-a.u)*f, a.v + (b.v-a.v)*f}
}

func (a vector) speed() float64 { return math.Hypot(a.u, a.v) }

func (a vector) from() float64 { return math.Atan2(-a.u, -a.v) * 180 / math.Pi }

func between(a, b *float64, f float64) *float64 {
	if a == nil || b == nil {
		return nil
	}
	return ptr(round1(*a + (*b-*a)*f))
}

// atHeight is the wind of one hour at a height above sea level. Under the lowest level it is that level's; over the
// highest there is none.
func (h Hour) atHeight(m float64) (vector, *float64, bool) {
	if len(h.Levels) == 0 || m > h.Levels[len(h.Levels)-1].HeightM {
		return vector{}, nil, false
	}
	prev := h.Levels[0]
	if m <= prev.HeightM {
		return vectorOf(prev.SpeedMS, prev.DirectionDeg), prev.TemperatureC, true
	}
	for _, l := range h.Levels[1:] {
		if m <= l.HeightM {
			f := (m - prev.HeightM) / (l.HeightM - prev.HeightM)
			return vectorOf(prev.SpeedMS, prev.DirectionDeg).toward(vectorOf(l.SpeedMS, l.DirectionDeg), f), between(prev.TemperatureC, l.TemperatureC, f), true
		}
		prev = l
	}
	return vector{}, nil, false
}

// windAt is the wind at a time and height, from the hours on either side of it.
func windAt(hours []Hour, at time.Time, heightM float64) (wind, bool) {
	var before, after *Hour
	for i := range hours {
		if !hours[i].At.After(at) {
			before = &hours[i]
		} else if after == nil {
			after = &hours[i]
		}
	}
	if before == nil || (after == nil && !before.At.Equal(at)) {
		return wind{}, false
	}
	v, temp, ok := before.atHeight(heightM)
	if !ok {
		return wind{}, false
	}
	if after != nil && !before.At.Equal(at) {
		v2, temp2, ok := after.atHeight(heightM)
		if !ok {
			return wind{}, false
		}
		f := float64(at.Sub(before.At)) / float64(after.At.Sub(before.At))
		v, temp = v.toward(v2, f), between(temp, temp2, f)
	}
	return wind{speed: v.speed(), from: v.from(), temperature: temp}, true
}
