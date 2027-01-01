package scream

import (
	"math"
	"time"

	"github.com/openkaldera/kaldera/shared/synth"
)

// A volcanic synthetic signal, for demonstrations and for exercising the picker. Like SynthSample it is a
// pure function, here of the station, the component and the absolute time, so every station sees the same events
// (each with its own delay and amplitude) and the verifier can recompute any sample.
//
// Time is cut into 90-second slots. About half of the slots hold an event, starting somewhere in the slot's first
// 30 seconds: volcano-tectonic (impulsive, P then S), multiphase (several emergent pulses), low-frequency,
// rockfall (a long spindle of broadband energy) or a short tremor episode. Under it runs white noise, a 0.2 Hz
// microseism and a constant offset, so filters and demeaning are exercised too.
//
// With repeaters (SetVolcanicRepeaters), half of the events come instead from a few fixed sources, one per family:
// the same place, kind and waveform each time, at a different size, as repeating earthquakes (multiplets) do.

// VolcanicSlotSeconds is the length of one slot.
const VolcanicSlotSeconds = 90

// VolcanicEvent describes the event in a slot, for tests and for checking a detector against the truth.
type VolcanicEvent struct {
	synth.Event
	Family int // 1 to the number of repeater families for a repeating event, else 0
}

var repeaters int

// SetVolcanicRepeaters makes half of the events repeat from n fixed sources (0: none, the default).
func SetVolcanicRepeaters(n int) { repeaters = max(n, 0) }

// VolcanicSlot returns the event in slot s, if any.
func VolcanicSlot(s int64) (VolcanicEvent, bool) {
	h := synth.Mix(uint64(s) ^ 0x5eed_c0de_15)
	if h%100 >= 50 {
		return VolcanicEvent{}, false
	}
	e := VolcanicEvent{Event: synth.Event{Seed: h, Onset: float64(s*VolcanicSlotSeconds) + float64((h>>8)%3000)/100}}
	size := math.Pow(10, float64((h>>24)%100)/100*1.3) // 1 to 20, mostly small, as in nature
	switch k := (h >> 16) % 100; {
	case k < 30:
		e.Kind, e.Duration, e.Size = synth.VT, 18, 3000*size
	case k < 50:
		e.Kind, e.Duration, e.Size = synth.MP, 25, 2500*size
	case k < 65:
		e.Kind, e.Duration, e.Size = synth.LF, 30, 2500*size
	case k < 90:
		e.Kind, e.Duration, e.Size = synth.Rockfall, 40+float64((h>>40)%40), 1500*size
	default:
		e.Kind, e.Duration, e.Size = synth.Tremor, 55, 800*size
	}
	if repeaters > 0 && (h>>48)%100 < 50 {
		e.Family = int((h>>32)%uint64(repeaters)) + 1
		e.Seed = synth.Mix(uint64(e.Family)*0x9e3779b97f4a7c15 ^ 0xfa_1111)
		switch e.Family % 3 {
		case 1:
			e.Kind, e.Duration, e.Size = synth.VT, 18, 3000*size
		case 2:
			e.Kind, e.Duration, e.Size = synth.LF, 30, 2500*size
		default:
			e.Kind, e.Duration, e.Size = synth.MP, 25, 2500*size
		}
	}
	e.East, e.North, e.Up = synth.SourceOf(e.Kind, e.Seed)
	return e, true
}

var geometry *synth.Geometry

// SetVolcanicGeometry makes the volcanic signal's arrivals physical; nil returns to the code-derived delays.
func SetVolcanicGeometry(g *synth.Geometry) { geometry = g }

// VolcanicSample returns the sample of station's component at Unix time t (seconds).
func VolcanicSample(station string, comp byte, t float64) int32 {
	v := synth.Background(station, comp, t)
	slot := int64(math.Floor(t / VolcanicSlotSeconds))
	for s := slot - 1; s <= slot; s++ { // an event lasts at most 30 + 80 + 30 s, under two slots
		if e, ok := VolcanicSlot(s); ok {
			v += geometry.Value(e.Event, station, comp, t)
		}
	}
	return synth.Counts(v)
}

// VolcanicBlock returns n samples of a stream starting at sample first after t0. The stream ID's first four
// characters name the station and the fifth the component, as in the simulator's stream IDs (ST01Z2).
func VolcanicBlock(streamID string, t0 time.Time, first int64, n int, rate float64) []int32 {
	station, comp := streamID, byte('Z')
	if len(streamID) >= 5 {
		station, comp = streamID[:4], streamID[4]
	}
	base := float64(t0.UnixNano()) / 1e9
	out := make([]int32, n)
	for k := range out {
		out[k] = VolcanicSample(station, comp, base+float64(first+int64(k))/rate)
	}
	return out
}
