package exercises

import (
	"context"
	"fmt"
	"maps"
	"net/url"
	"slices"
	"time"

	"github.com/openkaldera/kaldera/platform/internal/docstore"
)

// signSources are the alarms that say the platform saw a sign.
var signSources = map[string][]string{
	"quakes":    {"events", "criteria", "similarity"},
	"tremor":    {"events", "criteria"},
	"explosion": {"events", "criteria", "infrasound", "thermal"},
	"gas":       {"gas", "criteria"},
}

// signTail is how long after a sign ended an alarm may still be about it.
const signTail = 15 * time.Minute

type alarm struct {
	ID       string     `json:"id"`
	Source   string     `json:"source"`
	Title    string     `json:"title"`
	RaisedAt time.Time  `json:"raised_at"`
	AckedAt  *time.Time `json:"acknowledged_at"`
	AckedBy  string     `json:"acknowledged_by"`
	Drill    any        `json:"drill"`
	Subject  struct {
		Kind string `json:"kind"`
		ID   string `json:"id"`
	} `json:"subject"`
	Timeline []struct {
		At   time.Time `json:"at"`
		Kind string    `json:"kind"`
		By   string    `json:"by"`
	} `json:"timeline"`
}

// times is the alarm once for each time it was raised: one that cleared and soon came back is the same alarm, opened
// again with nobody on it.
func (a alarm) times() []alarm {
	var out []alarm
	for _, e := range a.Timeline {
		switch {
		case e.Kind == "raised" || e.Kind == "reraised":
			b := a
			b.RaisedAt, b.AckedAt, b.AckedBy = e.At, nil, ""
			out = append(out, b)
		case (e.Kind == "acknowledged" || e.Kind == "resolved") && len(out) > 0 && out[len(out)-1].AckedAt == nil:
			out[len(out)-1].AckedAt, out[len(out)-1].AckedBy = &e.At, e.By
		}
	}
	if len(out) == 0 {
		return []alarm{a}
	}
	return out
}

// standingAlarms are the titles of the alarms about a volcano that would swallow a new sign's alarm: open ones, and
// closed ones whose condition has not cleared. The answer is kept for 15 s, as every open page asks.
func (s *Service) standingAlarms(ctx context.Context) []string {
	now := s.now()
	s.mu.Lock()
	kept, at := s.standing, s.standingAt
	s.mu.Unlock()
	if kept != nil && now.Sub(at) < 15*time.Second {
		return kept
	}
	out := []string{}
	if s.Platform.has("alarms") {
		var list struct {
			Alarms []struct {
				alarm
				Active   bool       `json:"active"`
				ClosedAt *time.Time `json:"closed_at"`
			} `json:"alarms"`
		}
		err := s.Platform.get(ctx, "alarms", "/v1/alarms?state=all&limit=1000", &list)
		s.heard("alarms", err)
		for _, a := range list.Alarms {
			sign := slices.ContainsFunc(slices.Collect(maps.Values(signSources)), func(of []string) bool { return slices.Contains(of, a.Source) })
			if sign && a.Drill == nil && (a.Active || a.ClosedAt == nil) && !slices.Contains(out, a.Title) {
				out = append(out, a.Title)
			}
		}
	}
	s.mu.Lock()
	s.standing, s.standingAt = out, now
	s.mu.Unlock()
	return out
}

// act is something a person did, from the record of the service it was done in.
type act struct {
	action string
	at     time.Time
	by     string
	what   string
	rank   int       // of the level or colour it set
	about  time.Time // for an acknowledgement, when its alarm was raised
}

type evidence struct {
	alarms   []alarm
	acts     []act
	problems []string
}

// judgeOnce judges the exercise that runs, and the last ended ones until everything they need was read.
func (s *Service) judgeOnce(ctx context.Context) error {
	var open []*Run
	if err := s.Store.Read(ctx, func(t tx) error {
		t.List(kRuns, docstore.Query{}.Top(5), &open)
		open = slices.DeleteFunc(open, func(r *Run) bool { return r.Judged })
		return nil
	}); err != nil {
		return err
	}
	for _, r := range open {
		ev := s.gather(ctx, r)
		if err := s.Store.Write(ctx, func(t tx) error {
			cur, ok := docstore.Get[Run](t, kRuns, r.ID)
			if !ok {
				return nil
			}
			ended := r.Status == statusEnded
			cur.judge(ev, s.now())
			cur.Judged = ended && len(ev.problems) == 0
			t.Put(kRuns, cur.ID, cur)
			return nil
		}); err != nil {
			return err
		}
	}
	return nil
}

func (s *Service) gather(ctx context.Context, r *Run) evidence {
	var ev evidence
	needs := func(actions ...string) bool {
		return slices.ContainsFunc(r.Scenario.Expectations, func(e Expectation) bool { return slices.Contains(actions, e.Action) })
	}
	ask := func(source, path string, out any) bool {
		err := s.Platform.get(ctx, source, path, out)
		s.heard(source, err)
		if err != nil {
			ev.problems = append(ev.problems, fmt.Sprintf("%s: %s", source, err))
		}
		return err == nil
	}
	v := url.QueryEscape(r.Volcano.ID)
	var alarms struct {
		Alarms []alarm `json:"alarms"`
	}
	if ask("alarms", "/v1/alarms?state=all&limit=1000", &alarms) {
		var raised []alarm
		for _, a := range alarms.Alarms {
			raised = append(raised, a.times()...)
		}
		for _, a := range raised {
			if a.Drill != nil || a.RaisedAt.Before(r.StartedAt) || (a.Subject.Kind == "volcano" && a.Subject.ID != r.Volcano.ID) {
				continue
			}
			ev.alarms = append(ev.alarms, a)
			if a.AckedAt != nil {
				ev.acts = append(ev.acts, act{action: "acknowledge", at: *a.AckedAt, by: a.AckedBy, what: a.Title, about: a.RaisedAt})
			}
		}
	}
	if needs("level", "assessment") {
		var list struct {
			Assessments []struct {
				Level       *string    `json:"level"`
				Author      string     `json:"author"`
				Reviewer    string     `json:"reviewer"`
				PublishedAt *time.Time `json:"published_at"`
			} `json:"assessments"`
		}
		if ask("events", "/v1/assessments?limit=50&volcano="+v, &list) {
			for _, a := range list.Assessments {
				if a.PublishedAt == nil {
					continue
				}
				by := a.Reviewer
				if by == "" {
					by = a.Author
				}
				level := deref(a.Level)
				ev.acts = append(ev.acts, act{action: "assessment", at: *a.PublishedAt, by: by, what: level})
				if level != "" {
					ev.acts = append(ev.acts, act{action: "level", at: *a.PublishedAt, by: by, what: level, rank: slices.Index(levels, level)})
				}
			}
		}
	}
	if needs("eruption") {
		var list struct {
			Eruptions []struct {
				CreatedAt time.Time `json:"created_at"`
				BeganBy   string    `json:"began_by"`
				Note      string    `json:"note"`
			} `json:"eruptions"`
		}
		if ask("events", "/v1/eruptions?limit=50&volcano="+v, &list) {
			for _, e := range list.Eruptions {
				ev.acts = append(ev.acts, act{action: "eruption", at: e.CreatedAt, by: e.BeganBy, what: e.Note})
			}
		}
	}
	if needs("aviation") {
		var list struct {
			Notices []struct {
				SentAt *time.Time `json:"sent_at"`
				SentBy string     `json:"sent_by"`
				Code   string     `json:"current_code"`
				Number *string    `json:"number"`
			} `json:"notices"`
		}
		if ask("aviation", "/v1/notices?status=sent&volcano="+v, &list) {
			for _, n := range list.Notices {
				if n.SentAt != nil {
					ev.acts = append(ev.acts, act{action: "aviation", at: *n.SentAt, by: n.SentBy, what: n.Code + " " + deref(n.Number), rank: slices.Index(colours, n.Code)})
				}
			}
		}
	}
	if needs("broadcast") {
		var list struct {
			Broadcasts []struct {
				Title  string     `json:"title"`
				SentAt *time.Time `json:"sent_at"`
				SentBy string     `json:"sent_by"`
				Page   any        `json:"page"`
			} `json:"broadcasts"`
		}
		if ask("broadcast", "/v1/broadcasts", &list) {
			for _, b := range list.Broadcasts {
				if b.SentAt != nil && b.Page == nil {
					ev.acts = append(ev.acts, act{action: "broadcast", at: *b.SentAt, by: b.SentBy, what: b.Title})
				}
			}
		}
	}
	slices.SortStableFunc(ev.acts, func(a, b act) int { return a.at.Compare(b.at) })
	slices.SortStableFunc(ev.alarms, func(a, b alarm) int { return a.RaisedAt.Compare(b.RaisedAt) })
	return ev
}

// judge fills in what the evidence says, and leaves what the controller marked.
func (r *Run) judge(ev evidence, now time.Time) {
	r.Problems = append([]string{}, ev.problems...)
	until := now
	if r.EndedAt != nil {
		until = *r.EndedAt
	}
	for i := range r.Steps {
		st, x := &r.Steps[i], r.Scenario.Steps[i]
		sources := signSources[x.Kind]
		if st.At == nil || st.Status == stepSkipped || len(sources) == 0 {
			continue
		}
		last := st.At.Add(x.lasts() + signTail)
		for _, a := range ev.alarms {
			if a.RaisedAt.Before(*st.At) || a.RaisedAt.After(last) || a.RaisedAt.After(until) || !slices.Contains(sources, a.Source) {
				continue
			}
			if st.DetectedAt == nil {
				at := a.RaisedAt
				st.DetectedAt, st.AlarmID, st.AlarmTitle = &at, a.ID, a.Title
			}
			if st.MarkedBy == "" && a.AckedAt != nil && !a.AckedAt.After(until) && (st.NoticedAt == nil || a.AckedAt.Before(*st.NoticedAt)) {
				at := *a.AckedAt
				st.NoticedAt, st.NoticedBy = &at, a.AckedBy
			}
		}
	}
	for i := range r.Expectations {
		e, x := &r.Expectations[i], r.Scenario.Expectations[i]
		r.judgeExpectation(e, x, ev, until)
	}
}

func (r *Run) judgeExpectation(e *ExpectationState, x Expectation, ev evidence, until time.Time) {
	ended := r.Status == statusEnded
	e.From, e.Due = nil, nil
	if x.AfterStep == "" {
		e.From = &r.StartedAt
	} else if st := r.step(x.AfterStep); st.At != nil && st.Status != stepSkipped {
		at := *st.At
		e.From = &at
	}
	if e.From != nil {
		due := e.From.Add(minutes(x.WithinMin))
		e.Due = &due
	}
	if e.MarkedBy != "" {
		return
	}
	e.Status, e.At, e.By, e.What = expWaiting, nil, "", ""
	if e.From == nil {
		if ended {
			e.Status = expNotNeeded
		}
		return
	}
	for _, a := range ev.acts {
		if a.action != x.Action || a.at.Before(*e.From) || a.at.After(until) || (a.action == "acknowledge" && a.about.Before(*e.From)) {
			continue
		}
		if (x.Action == "level" && a.rank < slices.Index(levels, x.Level)) || (x.Action == "aviation" && a.rank < slices.Index(colours, x.Colour)) {
			continue
		}
		at := a.at
		e.At, e.By, e.What = &at, a.by, a.what
		break
	}
	switch {
	case x.Avoid && e.At != nil && !e.At.After(*e.Due):
		e.Status = expMissed
	case x.Avoid:
		e.At, e.By, e.What = nil, "", ""
		if ended || until.After(*e.Due) {
			e.Status = expDone
		}
	case e.At != nil && e.At.After(*e.Due):
		e.Status = expLate
	case e.At != nil:
		e.Status = expDone
	case until.After(*e.Due):
		e.Status = expMissed
	case ended:
		e.Status = expNotNeeded
	}
}
