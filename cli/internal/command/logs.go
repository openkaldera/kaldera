package command

import (
	"cmp"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"net/url"
	"slices"
	"strconv"
	"strings"
	"time"

	"github.com/openkaldera/kaldera/cli/internal/client"
)

const logsHelp = `Without a station: every service and station you may read. With --json each line is one JSON object.

  kaldera logs ST01 --follow
  kaldera logs --service ingest --level error --since 24h
`

const (
	maxSince = 7 * 24 * time.Hour
	maxLines = 1000
	// A line can arrive a little after newer ones, so following reads this far back again.
	overlap = 15 * time.Second
)

var pollEvery = 2 * time.Second

type logLine struct {
	Time      time.Time         `json:"time"`
	Service   string            `json:"service"`
	Station   string            `json:"station"`
	Level     string            `json:"level"`
	Message   string            `json:"message"`
	RequestID string            `json:"request_id"`
	Fields    map[string]string `json:"fields"`
	Raw       string            `json:"raw"`
	source    json.RawMessage
}

func logs(a *app) action {
	follow := a.flags.Bool("follow", false, "go on printing new lines until interrupted")
	a.flags.BoolVar(follow, "f", false, "the same as --follow")
	since := a.flags.Duration("since", time.Hour, "how far back, at most 168h")
	level := a.flags.String("level", "", "only these `levels`: debug, info, warn, error, with commas between")
	service := a.flags.String("service", "", "only these `services`, with commas between, such as ingest or agent")
	search := a.flags.String("search", "", "only lines with this `text`")
	request := a.flags.String("request", "", "only lines of the request with this `id`")
	limit := a.flags.Int("limit", 200, "how many lines at first, the newest, at most 1000")
	return func(ctx context.Context, args []string) error {
		switch {
		case len(args) > 1:
			return usagef("give one station")
		case *since < time.Second || *since > maxSince:
			return usagef("--since is between 1s and 168h")
		case *limit < 1 || *limit > maxLines:
			return usagef("--limit is between 1 and 1000")
		}
		c, err := a.client()
		if err != nil {
			return err
		}
		q := url.Values{}
		if len(args) == 1 {
			q.Set("station", args[0])
		}
		for name, v := range map[string]string{"level": *level, "service": *service} {
			for p := range strings.SplitSeq(v, ",") {
				if p = strings.TrimSpace(p); p != "" {
					q.Add(name, p)
				}
			}
		}
		for name, v := range map[string]string{"q": *search, "request_id": *request} {
			if v != "" {
				q.Set(name, v)
			}
		}
		// A minute short of the longest range, as the service's clock may be a little ahead.
		from := a.Now().Add(-min(*since, maxSince-time.Minute))
		lines, more, err := readLogs(ctx, c, q, from, "backward", *limit)
		if err != nil {
			return err
		}
		slices.Reverse(lines)
		if more && !*follow {
			fmt.Fprintf(a.Err, "Older lines are left out; --limit shows more.\n")
		}
		if err := a.printLines(lines); err != nil {
			return err
		}
		if !*follow {
			if len(lines) == 0 {
				fmt.Fprintf(a.Err, "No lines in the last %s; --since looks further back.\n", span(*since))
			}
			return nil
		}
		return a.follow(ctx, c, q, from, lines)
	}
}

func readLogs(ctx context.Context, c *client.Client, q url.Values, from time.Time, direction string, limit int) ([]logLine, bool, error) {
	all := url.Values{"start": {from.UTC().Format(time.RFC3339Nano)}, "direction": {direction}, "limit": {strconv.Itoa(limit)}}
	for k, v := range q {
		all[k] = v
	}
	b, err := c.Call(ctx, client.Request{Method: "GET", Service: "logs", Path: "/v1/logs/lines", Query: all})
	if err != nil {
		return nil, false, err
	}
	var got struct {
		Lines     []json.RawMessage `json:"lines"`
		Truncated bool              `json:"truncated"`
	}
	if err := read(b, &got); err != nil {
		return nil, false, err
	}
	out := make([]logLine, len(got.Lines))
	for i, raw := range got.Lines {
		if err := read(raw, &out[i]); err != nil {
			return nil, false, err
		}
		out[i].source = raw
	}
	return out, got.Truncated, nil
}

// follow prints lines as they come. It remembers the lines of the overlap, so none is printed twice.
func (a *app) follow(ctx context.Context, c *client.Client, q url.Values, from time.Time, shown []logLine) error {
	seen := map[string]time.Time{}
	note := func(lines []logLine) (fresh []logLine) {
		for _, l := range lines {
			if _, ok := seen[string(l.source)]; !ok {
				seen[string(l.source)] = l.Time
				fresh = append(fresh, l)
			}
		}
		return fresh
	}
	newest := from
	note(shown)
	if len(shown) > 0 {
		from, newest = shown[0].Time, shown[len(shown)-1].Time
	}
	start := later(from, newest.Add(-overlap))
	failing := false
	for {
		lines, more, err := readLogs(ctx, c, q, start, "forward", maxLines)
		var refused *client.Error
		switch {
		case ctx.Err() != nil:
			return nil // interrupting is how following ends
		case err != nil && errors.As(err, &refused) && refused.Status < 500 && refused.Status != 429:
			return err
		case err != nil:
			if !failing {
				fmt.Fprintf(a.Err, "kaldera: %s; trying again\n", clean(err.Error()))
			}
			failing = true
		default:
			failing = false
			if err := a.printLines(note(lines)); err != nil {
				return err
			}
			if len(lines) > 0 {
				last := lines[len(lines)-1].Time
				newest = later(newest, last)
				if more {
					if !last.After(start) {
						last = start.Add(time.Nanosecond)
					}
					start = last
					continue
				}
			}
			start = later(from, newest.Add(-overlap))
			for k, t := range seen {
				if t.Before(start) {
					delete(seen, k)
				}
			}
		}
		select {
		case <-ctx.Done():
			return nil
		case <-time.After(pollEvery):
		}
	}
}

func later(a, b time.Time) time.Time {
	if b.After(a) {
		return b
	}
	return a
}

func (a *app) printLines(lines []logLine) error {
	for _, l := range lines {
		var err error
		if a.json {
			_, err = fmt.Fprintln(a.Out, escapeJSON(string(l.source)))
		} else {
			_, err = fmt.Fprintln(a.Out, clean(l.text()))
		}
		if err != nil {
			return err
		}
	}
	return nil
}

func (l logLine) text() string {
	where := l.Service
	if l.Station != "" {
		where = l.Station + " " + where
	}
	var b strings.Builder
	fmt.Fprintf(&b, "%s %-5s %s  %s", l.Time.Local().Format("2006-01-02 15:04:05.000"), strings.ToUpper(l.Level), where, cmp.Or(l.Message, l.Raw))
	names := make([]string, 0, len(l.Fields))
	for k := range l.Fields {
		names = append(names, k)
	}
	slices.Sort(names)
	for _, k := range names {
		v := l.Fields[k]
		if strings.ContainsAny(v, " \"=") {
			v = strconv.Quote(v)
		}
		b.WriteString(" " + k + "=" + v)
	}
	if l.RequestID != "" {
		b.WriteString(" request_id=" + l.RequestID)
	}
	return b.String()
}
