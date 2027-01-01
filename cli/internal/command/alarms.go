package command

import (
	"context"
	"fmt"
	"net/url"
	"time"

	"github.com/openkaldera/kaldera/cli/internal/client"
)

type alarm struct {
	ID       string    `json:"id"`
	Severity string    `json:"severity"`
	State    string    `json:"state"`
	Source   string    `json:"source"`
	Title    string    `json:"title"`
	Detail   string    `json:"detail"`
	RaisedAt time.Time `json:"raised_at"`
	Shelved  bool      `json:"shelved"`
	Assignee string    `json:"assignee"`
	TeamName string    `json:"team_name"`
	AckedBy  string    `json:"acknowledged_by"`
	AckedAt  time.Time `json:"acknowledged_at"`
	ClosedAt time.Time `json:"closed_at"`
	Subject  struct {
		ID    string `json:"id"`
		Label string `json:"label"`
	} `json:"subject"`
	Timeline []struct {
		At   time.Time `json:"at"`
		Kind string    `json:"kind"`
		By   string    `json:"by"`
		Note string    `json:"note"`
	} `json:"timeline"`
}

func alarmPath(id, action string) string { return "/v1/alarms/" + url.PathEscape(id) + action }

func alarmsList(a *app) action {
	which := a.flags.String("state", "active", "active, shelved, closed or all")
	severity := a.flags.String("severity", "", "only critical, high, medium or low")
	mine := a.flags.Bool("mine", false, "only alarms given to you or that paged you")
	return func(ctx context.Context, args []string) error {
		if err := none(args); err != nil {
			return err
		}
		q := url.Values{"state": {*which}}
		if *severity != "" {
			q.Set("severity", *severity)
		}
		if *mine {
			q.Set("mine", "true")
		}
		var got struct {
			Alarms []alarm `json:"alarms"`
		}
		raw, err := a.get(ctx, "alarms", "/v1/alarms?"+q.Encode(), &got)
		if err != nil {
			return err
		}
		if a.json {
			return a.printRaw(raw)
		}
		rows := [][]string{}
		for _, x := range got.Alarms {
			rows = append(rows, []string{x.ID, x.Severity, x.status(), a.ago(x.RaisedAt), first(x.Subject.Label, x.Subject.ID), x.Title})
		}
		if len(rows) == 0 {
			fmt.Fprintln(a.Err, "No alarms.")
			return nil
		}
		table(a.Out, []string{"ID", "SEVERITY", "STATE", "RAISED", "WHERE", "TITLE"}, rows)
		return nil
	}
}

func (x alarm) status() string {
	if x.Shelved {
		return "shelved"
	}
	return x.State
}

func alarmsShow(a *app) action {
	return func(ctx context.Context, args []string) error {
		id, err := one(args, "alarm id")
		if err != nil {
			return err
		}
		var x alarm
		raw, err := a.get(ctx, "alarms", alarmPath(id, ""), &x)
		if err != nil {
			return err
		}
		if a.json {
			return a.printRaw(raw)
		}
		acked := x.AckedBy
		if acked != "" {
			acked += ", " + clock(x.AckedAt)
		}
		a.fields("Alarm", x.ID, "Title", x.Title, "Detail", x.Detail, "Severity", x.Severity, "State", x.status(),
			"Where", first(x.Subject.Label, x.Subject.ID), "Source", x.Source, "Raised", clock(x.RaisedAt), "Team", x.TeamName,
			"Given to", x.Assignee, "Acknowledged", acked, "Closed", clock(x.ClosedAt))
		if len(x.Timeline) > 0 {
			fmt.Fprintln(a.Out)
			rows := [][]string{}
			for _, e := range x.Timeline {
				rows = append(rows, []string{clock(e.At), state(e.Kind), e.By, e.Note})
			}
			table(a.Out, []string{"TIME", "WHAT", "BY", "NOTE"}, rows)
		}
		return nil
	}
}

func alarmsAck(a *app) action {
	note := a.flags.String("note", "", "a `note` for the alarm's history")
	return func(ctx context.Context, args []string) error {
		id, err := one(args, "alarm id")
		if err != nil {
			return err
		}
		body := map[string]string{}
		if *note != "" {
			body["note"] = *note
		}
		raw, err := a.call(ctx, client.Request{Method: "POST", Service: "alarms", Path: alarmPath(id, "/acknowledge"), Body: client.JSON(body)})
		if err != nil {
			return err
		}
		if a.json {
			return a.printRaw(raw)
		}
		var x alarm
		if err := read(raw, &x); err != nil {
			return err
		}
		fmt.Fprintf(a.Out, "Acknowledged %s: %s\n", clean(x.ID), clean(x.Title))
		return nil
	}
}
