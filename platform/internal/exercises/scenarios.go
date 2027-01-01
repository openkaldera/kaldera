package exercises

import (
	"cmp"
	"embed"
	"encoding/json"
	"fmt"
	"io/fs"
	"net/http"
	"regexp"
	"slices"
	"strings"
	"time"

	"github.com/openkaldera/kaldera/contracts/go/resname"
	"github.com/openkaldera/kaldera/platform/internal/api"
	"github.com/openkaldera/kaldera/platform/internal/apierr"
	"github.com/openkaldera/kaldera/platform/internal/docstore"
)

const (
	maxScenarios = 200
	maxSteps     = 60
	maxExpected  = 30
	maxMinutes   = 24 * 60
)

var itemID = regexp.MustCompile(`^[a-z0-9][a-z0-9-]*$`)

var (
	stepKinds  = []string{"quakes", "tremor", "explosion", "gas", "observation", "message"}
	quakeKinds = []string{"vt", "mp", "lf", "rockfall"}
	actions    = []string{"acknowledge", "level", "assessment", "eruption", "aviation", "broadcast", "manual"}
	levels     = []string{"normal", "waspada", "siaga", "awas"}
	colours    = []string{"green", "yellow", "orange", "red"}
	languages  = []string{"en", "id"}
	winds      = []string{"", "N", "NE", "E", "SE", "S", "SW", "W", "NW", "vertical"}
	plumes     = []string{"", "white", "grey", "dark_grey", "black"}
)

// Step is something that happens in a scenario: a sign the platform has to show, or news that reaches the team.
type Step struct {
	ID    string  `json:"id"`
	AtMin float64 `json:"at_min"` // minutes after the start
	Kind  string  `json:"kind"`
	Title string  `json:"title"`
	// DurationMin is how long quakes, tremor and gas go on.
	DurationMin float64 `json:"duration_min"`
	// Quake, PerHour and DepthKm describe quakes; Size (1 to 20) also tremor and explosion.
	Quake   string  `json:"quake"`
	PerHour float64 `json:"per_hour"`
	DepthKm float64 `json:"depth_km"`
	Size    float64 `json:"size"`
	SO2TD   float64 `json:"so2_t_d"`
	// HeightM (above the summit), Drift and Colour describe the cloud an observer reports.
	HeightM float64 `json:"height_m"`
	Drift   string  `json:"drift"`
	Colour  string  `json:"colour"`
	// From and Text are what a message or an observer says.
	From string `json:"from"`
	Text string `json:"text"`
}

func (s *Step) lasts() time.Duration {
	switch s.Kind {
	case "quakes", "tremor", "gas":
		return minutes(s.DurationMin)
	}
	return 0
}

// Expectation is something the team should do, or should not.
type Expectation struct {
	ID        string  `json:"id"`
	Title     string  `json:"title"`
	Action    string  `json:"action"`
	AfterStep string  `json:"after_step"` // empty: from the start
	WithinMin float64 `json:"within_min"`
	Level     string  `json:"level"`  // for level: at least this one
	Colour    string  `json:"colour"` // for aviation: at least this one; empty for any
	Avoid     bool    `json:"avoid"`
}

type Scenario struct {
	ID           string        `json:"id"`
	Title        string        `json:"title"`
	Description  string        `json:"description"`
	Language     string        `json:"language"`
	BuiltIn      bool          `json:"built_in"`
	DurationMin  float64       `json:"duration_min"`
	ReplayFrom   *time.Time    `json:"replay_from"` // the recorded signals start here in the archive; nil: made-up signals
	Steps        []Step        `json:"steps"`
	Expectations []Expectation `json:"expectations"`
	Version      int           `json:"version"`
	UpdatedAt    time.Time     `json:"updated_at"`
	UpdatedBy    string        `json:"updated_by"`
}

type scenarioOut struct {
	Name string `json:"name"`
	*Scenario
}

func (x *Scenario) out() scenarioOut {
	return scenarioOut{Name: resname.MustBuild("exercise_scenario", x.ID), Scenario: x}
}

func (x *Scenario) step(id string) *Step {
	for i := range x.Steps {
		if x.Steps[i].ID == id {
			return &x.Steps[i]
		}
	}
	return nil
}

var kScenarios = docstore.Kind{Table: "exercises_scenarios"}

//go:embed scenarios/*.json
var builtInFiles embed.FS

// builtIn are the scenarios that come with the platform, one document for each language.
var builtIn = func() []*Scenario {
	names, _ := fs.Glob(builtInFiles, "scenarios/*.json")
	var out []*Scenario
	for _, n := range names {
		b, _ := builtInFiles.ReadFile(n)
		x := &Scenario{BuiltIn: true, Version: 1}
		if err := json.Unmarshal(b, x); err != nil {
			panic(fmt.Sprintf("%s: %v", n, err))
		}
		x.ID = strings.ReplaceAll(strings.TrimSuffix(strings.TrimPrefix(n, "scenarios/"), ".json"), ".", "-")
		out = append(out, x)
	}
	return out
}()

func findScenario(t tx, id string) *Scenario {
	for _, x := range builtIn {
		if x.ID == id {
			c := *x
			return &c
		}
	}
	x, ok := docstore.Get[Scenario](t, kScenarios, id)
	if !ok {
		api.NotFound("scenario", id)
	}
	return x
}

func (s *Service) scenarioRoutes(mux *http.ServeMux) {
	s.handle(mux, "GET /v1/scenarios", pScenarioRead, func(c *call) {
		out := []scenarioOut{}
		for _, x := range builtIn {
			out = append(out, x.out())
		}
		c.read(func(t tx) {
			var own []*Scenario
			t.List(kScenarios, docstore.Query{}, &own)
			slices.SortFunc(own, func(a, b *Scenario) int { return cmp.Compare(strings.ToLower(a.Title), strings.ToLower(b.Title)) })
			for _, x := range own {
				out = append(out, x.out())
			}
		})
		c.Reply(200, map[string]any{"scenarios": out})
	})
	s.handle(mux, "GET /v1/scenarios/{id}", pScenarioRead, func(c *call) {
		c.read(func(t tx) { c.Reply(200, findScenario(t, c.Path("id")).out()) })
	})
	s.handle(mux, "POST /v1/scenarios", pScenarioUpdate, func(c *call) {
		x := parseScenario(c)
		x.ID, x.Version, x.UpdatedAt, x.UpdatedBy = api.NewID("sc"), 1, c.Now, c.Actor
		c.write(func(t tx) {
			var own []*Scenario
			t.List(kScenarios, docstore.Query{}, &own)
			if len(own) >= maxScenarios {
				api.Refuse(apierr.Conflict, "there are already %d scenarios; delete one first", maxScenarios)
			}
			t.Add(kScenarios, x.ID, x)
		})
		c.Audit("create scenario", resname.MustBuild("exercise_scenario", x.ID), "title", x.Title)
		c.Reply(201, x.out())
	})
	s.handle(mux, "PUT /v1/scenarios/{id}", pScenarioUpdate, func(c *call) {
		x := parseScenario(c)
		c.write(func(t tx) {
			old := ownScenario(t, c.Path("id"))
			if x.Version != old.Version {
				api.Refuse(apierr.Conflict, "someone else changed the scenario; read it again")
			}
			x.ID, x.Version, x.UpdatedAt, x.UpdatedBy = old.ID, old.Version+1, c.Now, c.Actor
			t.Put(kScenarios, x.ID, x)
		})
		c.Audit("update scenario", resname.MustBuild("exercise_scenario", x.ID), "title", x.Title)
		c.Reply(200, x.out())
	})
	s.handle(mux, "DELETE /v1/scenarios/{id}", pScenarioUpdate, func(c *call) {
		var x *Scenario
		c.write(func(t tx) {
			x = ownScenario(t, c.Path("id"))
			t.Del(kScenarios, x.ID)
		})
		c.Audit("delete scenario", resname.MustBuild("exercise_scenario", x.ID), "title", x.Title)
		c.Reply(204, nil)
	})
}

func ownScenario(t tx, id string) *Scenario {
	x := findScenario(t, id)
	if x.BuiltIn {
		api.Refuse(apierr.Conflict, "this scenario comes with the platform; copy it to change it")
	}
	return x
}

func deref[T any](p *T) T {
	var zero T
	if p == nil {
		return zero
	}
	return *p
}

func list(b api.Object, key string, most int) []any {
	v, ok := b[key]
	if !ok || v == nil {
		return nil
	}
	out, ok := v.([]any)
	if !ok || len(out) > most {
		api.BadField(key, "%s must be a list of at most %d items", key, most)
	}
	return out
}

func parseScenario(c *call) *Scenario {
	b := c.Object(false)
	x := &Scenario{Title: *b.Text("title", 120, true), Description: deref(b.Text("description", 4000, false)), Language: *b.OneOf("language", languages, true),
		DurationMin: *b.Number("duration_min", 1, maxMinutes, true), Steps: []Step{}, Expectations: []Expectation{}, Version: int(deref(b.Number("version", 1, 1e9, false)))}
	x.ReplayFrom = c.PastTime(b, "replay_from", false)
	seen := map[string]bool{}
	id := func(o api.Object, field string) string {
		v := *o.Text("id", 40, true)
		if !itemID.MatchString(v) {
			api.BadField(field, "an id has lower-case letters, digits and dashes")
		}
		if seen[v] {
			api.BadField(field, "two items have the id %s", v)
		}
		seen[v] = true
		return v
	}
	for i, v := range list(b, "steps", maxSteps) {
		f := fmt.Sprintf("steps[%d]", i)
		o := api.AsObject(v, f)
		st := Step{ID: id(o, f), AtMin: *o.Number("at_min", 0, x.DurationMin, true), Kind: *o.OneOf("kind", stepKinds, true), Title: *o.Text("title", 160, true)}
		size := func() float64 { return *o.Number("size", 1, 20, true) }
		lasts := func() float64 { return *o.Number("duration_min", 1, maxMinutes, true) }
		switch st.Kind {
		case "quakes":
			st.DurationMin, st.Size, st.Quake = lasts(), size(), *o.OneOf("quake", quakeKinds, true)
			st.PerHour, st.DepthKm = *o.Number("per_hour", 1, 360, true), *o.Number("depth_km", 0, 15, true)
			if st.PerHour*st.DurationMin/60 > 2000 {
				api.BadField(f, "a step makes at most 2000 earthquakes")
			}
		case "tremor":
			st.DurationMin, st.Size = lasts(), size()
		case "explosion":
			st.Size = size()
		case "gas":
			st.DurationMin, st.SO2TD = lasts(), *o.Number("so2_t_d", 0, 100000, true)
		case "observation":
			st.From, st.Text = *o.Text("from", 120, true), *o.Text("text", 2000, true)
			st.HeightM = deref(o.Number("height_m", 0, 20000, false))
			st.Drift, st.Colour = deref(o.OneOf("drift", winds, false)), deref(o.OneOf("colour", plumes, false))
		case "message":
			st.From, st.Text = *o.Text("from", 120, true), *o.Text("text", 2000, true)
		}
		x.Steps = append(x.Steps, st)
	}
	slices.SortStableFunc(x.Steps, func(a, b Step) int { return cmp.Compare(a.AtMin, b.AtMin) })
	for i, v := range list(b, "expectations", maxExpected) {
		f := fmt.Sprintf("expectations[%d]", i)
		o := api.AsObject(v, f)
		e := Expectation{ID: id(o, f), Title: *o.Text("title", 200, true), Action: *o.OneOf("action", actions, true), AfterStep: deref(o.Text("after_step", 40, false)),
			WithinMin: *o.Number("within_min", 1, maxMinutes, true), Avoid: o.Bool("avoid", false)}
		if e.AfterStep != "" && x.step(e.AfterStep) == nil {
			api.BadField(f, "after_step names no step of this scenario")
		}
		switch e.Action {
		case "level":
			e.Level = *o.OneOf("level", levels, true)
		case "aviation":
			e.Colour = deref(o.OneOf("colour", append([]string{""}, colours...), false))
		}
		x.Expectations = append(x.Expectations, e)
	}
	if len(x.Steps) == 0 && x.ReplayFrom == nil {
		api.BadField("steps", "a scenario needs a step, or recorded signals")
	}
	return x
}
