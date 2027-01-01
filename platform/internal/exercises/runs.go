package exercises

import (
	"net/http"
	"regexp"
	"slices"
	"time"

	"github.com/openkaldera/kaldera/contracts/go/resname"
	"github.com/openkaldera/kaldera/platform/internal/api"
	"github.com/openkaldera/kaldera/platform/internal/apierr"
	"github.com/openkaldera/kaldera/platform/internal/docstore"
	"github.com/openkaldera/kaldera/shared/synth"
)

const (
	statusRunning = "running"
	statusEnded   = "ended"

	stepWaiting = "waiting"
	stepRunning = "running"
	stepDone    = "done"
	stepFailed  = "failed"
	stepSkipped = "skipped"

	expWaiting   = "waiting"
	expDone      = "done"
	expLate      = "late"
	expMissed    = "missed"
	expNotNeeded = "not_needed"

	maxNotes = 500
)

var volcanoID = regexp.MustCompile(`^[a-z0-9][a-z0-9-]{0,63}$`)

// StepState is what became of a step in a run.
type StepState struct {
	ID     string     `json:"id"`
	Status string     `json:"status"`
	At     *time.Time `json:"at"` // when it began
	Error  string     `json:"error"`
	// Detected is the first alarm the platform raised for the sign, Noticed when a person took it up.
	DetectedAt *time.Time `json:"detected_at"`
	AlarmID    string     `json:"alarm_id"`
	AlarmTitle string     `json:"alarm_title"`
	NoticedAt  *time.Time `json:"noticed_at"`
	NoticedBy  string     `json:"noticed_by"`
	// MarkedBy is set when the controller said when it was noticed.
	MarkedBy string `json:"marked_by"`

	Sent int `json:"sent"` // readings of a gas step sent so far
}

// ExpectationState is how the team did on an expectation.
type ExpectationState struct {
	ID       string     `json:"id"`
	Status   string     `json:"status"`
	From     *time.Time `json:"from"` // when the time began to count
	Due      *time.Time `json:"due"`
	At       *time.Time `json:"at"`
	By       string     `json:"by"`
	What     string     `json:"what"` // what was done, in the words of its record
	Note     string     `json:"note"`
	MarkedBy string     `json:"marked_by"`
}

type Message struct {
	ID     string    `json:"id"`
	At     time.Time `json:"at"`
	From   string    `json:"from"`
	Text   string    `json:"text"`
	StepID string    `json:"step_id"`
	SentBy string    `json:"sent_by"` // the controller, when it is not from the scenario
}

type Note struct {
	ID   string    `json:"id"`
	At   time.Time `json:"at"`
	By   string    `json:"by"`
	Text string    `json:"text"`
}

// Debrief is what the team learned, written after the run.
type Debrief struct {
	WentWell string     `json:"went_well"`
	Improve  string     `json:"improve"`
	By       string     `json:"by"`
	At       *time.Time `json:"at"`
}

type Run struct {
	ID           string             `json:"id"`
	Title        string             `json:"title"`
	Status       string             `json:"status"`
	Volcano      Volcano            `json:"volcano"`
	Scenario     *Scenario          `json:"scenario"`
	StartedAt    time.Time          `json:"started_at"`
	StartedBy    string             `json:"started_by"`
	EndsAt       time.Time          `json:"ends_at"`
	EndedAt      *time.Time         `json:"ended_at"`
	EndedBy      string             `json:"ended_by"` // empty when its time was up
	Steps        []StepState        `json:"steps"`
	Expectations []ExpectationState `json:"expectations"`
	Messages     []Message          `json:"messages"`
	Notes        []Note             `json:"notes"`
	Debrief      Debrief            `json:"debrief"`
	Problems     []string           `json:"problems"` // what could not be read to judge the run

	Events []synth.Event `json:"events"`
	// Judged is set once an ended run was judged with everything read.
	Judged bool `json:"judged"`
}

var kRuns = docstore.Kind{Table: "exercises_runs", Cols: []string{"status", "sort_at"}, Order: "sort_at", Index: func(v any) map[string]string {
	r := v.(*Run)
	return map[string]string{"status": r.Status, "sort_at": docstore.Stamp(r.StartedAt)}
}}

// runOut is a run as the API shows it. While it runs, only the controllers see what is still to come.
type runOut struct {
	Name string `json:"name"`
	*Run
	Scenario *Scenario `json:"scenario"`
	Events   *struct{} `json:"events,omitempty"`
	Judged   *struct{} `json:"judged,omitempty"`
}

func (r *Run) out(all bool) runOut {
	c := *r
	o := runOut{Name: resname.MustBuild("exercise_run", r.ID), Run: &c, Scenario: r.Scenario}
	if r.Status == statusRunning && !all {
		o.Scenario, c.Steps, c.Expectations, c.Problems = nil, []StepState{}, []ExpectationState{}, []string{}
	}
	return o
}

func (r *Run) step(id string) *StepState {
	for i := range r.Steps {
		if r.Steps[i].ID == id {
			return &r.Steps[i]
		}
	}
	api.NotFound("step", id)
	return nil
}

func running(t tx) *Run {
	var rs []*Run
	t.List(kRuns, docstore.Match("status", statusRunning).Top(1), &rs)
	if len(rs) == 0 {
		return nil
	}
	return rs[0]
}

func mustRun(t tx, id string) *Run {
	r, ok := docstore.Get[Run](t, kRuns, id)
	if !ok {
		api.NotFound("run", id)
	}
	return r
}

func mustRunning(t tx, id string) *Run {
	r := mustRun(t, id)
	if r.Status != statusRunning {
		api.Refuse(apierr.Conflict, "the exercise has ended")
	}
	return r
}

func minutes(m float64) time.Duration { return time.Duration(m * float64(time.Minute)) }

func (r *Run) end(now time.Time, by string) {
	r.Status, r.EndedAt, r.EndedBy = statusEnded, &now, by
	for i := range r.Steps {
		switch r.Steps[i].Status {
		case stepWaiting:
			r.Steps[i].Status = stepSkipped
		case stepRunning:
			r.Steps[i].Status = stepDone
		}
	}
}

func runName(id string) string { return resname.MustBuild("exercise_run", id) }

func (s *Service) runRoutes(mux *http.ServeMux) {
	s.handle(mux, "GET /v1/runs", pRead, func(c *call) {
		all := c.Can(pControl)
		out := []runOut{}
		c.read(func(t tx) {
			var rs []*Run
			t.List(kRuns, docstore.Query{}.Top(200), &rs)
			for _, r := range rs {
				out = append(out, r.out(all))
			}
		})
		c.Reply(200, map[string]any{"runs": out})
	})
	s.handle(mux, "GET /v1/runs/{id}", pRead, func(c *call) {
		all := c.Can(pControl)
		c.read(func(t tx) { c.Reply(200, mustRun(t, c.Path("id")).out(all)) })
	})
	s.handle(mux, "POST /v1/runs", pControl, s.startRun)
	s.handle(mux, "POST /v1/runs/{id}/stop", pControl, func(c *call) {
		c.changeRun("stop exercise", mustRunning, func(r *Run) { r.end(c.Now, c.Actor) })
	})
	s.handle(mux, "POST /v1/runs/{id}/messages", pControl, func(c *call) {
		b := c.Object(false)
		m := Message{ID: api.NewID("msg"), At: c.Now, From: *b.Text("from", 120, true), Text: *b.Text("text", 2000, true), SentBy: c.Actor}
		c.changeRun("send message", mustRunning, func(r *Run) {
			if len(r.Messages) >= maxNotes {
				api.Refuse(apierr.Conflict, "the exercise already has %d messages", maxNotes)
			}
			r.Messages = append(r.Messages, m)
		})
	})
	s.handle(mux, "POST /v1/runs/{id}/notes", pNote, func(c *call) {
		n := Note{ID: api.NewID("note"), At: c.Now, By: c.Actor, Text: *c.Object(false).Text("text", 2000, true)}
		c.changeRun("write note", mustRun, func(r *Run) {
			if len(r.Notes) >= maxNotes {
				api.Refuse(apierr.Conflict, "the exercise already has %d notes", maxNotes)
			}
			r.Notes = append(r.Notes, n)
		})
	})
	s.handle(mux, "POST /v1/runs/{id}/steps/{step}", pControl, func(c *call) {
		b := c.Object(false)
		do := *b.OneOf("action", []string{"start", "skip", "noticed", "clear"}, true)
		by := deref(b.Text("by", 200, false))
		at := deref(c.PastTime(b, "at", false))
		c.changeRun("change step", mustRun, func(r *Run) {
			st := r.step(c.Path("step"))
			switch do {
			case "start", "skip":
				if r.Status != statusRunning || st.Status != stepWaiting {
					api.Refuse(apierr.Conflict, "the step is no longer waiting")
				}
				if do == "skip" {
					st.Status = stepSkipped
				} else {
					at := c.Now
					st.At = &at
				}
			case "noticed":
				if at.IsZero() {
					at = c.Now
				}
				if st.At == nil || st.Status == stepSkipped || at.Before(*st.At) {
					api.Refuse(apierr.Conflict, "the step had not begun at that time")
				}
				st.NoticedAt, st.NoticedBy, st.MarkedBy = &at, by, c.Actor
			case "clear":
				st.NoticedAt, st.NoticedBy, st.MarkedBy = nil, "", ""
			}
		})
	})
	s.handle(mux, "POST /v1/runs/{id}/expectations/{expectation}", pControl, func(c *call) {
		b := c.Object(false)
		status := *b.OneOf("status", []string{"", expDone, expMissed, expNotNeeded}, true)
		note, by := deref(b.Text("note", 1000, false)), deref(b.Text("by", 200, false))
		at := c.PastTime(b, "at", false)
		c.changeRun("judge expectation", mustRun, func(r *Run) {
			i := slices.IndexFunc(r.Expectations, func(e ExpectationState) bool { return e.ID == c.Path("expectation") })
			if i < 0 {
				api.NotFound("expectation", c.Path("expectation"))
			}
			e := &r.Expectations[i]
			e.Note = note
			if status == "" {
				e.Status, e.At, e.By, e.What, e.MarkedBy = expWaiting, nil, "", "", ""
				return
			}
			e.Status, e.At, e.By, e.What, e.MarkedBy = status, nil, by, "", c.Actor
			if status == expDone {
				if at == nil {
					at = &c.Now
				}
				e.At = at
				if e.Due != nil && at.After(*e.Due) {
					e.Status = expLate
				}
			}
		})
	})
	s.handle(mux, "PUT /v1/runs/{id}/debrief", pControl, func(c *call) {
		b := c.Object(false)
		d := Debrief{WentWell: deref(b.Text("went_well", 8000, false)), Improve: deref(b.Text("improve", 8000, false)), By: c.Actor, At: &c.Now}
		c.changeRun("write debrief", mustRun, func(r *Run) { r.Debrief = d })
	})
	s.handle(mux, "DELETE /v1/runs/{id}", pControl, func(c *call) {
		id := c.Path("id")
		c.write(func(t tx) {
			if mustRun(t, id).Status == statusRunning {
				api.Refuse(apierr.Conflict, "stop the exercise first")
			}
			t.Del(kRuns, id)
		})
		c.Audit("delete exercise", runName(id))
		c.Reply(204, nil)
	})
}

// changeRun changes a run and answers with it. An ended run is then judged again.
func (c *call) changeRun(action string, find func(tx, string) *Run, fn func(r *Run)) {
	var r *Run
	c.write(func(t tx) {
		r = find(t, c.Path("id"))
		fn(r)
		r.Judged = false
		t.Put(kRuns, r.ID, r)
	})
	c.Audit(action, runName(r.ID))
	c.Reply(200, r.out(c.Can(pControl)))
}

func (s *Service) startRun(c *call) {
	b := c.Object(false)
	title, scenario, volcano := *b.Text("title", 160, true), *b.Text("scenario_id", 80, true), *b.Text("volcano", 64, true)
	if !volcanoID.MatchString(volcano) {
		api.BadField("volcano", "volcano must be a volcano's id")
	}
	v, err := s.Platform.volcano(c.Ctx(), volcano)
	s.heard("registry", err)
	if err != nil {
		api.Refuse(apierr.Unavailable, "the volcano could not be read: %s", err)
	}
	if v == nil {
		api.BadField("volcano", "no volcano %s with a position", volcano)
	}
	r := &Run{ID: api.NewID("ex"), Title: title, Status: statusRunning, Volcano: *v, StartedAt: c.Now, StartedBy: c.Actor,
		Messages: []Message{}, Notes: []Note{}, Problems: []string{}, Events: []synth.Event{}, Steps: []StepState{}, Expectations: []ExpectationState{}}
	c.write(func(t tx) {
		if running(t) != nil {
			api.Refuse(apierr.Conflict, "an exercise is already running; stop it first")
		}
		x := findScenario(t, scenario)
		r.Scenario, r.EndsAt = x, c.Now.Add(minutes(x.DurationMin))
		for _, st := range x.Steps {
			r.Steps = append(r.Steps, StepState{ID: st.ID, Status: stepWaiting})
		}
		for _, e := range x.Expectations {
			r.Expectations = append(r.Expectations, ExpectationState{ID: e.ID, Status: expWaiting})
		}
		t.Add(kRuns, r.ID, r)
	})
	c.Audit("start exercise", runName(r.ID), "scenario", r.Scenario.ID, "volcano", volcano)
	c.Reply(201, r.out(true))
}
