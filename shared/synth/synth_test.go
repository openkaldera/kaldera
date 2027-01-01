package synth

import (
	"math"
	"testing"
)

func peak(g *Geometry, e Event, station string, comp byte, from, to float64) (v, at float64) {
	for t := from; t < to; t += 0.01 {
		if x := math.Abs(g.Value(e, station, comp, t)); x > v {
			v, at = x, t
		}
	}
	return v, at
}

func TestExplosion(t *testing.T) {
	g := &Geometry{Summit: GeoPoint{Lat: -7.54, Lon: 100.44, ElevM: 2900}, VpKmS: 2.5, VpVs: 1.73,
		Stations: map[string]GeoPoint{"NEAR": {Lat: -7.55, Lon: 100.44, ElevM: 2400}, "FAR": {Lat: -7.60, Lon: 100.44, ElevM: 1200}}}
	e := Event{Kind: Explosion, Onset: 1000, Duration: 120, Size: 50000, Seed: 7}
	e.East, e.North, e.Up = SourceOf(Explosion, 7)
	near, _ := peak(g, e, "NEAR", 'Z', 1000, 1120)
	far, _ := peak(g, e, "FAR", 'Z', 1000, 1120)
	if near < 20000 || far >= near {
		t.Errorf("ground: near %g, far %g", near, far)
	}
	// The pressure wave is slower than the ground's.
	_, soon := peak(g, e, "NEAR", 'F', 1000, 1060)
	_, late := peak(g, e, "FAR", 'F', 1000, 1060)
	if soon < 1003 || soon > 1006 || late < 1018 || late > 1022 {
		t.Errorf("sound arrives at %g and %g", soon, late)
	}
	for _, other := range []int{VT, MP, LF, Rockfall, Tremor} {
		if v, _ := peak(g, Event{Kind: other, Onset: 1000, Duration: 30, Size: 5000}, "NEAR", 'F', 1000, 1030); v != 0 {
			t.Errorf("kind %d is heard by an infrasound sensor", other)
		}
	}
}

func TestCounts(t *testing.T) {
	if Counts(1e12) != math.MaxInt32 || Counts(-1e12) != math.MinInt32 || Counts(-12.7) != -12 {
		t.Error("a sample is clipped and cut to a whole number")
	}
}
