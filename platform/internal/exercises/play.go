package exercises

import (
	"cmp"
	"context"
	"errors"
	"fmt"
	"hash/fnv"
	"log/slog"
	"math"
	"net/url"
	"slices"
	"time"

	"github.com/openkaldera/kaldera/platform/internal/api"
	"github.com/openkaldera/kaldera/platform/internal/docstore"
	"github.com/openkaldera/kaldera/shared/synth"
)

const (
	gasEvery   = 5 * time.Minute
	judgeEvery = 10 * time.Second
)

// Play begins each step of the running exercise when it is due, ends it when its time is up, and judges it.
func (s *Service) Play(ctx context.Context) {
	tick := time.NewTicker(time.Second)
	defer tick.Stop()
	var judged time.Time
	for {
		if err := s.playOnce(ctx); err != nil && ctx.Err() == nil {
			slog.Warn("exercises: step not played", "err", err)
		}
		if now := s.now(); now.Sub(judged) >= judgeEvery {
			judged = now
			if err := s.judgeOnce(ctx); err != nil && ctx.Err() == nil {
				slog.Warn("exercises: run not judged", "err", err)
			}
		}
		select {
		case <-ctx.Done():
			return
		case <-tick.C:
		}
	}
}

// reading is something to send to another service once the run's record says it is on its way.
type reading struct {
	step Step
	n    int // which gas reading of the step
	of   int
}

func (s *Service) playOnce(ctx context.Context) error {
	now := s.now()
	var todo []reading
	var r *Run
	err := s.Store.Write(ctx, func(t tx) error {
		todo, r = nil, running(t)
		if r == nil {
			return nil
		}
		if !now.Before(r.EndsAt) {
			r.end(now, "")
			t.Put(kRuns, r.ID, r)
			return nil
		}
		changed := false
		for i := range r.Scenario.Steps {
			st, x := &r.Steps[i], r.Scenario.Steps[i]
			if st.Status == stepWaiting && (st.At != nil || !now.Before(r.StartedAt.Add(minutes(x.AtMin)))) {
				changed = true
				st.At, st.Status = &now, stepRunning
				r.Events = append(r.Events, events(r.ID, x, now.Add(lead))...)
				switch x.Kind {
				case "message":
					r.Messages = append(r.Messages, Message{ID: api.NewID("msg"), At: now, From: x.From, Text: x.Text, StepID: x.ID})
				case "observation":
					todo = append(todo, reading{step: x})
				}
			}
			if st.Status != stepRunning {
				continue
			}
			if x.Kind == "gas" {
				of := max(1, int(math.Ceil(x.DurationMin/gasEvery.Minutes())))
				if st.Sent < of && !now.Before(st.At.Add(time.Duration(st.Sent)*gasEvery)) {
					todo = append(todo, reading{step: x, n: st.Sent, of: of})
					st.Sent++
					changed = true
				}
			}
			if !now.Before(st.At.Add(x.lasts())) {
				st.Status, changed = stepDone, true
			}
		}
		if changed {
			t.Put(kRuns, r.ID, r)
		}
		return nil
	})
	if err != nil {
		return err
	}
	for _, x := range todo {
		sent, err := s.deliver(ctx, r, x, now)
		if err == nil {
			continue
		}
		slog.Warn("exercises: a step did not reach a service", "run", r.ID, "step", x.step.ID, "err", err)
		if err := s.Store.Write(ctx, func(t tx) error {
			cur, ok := docstore.Get[Run](t, kRuns, r.ID)
			if !ok {
				return nil
			}
			st := cur.step(x.step.ID)
			st.Error = err.Error()
			if !sent {
				st.Status = stepFailed
			}
			t.Put(kRuns, cur.ID, cur)
			return nil
		}); err != nil {
			return err
		}
	}
	return nil
}

var (
	quakeKind = map[string]int{"vt": synth.VT, "mp": synth.MP, "lf": synth.LF, "rockfall": synth.Rockfall}
	// counts is the amplitude of size 1, and how long an event goes on.
	counts = map[int]float64{synth.VT: 3000, synth.MP: 2500, synth.LF: 2500, synth.Rockfall: 1500, synth.Tremor: 800, synth.Explosion: 6000}
	length = map[int]float64{synth.VT: 18, synth.MP: 25, synth.LF: 30, synth.Rockfall: 60, synth.Explosion: 120}
)

// events are the seismic sources of a step that begins at from: the same ones every time for the same run.
func events(run string, x Step, from time.Time) []synth.Event {
	h := fnv.New64a()
	h.Write([]byte(run + "/" + x.ID))
	seed := h.Sum64()
	start := unix(from)
	switch x.Kind {
	case "tremor":
		e, n, u := synth.SourceOf(synth.Tremor, seed)
		return []synth.Event{{Kind: synth.Tremor, Onset: start, East: e, North: n, Up: u, Duration: x.DurationMin * 60, Size: counts[synth.Tremor] * x.Size, Seed: seed}}
	case "explosion":
		e, n, u := synth.SourceOf(synth.Explosion, seed)
		return []synth.Event{{Kind: synth.Explosion, Onset: start, East: e, North: n, Up: u, Duration: length[synth.Explosion], Size: counts[synth.Explosion] * x.Size, Seed: seed}}
	case "quakes":
		k := quakeKind[x.Quake]
		var out []synth.Event
		for i := range max(1, int(math.Round(x.PerHour*x.DurationMin/60))) {
			id := synth.Mix(seed + uint64(i))
			r := func(j uint64) float64 { return synth.Unit(synth.Mix(id ^ j)) }
			e, n, u := synth.SourceOf(k, id)
			if k != synth.Rockfall {
				u = -math.Max(0.05, x.DepthKm*(0.8+0.4*r(1)))
			}
			// The step's size is its largest event; most are smaller, down to a tenth.
			out = append(out, synth.Event{Kind: k, Onset: start + r(2)*x.DurationMin*60, East: e, North: n, Up: u, Duration: length[k],
				Size: counts[k] * math.Max(1, x.Size*math.Pow(10, -r(3))), Seed: id})
		}
		slices.SortFunc(out, func(a, b synth.Event) int { return cmp.Compare(a.Onset, b.Onset) })
		return out
	}
	return nil
}

// deliver sends a step to the service it belongs to. sent tells whether any of it arrived.
func (s *Service) deliver(ctx context.Context, r *Run, x reading, now time.Time) (sent bool, err error) {
	if x.step.Kind == "gas" {
		return s.sendGas(ctx, r, x, now)
	}
	var errs []error
	post, err := s.post(ctx, r.Volcano.ID)
	if err == nil {
		err = s.Platform.post(ctx, "obslog", "/v1/entries", logEntry(x.step, post, now))
	}
	s.heard("obslog", err)
	if err == nil {
		sent = true
	} else {
		errs = append(errs, err)
	}
	if x.step.HeightM > 0 {
		err := s.Platform.post(ctx, "aviation", "/v1/observations", sighting(x.step, r.Volcano.ID, now))
		s.heard("aviation", err)
		if err == nil {
			sent = true
		} else {
			errs = append(errs, err)
		}
	}
	return sent, errors.Join(errs...)
}

func (s *Service) post(ctx context.Context, volcano string) (string, error) {
	var out struct {
		Posts []struct {
			ID     string `json:"id"`
			Active bool   `json:"active"`
		} `json:"posts"`
	}
	if err := s.Platform.get(ctx, "obslog", "/v1/posts?volcano="+url.QueryEscape(volcano), &out); err != nil {
		return "", err
	}
	for _, p := range out.Posts {
		if p.Active {
			return p.ID, nil
		}
	}
	return "", errors.New("the volcano has no observation post")
}

func logEntry(x Step, post string, now time.Time) map[string]any {
	b := map[string]any{"post_id": post, "observed_at": now.Format(time.RFC3339), "weather": "partly_cloudy", "visibility": "moderate", "summit": "partly_covered",
		"notes": x.From + ": " + x.Text}
	if x.HeightM > 0 {
		p := map[string]any{"observed": true, "height_m": x.HeightM, "colour": cmp.Or(x.Colour, "grey"), "intensity": "thick"}
		if x.Drift != "" {
			p["drift"] = x.Drift
		}
		b["plume"] = p
	}
	return b
}

func sighting(x Step, volcano string, now time.Time) map[string]any {
	colour := map[string]string{"white": "white", "grey": "grey", "dark_grey": "dark", "black": "dark"}[x.Colour]
	return map[string]any{"volcano": volcano, "observed_at": now.Format(time.RFC3339), "height_m": x.HeightM, "height_ref": "abv_source",
		"direction": cmp.Or(x.Drift, "unknown"), "source": "visual", "colour": cmp.Or(colour, "unknown"), "notes": x.From + ": " + x.Text}
}

func (s *Service) sendGas(ctx context.Context, r *Run, x reading, now time.Time) (bool, error) {
	var list struct {
		Instruments []struct {
			ID      string `json:"id"`
			Volcano string `json:"volcano_id"`
			Kind    string `json:"kind"`
			Active  bool   `json:"active"`
		} `json:"instruments"`
	}
	err := s.Platform.get(ctx, "gas", "/v1/instruments", &list)
	s.heard("gas", err)
	if err != nil {
		return x.n > 0, err
	}
	sent := 0
	for i, in := range list.Instruments {
		if in.Volcano != r.Volcano.ID || in.Kind != "scanning_doas" || !in.Active {
			continue
		}
		// The flux reaches the step's value with the third reading, give or take a tenth.
		rise := math.Min(1, float64(x.n+1)/float64(min(3, x.of)))
		near := 0.9 + 0.2*synth.Unit(synth.Mix(uint64(x.n*100+i)))
		flux := x.step.SO2TD / 86.4 * rise * near
		if err := s.Platform.post(ctx, "gas", "/v1/scans", map[string]any{"instrument_id": in.ID, "started_at": now.Format(time.RFC3339), "duration_s": 240,
			"plume_height_m": math.Min(20000, math.Max(10, r.Volcano.ElevationM+300)), "plume_speed_ms": 6, "plume_direction_deg": 90, "speed_source": "manual", "quality": "good",
			"flux_kg_s": flux, "flux_err_kg_s": flux * 0.2, "completeness": 0.9}); err != nil {
			return x.n > 0 || sent > 0, err
		}
		sent++
	}
	if sent == 0 {
		return false, fmt.Errorf("the volcano has no scanning gas instrument")
	}
	return true, nil
}
