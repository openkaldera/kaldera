package command

import (
	"context"
	"encoding/json"
	"fmt"
	"strings"
	"time"
)

type station struct {
	ID           string    `json:"station_id"`
	Status       string    `json:"status"`
	LastSeen     time.Time `json:"last_seen"`
	PendingBytes int64     `json:"pending_bytes"`
	AgentVersion string    `json:"agent_version"`
	Platform     string    `json:"platform"`
	Flavor       string    `json:"flavor"`
	Update       *struct{ Target, State, Detail string }
	Components   []struct {
		Name   string
		OK     bool
		Detail string
	}
	Programs []struct {
		Name, Version, Target, Run, Detail string
		Restarts                           int
	}
	Computer *struct {
		CPU         *float64 `json:"cpu_percent"`
		MemoryUsed  int64    `json:"memory_used"`
		MemoryTotal int64    `json:"memory_total"`
		DiskUsed    int64    `json:"disk_used"`
		DiskTotal   int64    `json:"disk_total"`
		Temperature *float64 `json:"temperature_c"`
		Uptime      int64    `json:"uptime_seconds"`
	}
	Disk *struct {
		FullAt time.Time `json:"full_at"`
		PerDay int64     `json:"bytes_per_day"`
	} `json:"disk_forecast"`
}

func (a *app) stations(ctx context.Context) (raw []byte, rows []json.RawMessage, err error) {
	var got struct {
		Stations []json.RawMessage `json:"stations"`
	}
	raw, err = a.get(ctx, "device", "/v1/stations/status", &got)
	return raw, got.Stations, err
}

func state(s string) string { return strings.ReplaceAll(s, "_", " ") }

func stationsList(a *app) action {
	return func(ctx context.Context, args []string) error {
		if err := none(args); err != nil {
			return err
		}
		raw, list, err := a.stations(ctx)
		if err != nil {
			return err
		}
		if a.json {
			return a.printRaw(raw)
		}
		rows := [][]string{}
		for _, r := range list {
			var s station
			if err := read(r, &s); err != nil {
				return err
			}
			rows = append(rows, []string{s.ID, state(s.Status), a.ago(s.LastSeen), s.AgentVersion, size(s.PendingBytes)})
		}
		if len(rows) == 0 {
			fmt.Fprintln(a.Err, "No station that you may see.")
			return nil
		}
		table(a.Out, []string{"STATION", "STATE", "LAST SEEN", "AGENT", "WAITING"}, rows)
		return nil
	}
}

func stationsStatus(a *app) action {
	return func(ctx context.Context, args []string) error {
		id, err := one(args, "station")
		if err != nil {
			return err
		}
		_, list, err := a.stations(ctx)
		if err != nil {
			return err
		}
		for _, r := range list {
			var s station
			if err := read(r, &s); err != nil {
				return err
			}
			if !strings.EqualFold(s.ID, id) {
				continue
			}
			if a.json {
				return a.printRaw(r)
			}
			a.station(s)
			return nil
		}
		return fmt.Errorf("no station %s, or none that you may see", id)
	}
}

func (a *app) station(s station) {
	seen := a.ago(s.LastSeen)
	if !s.LastSeen.IsZero() {
		seen += " (" + clock(s.LastSeen) + ")"
	}
	update := ""
	if s.Update != nil {
		update = strings.TrimSpace(s.Update.Target + " " + state(s.Update.State) + " " + s.Update.Detail)
	}
	agent := s.AgentVersion
	if s.Flavor != "" && s.Flavor != "standard" {
		agent += " " + s.Flavor
	}
	out := []string{"Station", s.ID, "State", state(s.Status), "Last seen", seen, "Agent", agent, "Platform", s.Platform, "Update", update, "Waiting to send", size(s.PendingBytes)}
	if c := s.Computer; c != nil {
		if c.CPU != nil {
			out = append(out, "Processor", fmt.Sprintf("%.0f%%", *c.CPU))
		}
		out = append(out, "Memory", share(c.MemoryUsed, c.MemoryTotal), "Disk", share(c.DiskUsed, c.DiskTotal))
		if d := s.Disk; d != nil {
			out = append(out, "Disk full", "about "+d.FullAt.Local().Format("2 Jan 2006")+", filling by "+size(d.PerDay)+" a day")
		}
		if c.Temperature != nil {
			out = append(out, "Temperature", fmt.Sprintf("%.0f °C", *c.Temperature))
		}
		if c.Uptime > 0 {
			out = append(out, "Running for", span(time.Duration(c.Uptime)*time.Second))
		}
	}
	a.fields(out...)
	rows := [][]string{}
	for _, c := range s.Components {
		ok := "ok"
		if !c.OK {
			ok = "failing"
		}
		rows = append(rows, []string{c.Name, ok, c.Detail})
	}
	if len(rows) > 0 {
		fmt.Fprintln(a.Out)
		table(a.Out, []string{"PART", "STATE", "DETAIL"}, rows)
	}
	rows = [][]string{}
	for _, p := range s.Programs {
		rows = append(rows, []string{p.Name, p.Run, p.Version, fmt.Sprint(p.Restarts), p.Detail})
	}
	if len(rows) > 0 {
		fmt.Fprintln(a.Out)
		table(a.Out, []string{"PROGRAM", "STATE", "VERSION", "RESTARTS", "DETAIL"}, rows)
	}
}

func share(used, total int64) string {
	if total <= 0 {
		return ""
	}
	return fmt.Sprintf("%.0f%% of %s", 100*float64(used)/float64(total), size(total))
}
