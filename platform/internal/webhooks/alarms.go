package webhooks

import (
	"bytes"
	"context"
	"encoding/json"
	"fmt"
	"io"
	"log/slog"
	"net/http"
	"os"
	"strings"
	"time"

	"github.com/openkaldera/kaldera/platform/internal/docstore"
)

// AlarmSource reads the alarm board with the service's own token.
type AlarmSource struct {
	URL       string
	TokenFile string
}

// alarm is what leaves the platform about an alarm: not who was paged or what people wrote.
type alarm struct {
	ID       string `json:"id"`
	Name     string `json:"name"`
	Source   string `json:"source"`
	Severity string `json:"severity"`
	Title    string `json:"title"`
	Detail   string `json:"detail"`
	Subject  struct {
		Kind  string `json:"kind"`
		ID    string `json:"id"`
		Label string `json:"label"`
	} `json:"subject"`
	State    string     `json:"state"`
	Active   bool       `json:"active"`
	RaisedAt time.Time  `json:"raised_at"`
	AckedAt  *time.Time `json:"acknowledged_at"`
	ClosedAt *time.Time `json:"closed_at"`
	Team     string     `json:"team"`

	flaps int
}

func (a *AlarmSource) ask(ctx context.Context, method, path string, in any, out any) error {
	tok, err := os.ReadFile(a.TokenFile)
	if err != nil {
		return err
	}
	var body io.Reader
	if in != nil {
		b, err := json.Marshal(in)
		if err != nil {
			return err
		}
		body = bytes.NewReader(b)
	}
	req, err := http.NewRequestWithContext(ctx, method, strings.TrimRight(a.URL, "/")+path, body)
	if err != nil {
		return err
	}
	req.Header.Set("Authorization", "Bearer "+strings.TrimSpace(string(tok)))
	res, err := http.DefaultClient.Do(req)
	if err != nil {
		return err
	}
	defer res.Body.Close()
	if res.StatusCode != http.StatusOK {
		return fmt.Errorf("the alarms service answered %d", res.StatusCode)
	}
	if out == nil {
		return nil
	}
	return json.NewDecoder(io.LimitReader(res.Body, 64<<20)).Decode(out)
}

func (a *AlarmSource) list(ctx context.Context) ([]alarm, error) {
	var body struct {
		Alarms []struct {
			alarm
			TeamName string `json:"team_name"`
			Flaps    int    `json:"flaps"`
		} `json:"alarms"`
	}
	if err := a.ask(ctx, http.MethodGet, "/v1/alarms?state=all&limit=1000", nil, &body); err != nil {
		return nil, err
	}
	out := make([]alarm, len(body.Alarms))
	for i, x := range body.Alarms {
		out[i] = x.alarm
		out[i].Team, out[i].flaps = x.TeamName, x.Flaps
	}
	return out, nil
}

// seenAlarm is how an alarm was when it was last read.
type seenAlarm struct {
	State    string `json:"state"`
	Severity string `json:"severity"`
	Flaps    int    `json:"flaps"`
}

var kState = docstore.Kind{Table: "webhooks_state"}

// change says what happened to an alarm since it was last read; "" when nothing did.
func change(was *seenAlarm, a alarm) string {
	open := a.State == "raised" || a.State == "acknowledged"
	switch {
	case was == nil:
		return "raised"
	case a.State == "raised" && (was.State != "raised" || was.Flaps != a.flaps):
		return "raised"
	case was.State != a.State:
		return a.State
	case open && was.Severity != a.Severity:
		return "updated"
	}
	return ""
}

func (s *Service) alarmEvent(a alarm, what string, now time.Time) Event {
	at, mark := a.RaisedAt, fmt.Sprint(a.flaps)
	switch {
	case what == "acknowledged" && a.AckedAt != nil:
		at, mark = *a.AckedAt, fmt.Sprint(a.AckedAt.Unix())
	case (what == "resolved" || what == "cleared") && a.ClosedAt != nil:
		at, mark = *a.ClosedAt, fmt.Sprint(a.ClosedAt.Unix())
	case what == "updated":
		at, mark = now, a.Severity+"-"+fmt.Sprint(now.Unix())
	}
	data, _ := json.Marshal(a)
	return Event{SpecVersion: "1.0", ID: s.Region + "-" + a.ID + "-" + what + "-" + mark, Source: "kaldera/" + s.Region + "/alarms", Type: alarmPrefix + what,
		Subject: a.ID, Time: at.UTC(), DataContentType: "application/json", Region: s.Region, Data: data}
}

// applyAlarms compares the board with how it was and offers the changes. The first reading only remembers it.
func (s *Service) applyAlarms(ctx context.Context, list []alarm) error {
	n := 0
	err := s.Store.Write(ctx, func(t tx) error {
		n = 0
		var was map[string]seenAlarm
		first := !t.Get(kState, "alarms", &was)
		now, next, same := s.now(), make(map[string]seenAlarm, len(list)), len(was) == len(list)
		for i := len(list) - 1; i >= 0; i-- {
			a := list[i]
			next[a.ID] = seenAlarm{a.State, a.Severity, a.flaps}
			var before *seenAlarm
			if b, ok := was[a.ID]; ok {
				before = &b
			}
			if before == nil || *before != next[a.ID] {
				same = false
			}
			if what := change(before, a); what != "" && !first {
				evs := []Event{s.alarmEvent(a, what, now)}
				// An alarm that opened and closed between two readings is told from its start.
				if before == nil && a.State != "raised" {
					raised := a
					raised.State, raised.Active, raised.AckedAt, raised.ClosedAt = "raised", true, nil, nil
					evs = []Event{s.alarmEvent(raised, "raised", now), s.alarmEvent(a, a.State, now)}
				}
				s.offer(t, now, evs...)
				n += len(evs)
			}
		}
		if first || !same {
			t.Put(kState, "alarms", next)
		}
		return nil
	})
	if err == nil && n > 0 {
		s.nudge()
	}
	return err
}

// reportStopped raises an alarm for each endpoint the service turned off, and clears it when someone dealt with it.
func (s *Service) reportStopped(ctx context.Context) error {
	var endpoints []*Endpoint
	told := map[string]bool{}
	err := s.Store.Read(ctx, func(t tx) error {
		endpoints = allEndpoints(t)
		t.Get(kState, "stopped", &told)
		return nil
	})
	if err != nil {
		return err
	}
	now, changed := map[string]bool{}, false
	for _, e := range endpoints {
		if e.Stopped == "" {
			continue
		}
		now[e.ID] = true
		if !told[e.ID] {
			changed = true
			if err := s.Alarms.ask(ctx, http.MethodPost, "/v1/signals", map[string]any{"key": "webhook:" + e.ID, "state": "raise", "severity": "medium",
				"title": "Webhook turned off: " + e.DisplayName, "detail": "Events no longer reach it: " + e.Stopped + ". Turn it on again under Developer, Webhooks.",
				"subject": map[string]any{"kind": "service", "id": "webhooks", "label": "Webhooks"}}, nil); err != nil {
				return err
			}
		}
	}
	for id := range told {
		if !now[id] {
			changed = true
			if err := s.Alarms.ask(ctx, http.MethodPost, "/v1/signals", map[string]any{"key": "webhook:" + id, "state": "clear"}, nil); err != nil {
				return err
			}
		}
	}
	if !changed {
		return nil
	}
	return s.Store.Write(ctx, func(t tx) error {
		t.Put(kState, "stopped", now)
		return nil
	})
}

// WatchAlarms reads the board again and again.
func (s *Service) WatchAlarms(ctx context.Context, every time.Duration) {
	tick := time.NewTicker(every)
	defer tick.Stop()
	for {
		c, cancel := context.WithTimeout(ctx, 20*time.Second)
		list, err := s.Alarms.list(c)
		if err == nil {
			err = s.applyAlarms(c, list)
		}
		if err == nil {
			err = s.reportStopped(c)
		}
		cancel()
		if err != nil && ctx.Err() == nil {
			slog.Warn("webhooks: reading the alarms", "err", err)
		}
		select {
		case <-ctx.Done():
			return
		case <-tick.C:
		}
	}
}
