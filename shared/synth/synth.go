// Package synth makes the signals volcanoes make, for simulators, demonstrations and exercises: pure functions of the
// event, the station, the component and the absolute time, so any sample can be made again.
package synth

import (
	"hash/fnv"
	"math"
)

// Event kinds.
const (
	VT        = iota // volcano-tectonic: impulsive, P then S
	MP               // multiphase: several emergent pulses
	LF               // low-frequency
	Rockfall         // a long spindle of broadband energy
	Tremor           // harmonic, a smooth envelope
	Explosion        // a slow first motion, a broadband coda, and a pressure wave at infrasound sensors
)

// Event is one source.
type Event struct {
	Kind  int     `json:"kind"`
	Onset float64 `json:"onset"` // seconds since the Unix epoch, at the source (before the station's delay)
	// The source, relative to the summit in km: east, north, and up (negative is below the summit).
	East     float64 `json:"east"`
	North    float64 `json:"north"`
	Up       float64 `json:"up"`
	Duration float64 `json:"duration"` // seconds
	Size     float64 `json:"size"`     // amplitude scale, counts
	Seed     uint64  `json:"seed,string"`
}

// soundKmS is the speed of the pressure wave.
const soundKmS = 0.34

// Geometry places stations and the summit, so arrivals follow distance. Without it, each station has a
// fixed delay and gain derived from its code (the original synthetic, for tests that need no geometry).
type Geometry struct {
	Summit   GeoPoint            `json:"summit"`
	Stations map[string]GeoPoint `json:"stations"` // by station code
	VpKmS    float64             `json:"vp_km_s"`
	VpVs     float64             `json:"vp_vs"`
}

// GeoPoint is a position: degrees and metres above sea level.
type GeoPoint struct {
	Lat   float64 `json:"lat"`
	Lon   float64 `json:"lon"`
	ElevM float64 `json:"elevation_m"`
}

// ENU returns p relative to the summit in km (east, north, up), on a local flat earth (fine within tens of km).
func (g *Geometry) ENU(p GeoPoint) (float64, float64, float64) {
	const kmPerDeg = 111.195
	east := (p.Lon - g.Summit.Lon) * kmPerDeg * math.Cos(g.Summit.Lat*math.Pi/180)
	north := (p.Lat - g.Summit.Lat) * kmPerDeg
	return east, north, (p.ElevM - g.Summit.ElevM) / 1000
}

// Source returns an event's source as a position (degrees, metres above sea level).
func (g *Geometry) Source(e Event) GeoPoint {
	const kmPerDeg = 111.195
	return GeoPoint{Lat: g.Summit.Lat + e.North/kmPerDeg, Lon: g.Summit.Lon + e.East/(kmPerDeg*math.Cos(g.Summit.Lat*math.Pi/180)),
		ElevM: g.Summit.ElevM + e.Up*1000}
}

// Arrival returns a station's P delay, S delay (seconds after the origin time) and amplitude factor for an event.
func (g *Geometry) Arrival(e Event, station string) (p, s, gain float64) {
	d, gn := stationProps(station)
	if g == nil {
		return d, d + 0.8 + d, gn
	}
	st, ok := g.Stations[station]
	if !ok {
		return d, d + 0.8 + d, gn
	}
	x, y, z := g.ENU(st)
	dist := math.Sqrt((x-e.East)*(x-e.East) + (y-e.North)*(y-e.North) + (z-e.Up)*(z-e.Up))
	return dist / g.VpKmS, dist / (g.VpKmS / g.VpVs), gn * 2 / math.Max(dist, 1)
}

// station properties derived from its code: distance (delay) and site amplification.
func stationProps(station string) (delay, gain float64) {
	h := fnv.New64a()
	h.Write([]byte(station))
	x := Mix(h.Sum64())
	return float64(x%150) / 100, 0.6 + float64((x>>16)%80)/100
}

func componentGain(c byte) float64 {
	switch c {
	case 'N', '1':
		return 0.8
	case 'E', '2':
		return 0.7
	}
	return 1
}

// Unit returns a value in [0, 1) from a hash.
func Unit(h uint64) float64 { return float64(h>>11) / (1 << 53) }

// wave is a packet of sinusoids with frequencies in [f0, f1) Hz, phase-randomised by seed.
func wave(seed uint64, f0, f1, dt float64) float64 {
	v := 0.0
	for j := uint64(0); j < 3; j++ {
		f := f0 + (f1-f0)*Unit(Mix(seed+j*7919))
		ph := 2 * math.Pi * Unit(Mix(seed+j*104729))
		v += math.Sin(2*math.Pi*f*dt+ph) / 3
	}
	return v
}

func onsetEnv(dt, rise, decay float64) float64 {
	if dt < 0 {
		return 0
	}
	return (1 - math.Exp(-dt/rise)) * math.Exp(-dt/decay)
}

// Value is the event's contribution at time t (Unix seconds) on a station's component. A nil geometry gives each
// station a fixed delay and gain derived from its code. Component 'F' is an infrasound sensor: it hears only
// explosions.
func (g *Geometry) Value(e Event, station string, comp byte, t float64) float64 {
	if comp == 'F' {
		return g.pressure(e, station, t)
	}
	delay, sDelay, gain := g.Arrival(e, station)
	dt := t - (e.Onset + delay)
	if dt < 0 || dt > e.Duration+30 {
		return 0
	}
	a := e.Size * gain * componentGain(comp)
	cs := e.Seed ^ uint64(comp)<<32 // components differ in phase
	switch e.Kind {
	case VT:
		sp := sDelay - delay // S-P grows with distance
		p := onsetEnv(dt, 0.03, 1.8) * wave(cs, 6, 12, dt)
		hs := 1.3
		if comp != 'Z' {
			hs = 2.2
		}
		s := hs * onsetEnv(dt-sp, 0.05, 2.8) * wave(cs+1, 4, 8, dt)
		return a * (p + s)
	case MP:
		v := 0.0
		for j, at := range []float64{0, 1.6, 3.4} {
			v += (1 - 0.25*float64(j)) * onsetEnv(dt-at, 0.25, 3.5) * wave(cs+uint64(j), 3, 6, dt)
		}
		return a * v
	case LF:
		return a * onsetEnv(dt, 0.8, 6) * wave(cs, 1, 2.5, dt)
	case Rockfall:
		if dt > e.Duration {
			return 0
		}
		env := math.Pow(math.Sin(math.Pi*dt/e.Duration), 2) * (1 + 0.6*math.Sin(2*math.Pi*dt/7.3))
		noise := float64(int64(Mix(cs^SampleIndex(t))%2001)-1000) / 1000 // broadband
		return a * env * (0.6*noise + 0.4*wave(cs, 5, 15, dt))
	case Explosion:
		slow := onsetEnv(dt, 1.5, 9) * math.Sin(2*math.Pi*0.15*dt)
		broad := onsetEnv(dt, 0.4, e.Duration/4) * (0.7*wave(cs, 1, 5, dt) + 0.3*wave(cs+1, 5, 12, dt))
		return a * (0.8*slow + broad)
	default: // tremor: harmonic, smooth envelope
		if dt > e.Duration {
			return 0
		}
		env := math.Pow(math.Sin(math.Pi*dt/e.Duration), 2)
		f := 1.8 + 0.4*Unit(cs)
		return a * env * (math.Sin(2*math.Pi*f*dt) + 0.5*math.Sin(2*math.Pi*2*f*dt+1) + 0.25*math.Sin(2*math.Pi*3*f*dt+2))
	}
}

// pressure is the explosion's wave through the air: a push, a pull, and a little noise behind them.
func (g *Geometry) pressure(e Event, station string, t float64) float64 {
	if e.Kind != Explosion {
		return 0
	}
	dist := 3.0
	if g != nil {
		if st, ok := g.Stations[station]; ok {
			x, y, z := g.ENU(st)
			dist = max(math.Sqrt((x-e.East)*(x-e.East)+(y-e.North)*(y-e.North)+(z-e.Up)*(z-e.Up)), 0.5)
		}
	}
	dt := t - e.Onset - dist/soundKmS
	if dt < 0 || dt > e.Duration {
		return 0
	}
	const half = 0.6
	v := 0.15 * onsetEnv(dt, 0.5, e.Duration/5) * wave(e.Seed, 1, 6, dt)
	if dt < 2*half {
		v += math.Sin(math.Pi * dt / half)
	}
	return e.Size * v * 2 / math.Max(dist, 1)
}

// SampleIndex is a per-sample noise index, independent of the sample rate.
func SampleIndex(t float64) uint64 { return uint64(math.Round(t * 1000)) }

// Background is a quiet station: a constant offset, a 0.2 Hz microseism and white noise.
func Background(station string, comp byte, t float64) float64 {
	h := fnv.New64a()
	h.Write([]byte(station))
	h.Write([]byte{comp})
	seed := h.Sum64()
	return 2000 + 400*math.Sin(2*math.Pi*0.2*t+float64(seed%97)) + float64(int64(Mix(seed^SampleIndex(t))%601)-300)
}

// Counts rounds a value to a sample.
func Counts(v float64) int32 { return int32(math.Max(math.MinInt32, math.Min(math.MaxInt32, v))) }

// SourceOf places an event within a few km of the summit, at a depth typical of its kind (a ground truth to locate).
func SourceOf(kind int, h uint64) (east, north, up float64) {
	r := func(k uint64) float64 { return Unit(Mix(h ^ k)) }
	radius, top, bottom := 1.5, 0.3, 1.5
	switch kind {
	case VT:
		radius, top, bottom = 2.0, 0.8, 6.0
	case LF:
		radius, top, bottom = 1.2, 0.5, 2.5
	case Rockfall:
		radius, top, bottom = 0.8, 0.05, 0.1 // on the surface, near the dome
	case Explosion:
		radius, top, bottom = 0.2, 0.05, 0.3
	case Tremor:
		radius, top, bottom = 0.6, 0.8, 1.5
	}
	az, dist := 2*math.Pi*r(11), radius*math.Sqrt(r(12))
	return dist * math.Sin(az), dist * math.Cos(az), -(top + (bottom-top)*r(13))
}

// Mix is splitmix64's finaliser: a fast, well-distributed hash of one word.
func Mix(z uint64) uint64 {
	z += 0x9e3779b97f4a7c15
	z = (z ^ (z >> 30)) * 0xbf58476d1ce4e5b9
	z = (z ^ (z >> 27)) * 0x94d049bb133111eb
	return z ^ (z >> 31)
}
