package webhooks

import (
	"encoding/json"
	"slices"
	"strings"
	"time"
)

const (
	pingType    = "id.kaldera.webhook.ping"
	alarmPrefix = "id.kaldera.alarm."
)

// Event is what a delivery carries: a CloudEvent 1.0 in JSON.
type Event struct {
	SpecVersion     string          `json:"specversion"`
	ID              string          `json:"id"`
	Source          string          `json:"source"`
	Type            string          `json:"type"`
	Subject         string          `json:"subject"`
	Time            time.Time       `json:"time"`
	DataContentType string          `json:"datacontenttype"`
	Region          string          `json:"kalderaregion,omitempty"`
	Sequence        int64           `json:"kalderasequence,omitempty"`
	Actor           string          `json:"kalderaactor,omitempty"`
	Data            json.RawMessage `json:"data"`
}

// EventType is one kind of event an endpoint can ask for.
type EventType struct {
	Type        string `json:"type"`
	Group       string `json:"group"`
	Description string `json:"description"`
	Sample      Event  `json:"sample"`
}

var eventTypes = func() []EventType {
	at := time.Date(2026, 1, 15, 4, 12, 30, 0, time.UTC)
	alarm := func(what, state string) string {
		acked, closed := "null", "null"
		if what == "acknowledged" || what == "resolved" {
			acked = `"2026-01-15T04:14:02Z"`
		}
		if state == "resolved" || state == "cleared" {
			closed = `"2026-01-15T05:40:11Z"`
		}
		return `{"id":"al-k3v9x2m7qdh4t8wz","name":"//alarms.openkaldera.org/alarms/al-k3v9x2m7qdh4t8wz","source":"gas","severity":"high",` +
			`"title":"SO2 flux above its threshold","detail":"1250 t/d, threshold 1000 t/d","subject":{"kind":"volcano","id":"volcano1","label":"Volcano 1"},` +
			`"state":"` + state + `","active":` + map[bool]string{true: "true", false: "false"}[closed == "null"] + `,"raised_at":"2026-01-15T04:12:30Z","acknowledged_at":` + acked + `,"closed_at":` + closed + `,"team":"Duty team"}`
	}
	event := `{"id":"4f0c3f8e-6a0e-4b57-9a3c-2f1b7f0d9a11","catalogue":"main","volcano":"volcano1","time":"2026-01-15T04:12:08Z","duration_s":21.4,` +
		`"type":"VTA","evaluation_mode":"manual","evaluation_status":"reviewed","magnitude":2.1,"magnitude_type":"ML","version":3}`
	assessment := func(status string) string {
		return `{"id":"9b1d0c52-3a77-4a0e-8c8b-51f0a8a7d0c4","volcano":"volcano1","kind":"daily","period_start":"2026-01-14T00:00:00Z",` +
			`"period_end":"2026-01-15T00:00:00Z","status":"` + status + `","version":4,"summary_en":"Shallow earthquakes increased.","level":"waspada","level_before":"normal"}`
	}
	out := []EventType{}
	add := func(group, typ, what, source, id, subject, data string) {
		out = append(out, EventType{Type: typ, Group: group, Description: what, Sample: Event{SpecVersion: "1.0", ID: id, Source: "kaldera/dev/" + source,
			Type: typ, Subject: subject, Time: at, DataContentType: "application/json", Region: "dev", Data: json.RawMessage(data)}})
	}
	for _, x := range [][3]string{{"raised", "raised", "An alarm was raised, or came back after it had closed."}, {"acknowledged", "acknowledged", "Someone took the alarm."},
		{"updated", "raised", "The severity of an open alarm changed."}, {"resolved", "resolved", "Someone closed the alarm."},
		{"cleared", "cleared", "The condition ended by itself and the alarm closed."}} {
		add("alarms", alarmPrefix+x[0], x[2], "alarms", "dev-al-k3v9x2m7qdh4t8wz-"+x[0]+"-1", "al-k3v9x2m7qdh4t8wz", alarm(x[0], x[1]))
	}
	for i, x := range [][2]string{{"create", "An event was added to the main catalogue, by a person or a program."}, {"update", "An event was changed."}, {"delete", "An event was deleted."},
		{"restore", "A deleted event was brought back."}, {"measure", "An event got a magnitude."}, {"locate", "An event got a hypocentre."},
		{"classify", "The classifier gave its opinion of an event."}, {"prefer", "Another hypocentre or moment tensor became the preferred one."}, {"invert", "An event got a moment tensor."}} {
		add("events", "id.kaldera.event."+x[0], x[1], "events", "dev-events-"+string(rune('1'+i)), "4f0c3f8e-6a0e-4b57-9a3c-2f1b7f0d9a11", event)
	}
	add("assessments", "id.kaldera.assessment.publish", "An assessment was published; it sets the volcano's alert level.", "events", "dev-assessments-7", "9b1d0c52-3a77-4a0e-8c8b-51f0a8a7d0c4", assessment("published"))
	add("assessments", "id.kaldera.assessment.withdraw", "A published assessment was withdrawn.", "events", "dev-assessments-8", "9b1d0c52-3a77-4a0e-8c8b-51f0a8a7d0c4", assessment("withdrawn"))
	return out
}()

func known(typ string) bool {
	return slices.ContainsFunc(eventTypes, func(t EventType) bool { return t.Type == typ })
}

// matches tells whether a pattern, a type or a prefix ending in ".*", takes a type.
func matches(pattern, typ string) bool {
	if p, ok := strings.CutSuffix(pattern, "*"); ok {
		return strings.HasPrefix(typ, p)
	}
	return pattern == typ
}

// facts are what an endpoint filters on besides the type.
type facts struct{ volcano, severity string }

func factsOf(e Event) facts {
	var d struct {
		Volcano  string `json:"volcano"`
		Severity string `json:"severity"`
		Subject  struct{ Kind, ID string }
	}
	_ = json.Unmarshal(e.Data, &d)
	f := facts{volcano: d.Volcano}
	if strings.HasPrefix(e.Type, alarmPrefix) {
		f.severity = d.Severity
		if d.Subject.Kind == "volcano" {
			f.volcano = d.Subject.ID
		}
	}
	return f
}

var severities = []string{"low", "medium", "high", "critical"}

func (e *Endpoint) wants(typ string, f facts) bool {
	if !slices.ContainsFunc(e.Types, func(p string) bool { return matches(p, typ) }) {
		return false
	}
	if len(e.Volcanoes) > 0 && !slices.Contains(e.Volcanoes, f.volcano) {
		return false
	}
	return e.MinSeverity == "" || f.severity == "" || slices.Index(severities, f.severity) >= slices.Index(severities, e.MinSeverity)
}
