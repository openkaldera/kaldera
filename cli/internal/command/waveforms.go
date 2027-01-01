package command

import (
	"context"
	"errors"
	"fmt"
	"io"
	"math"
	"net/http"
	"net/url"
	"os"
	"path"
	"path/filepath"
	"regexp"
	"slices"
	"strconv"
	"strings"
	"time"

	"github.com/openkaldera/kaldera/cli/internal/client"
)

const (
	waveformsListHelp = `Name stations (ST01) or streams (XX.ST01.00.HHZ); without any, every stream is shown.

  kaldera waveforms list ST01 --channel 'HH?' --from 2027-01-01 --to 2027-01-31

A date is a whole day in UTC, and the day of --to is included. At most 366 days.
`
	waveformsDownloadHelp = `Name stations (ST01) or streams (XX.ST01.00.HHZ).

  kaldera waveforms download ST01 --channel HHZ --from 2027-01-01 --to 2027-03-01

Each stream gets one file per day in UTC, such as XX.ST01.00.HHZ.D.2027.001.mseed. Run the same command again to
continue after an interruption: days already saved are kept, except a day that was not over yet. miniSEED records are
not cut, so the files of two days can share the record at midnight.

A date is a whole day in UTC, and the day of --to is included. A time, such as 2027-01-01T10:00:00Z, is exact.
`
	day          = 24 * time.Hour
	maxListDays  = 366
	fetchTries   = 3
	lastToArrive = 2 * time.Hour // how long after a day its last records may still come in
)

var (
	retryWait = 2 * time.Second
	plainCode = regexp.MustCompile(`^[A-Za-z0-9-]{0,16}$`)
	formats   = map[string]string{"miniseed": "mseed", "miniseed3": "mseed3", "csv": "csv"}
)

type waveStream struct {
	SID          string  `json:"sid"`
	Network      string  `json:"network"`
	Station      string  `json:"station"`
	Location     string  `json:"location"`
	Channel      string  `json:"channel"`
	Kind         string  `json:"kind"`
	SampleRate   float64 `json:"sample_rate"`
	Downloadable bool    `json:"downloadable"`
}

func (s waveStream) name() string {
	return strings.Join([]string{s.Network, s.Station, s.Location, s.Channel}, ".")
}

// period is the time [start, end).
type period struct{ start, end time.Time }

// waveStreams are the archived streams that args (stations or stream names) and channels name.
func (a *app) waveStreams(ctx context.Context, args []string, channels string) ([]waveStream, error) {
	patterns := []string{}
	for _, p := range strings.Split(strings.ToUpper(channels), ",") {
		if p = strings.TrimSpace(p); p == "" {
			continue
		}
		if _, err := path.Match(p, ""); err != nil {
			return nil, usagef("--channel %q is not a channel or a pattern such as HH?", p)
		}
		patterns = append(patterns, p)
	}
	var answer struct {
		Streams []waveStream `json:"streams"`
	}
	if _, err := a.get(ctx, "fdsnws", "/v1/streams", &answer); err != nil {
		return nil, err
	}
	out := []waveStream{}
	named := make([]bool, len(args))
	for _, s := range answer.Streams {
		if s.Kind != "waveform" && s.Kind != "scalar" {
			continue
		}
		wanted := len(args) == 0
		for i, arg := range args {
			if strings.EqualFold(arg, s.Station) || strings.EqualFold(arg, s.name()) {
				wanted, named[i] = true, true
			}
		}
		if wanted && (len(patterns) == 0 || slices.ContainsFunc(patterns, func(p string) bool {
			ok, _ := path.Match(p, strings.ToUpper(s.Channel))
			return ok
		})) {
			out = append(out, s)
		}
	}
	for i, arg := range args {
		if !named[i] {
			return nil, fmt.Errorf("no station or stream %s with waveforms, or none that you may see", arg)
		}
	}
	if len(out) == 0 && len(patterns) > 0 {
		return nil, fmt.Errorf("no stream with channel %s", channels)
	}
	slices.SortFunc(out, func(x, y waveStream) int { return strings.Compare(x.name(), y.name()) })
	return out, nil
}

// moment reads a date, which is the whole day in UTC, or a time. The end of a period given as a date is the end of it.
func moment(name, v string, end bool) (t time.Time, isDate bool, err error) {
	if t, err = time.Parse(time.DateOnly, v); err == nil {
		if end {
			t = t.Add(day)
		}
		return t, true, nil
	}
	for _, layout := range []string{time.RFC3339Nano, "2006-01-02T15:04:05", "2006-01-02T15:04"} {
		if t, err = time.Parse(layout, v); err == nil {
			return t.UTC(), false, nil
		}
	}
	return time.Time{}, false, usagef("--%s %q is not a date (2027-01-31) or a time in UTC (2027-01-31T10:00:00Z)", name, v)
}

func waveformsList(a *app) action {
	channel := a.flags.String("channel", "", "only these `channels`, separated by commas; * and ? match any")
	from := a.flags.String("from", "", "the first `day` or time (default 7 days ago)")
	to := a.flags.String("to", "", "the last `day`, or the time it ends (default now)")
	return func(ctx context.Context, args []string) error {
		now := a.Now().UTC()
		p := period{now.Add(-7 * day), now}
		var err error
		if *to != "" {
			if p.end, _, err = moment("to", *to, true); err != nil {
				return err
			}
			p.start = p.end.Add(-7 * day)
		}
		if *from != "" {
			if p.start, _, err = moment("from", *from, false); err != nil {
				return err
			}
		}
		if p.end.After(now) {
			p.end = now
		}
		if !p.start.Before(p.end) {
			return usagef("the period must start before it ends, and before now")
		}
		if p.end.Sub(p.start) > maxListDays*day {
			return usagef("choose at most %d days", maxListDays)
		}
		streams, err := a.waveStreams(ctx, args, *channel)
		if err != nil {
			return err
		}
		held, err := a.archived(ctx, streams, p, len(args) > 0)
		if err != nil {
			return err
		}
		type row struct {
			Stream       string      `json:"stream"`
			SID          string      `json:"sid"`
			SampleRate   float64     `json:"sample_rate"`
			Downloadable bool        `json:"downloadable"`
			Covered      float64     `json:"covered"`
			Spans        [][2]string `json:"spans"`
		}
		list, rows := []row{}, [][]string{}
		for _, s := range streams {
			spans := held[s.name()]
			r := row{Stream: s.name(), SID: s.SID, SampleRate: s.SampleRate, Downloadable: s.Downloadable, Spans: [][2]string{}}
			for _, x := range spans {
				r.Covered += x.end.Sub(x.start).Seconds() / p.end.Sub(p.start).Seconds()
				r.Spans = append(r.Spans, [2]string{x.start.Format(time.RFC3339Nano), x.end.Format(time.RFC3339Nano)})
			}
			r.Covered = min(1, r.Covered)
			list = append(list, r)
			cells := []string{r.Stream, strconv.FormatFloat(s.SampleRate, 'g', 4, 64) + " Hz", "", "", "no data", ""}
			if n := len(spans); n > 0 {
				// Rounded down, so that 100% always means complete.
				cells = append(cells[:2], utc(spans[0].start), utc(spans[n-1].end), fmt.Sprintf("%.1f%%", math.Floor(r.Covered*1000)/10), strconv.Itoa(n-1))
			}
			rows = append(rows, append(cells, map[bool]string{true: "yes", false: "no"}[s.Downloadable]))
		}
		if a.json {
			return a.printJSON(list)
		}
		if len(rows) == 0 {
			fmt.Fprintln(a.Err, "No waveform stream that you may see.")
			return nil
		}
		fmt.Fprintf(a.Err, "From %s to %s, UTC\n", utc(p.start), utc(p.end))
		table(a.Out, []string{"STREAM", "RATE", "FROM", "TO", "COVERED", "GAPS", "DOWNLOAD"}, rows)
		return nil
	}
}

func utc(t time.Time) string { return t.UTC().Format("2006-01-02 15:04") }

// archived returns the stretches of data in p by stream name.
func (a *app) archived(ctx context.Context, streams []waveStream, p period, some bool) (map[string][]period, error) {
	q := url.Values{"format": {"json"}, "starttime": {p.start.Format(time.RFC3339Nano)}, "endtime": {p.end.Format(time.RFC3339Nano)}}
	codes := []string{}
	for _, s := range streams {
		if !slices.Contains(codes, s.Station) {
			codes = append(codes, s.Station)
		}
	}
	if some && len(codes) <= 100 {
		q.Set("station", strings.Join(codes, ","))
	}
	b, err := a.call(ctx, client.Request{Method: "GET", Service: "fdsnws", Path: "/fdsnws/availability/1/query", Query: q})
	if err != nil {
		return nil, err
	}
	out := map[string][]period{}
	if len(b) == 0 {
		return out, nil
	}
	var answer struct {
		Datasources []struct {
			waveStream
			Timespans [][2]time.Time `json:"timespans"`
		} `json:"datasources"`
	}
	if err := read(b, &answer); err != nil {
		return nil, err
	}
	for _, d := range answer.Datasources {
		for _, t := range d.Timespans {
			x := period{later(t[0], p.start), t[1]}
			if x.end.After(p.end) {
				x.end = p.end
			}
			if x.start.Before(x.end) {
				out[d.name()] = append(out[d.name()], x)
			}
		}
	}
	return out, nil
}

// days splits p at the midnights of UTC.
func (p period) days() []period {
	out := []period{}
	for start := p.start; start.Before(p.end); {
		end := start.Truncate(day).Add(day)
		if end.After(p.end) {
			end = p.end
		}
		out = append(out, period{start, end})
		start = end
	}
	return out
}

// fileName is the archive's own name for a whole day, and the exact times for a part of one.
func fileName(s waveStream, p period, ext string) (string, error) {
	for _, code := range []string{s.Network, s.Station, s.Location, s.Channel} {
		if !plainCode.MatchString(code) {
			return "", fmt.Errorf("stream %q has a code that cannot be part of a file name", s.name())
		}
	}
	if p.start.Equal(p.start.Truncate(day)) && p.end.Sub(p.start) == day {
		return fmt.Sprintf("%s.D.%04d.%03d.%s", s.name(), p.start.Year(), p.start.YearDay(), ext), nil
	}
	const layout = "20060102T150405.999Z"
	return fmt.Sprintf("%s.%s_%s.%s", s.name(), p.start.Format(layout), p.end.Format(layout), ext), nil
}

type waveFile struct {
	File   string    `json:"file"`
	Stream string    `json:"stream"`
	Start  time.Time `json:"start"`
	End    time.Time `json:"end"`
	// saved, kept (it was already there), empty (no data) or failed
	State string `json:"state"`
	Bytes int64  `json:"bytes,omitempty"`
	Error string `json:"error,omitempty"`
}

func waveformsDownload(a *app) action {
	channel := a.flags.String("channel", "", "only these `channels`, separated by commas; * and ? match any")
	from := a.flags.String("from", "", "the first `day`, or the time it starts")
	to := a.flags.String("to", "", "the last `day`, or the time it ends (default the day of --from)")
	dir := a.flags.String("dir", ".", "the `folder` to save in")
	format := a.flags.String("format", "miniseed", "miniseed, miniseed3 or csv")
	overwrite := a.flags.Bool("overwrite", false, "download again what is already saved")
	return func(ctx context.Context, args []string) error {
		if len(args) == 0 {
			return usagef("give a station or a stream")
		}
		ext, ok := formats[*format]
		if !ok {
			return usagef("--format is miniseed, miniseed3 or csv")
		}
		if *from == "" {
			return usagef("give the first day with --from")
		}
		start, isDate, err := moment("from", *from, false)
		if err != nil {
			return err
		}
		p := period{start, start.Add(day)}
		if *to != "" {
			if p.end, _, err = moment("to", *to, true); err != nil {
				return err
			}
		} else if !isDate {
			return usagef("give the end with --to")
		}
		if !p.start.Before(p.end) {
			return usagef("the period must start before it ends")
		}
		if !p.start.Before(a.Now()) {
			return usagef("the period has not started yet")
		}
		streams, err := a.waveStreams(ctx, args, *channel)
		if err != nil {
			return err
		}
		allowed := slices.DeleteFunc(slices.Clone(streams), func(s waveStream) bool { return !s.Downloadable })
		if len(streams) > 0 && len(allowed) == 0 {
			return errors.New("you may view these streams but not download them; ask an administrator for the data downloader role")
		}
		c, err := a.client()
		if err != nil {
			return err
		}
		if err := os.MkdirAll(*dir, 0o755); err != nil {
			return err
		}
		done := []waveFile{}
		err = a.download(ctx, c, allowed, p, *dir, *format, ext, *overwrite, func(f waveFile) {
			done = append(done, f)
			switch {
			case a.json:
			case f.State == "saved":
				fmt.Fprintf(a.Out, "%s  %s\n", clean(f.File), size(f.Bytes))
			case f.State == "failed":
				fmt.Fprintf(a.Err, "%s %s: %s\n", clean(f.Stream), utc(f.Start), clean(f.Error))
			}
		})
		if a.json {
			if jerr := a.printJSON(done); jerr != nil {
				return jerr
			}
		}
		return errors.Join(err, a.downloaded(done, len(streams)-len(allowed), err == nil))
	}
}

// downloaded says what came of it, and is an error when something asked for is missing.
func (a *app) downloaded(done []waveFile, refused int, finished bool) error {
	n, bytes := map[string]int{}, int64(0)
	for _, f := range done {
		n[f.State]++
		bytes += f.Bytes
	}
	said := []string{fmt.Sprintf("%d saved (%s)", n["saved"], size(bytes))}
	if n["kept"] > 0 {
		said = append(said, fmt.Sprintf("%d already there", n["kept"]))
	}
	if n["empty"] > 0 {
		said = append(said, fmt.Sprintf("%d without data", n["empty"]))
	}
	fmt.Fprintf(a.Err, "Files: %s\n", strings.Join(said, ", "))
	if !finished {
		return nil
	}
	missing := []error{}
	if n["failed"] > 0 {
		missing = append(missing, fmt.Errorf("%d files failed; run the same command again to fetch them", n["failed"]))
	}
	if refused > 0 {
		missing = append(missing, fmt.Errorf("%d streams left out: you may view them but not download them", refused))
	}
	return errors.Join(missing...)
}

// download fetches every day of every stream. It stops at once when signed out or refused, or when it cannot write.
func (a *app) download(ctx context.Context, c *client.Client, streams []waveStream, p period, dir, format, ext string, overwrite bool, report func(waveFile)) error {
	for _, s := range streams {
		for _, d := range p.days() {
			if !d.start.Before(a.Now()) {
				break
			}
			name, err := fileName(s, d, ext)
			if err != nil {
				return err
			}
			f := waveFile{File: filepath.Join(dir, name), Stream: s.name(), Start: d.start, End: d.end}
			if st, err := os.Stat(f.File); err == nil && !overwrite && !st.ModTime().Before(d.end.Add(lastToArrive)) {
				f.State = "kept"
				report(f)
				continue
			}
			f.Bytes, err = a.fetchDay(ctx, c, s, d, format, f.File)
			var refused *client.Error
			var local errLocal
			switch {
			case err == nil && f.Bytes == 0:
				f.State = "empty"
			case err == nil:
				f.State = "saved"
			case ctx.Err() != nil:
				return ctx.Err()
			case errors.As(err, &local), errors.As(err, &refused) && (refused.Status == http.StatusUnauthorized || refused.Status == http.StatusForbidden):
				return err
			default:
				f.State, f.Error = "failed", err.Error()
			}
			report(f)
		}
	}
	return nil
}

// errLocal is a failure of this computer, such as a full disk, which trying again does not mend.
type errLocal struct{ error }

func (e errLocal) Unwrap() error { return e.error }

func (a *app) fetchDay(ctx context.Context, c *client.Client, s waveStream, p period, format, file string) (n int64, err error) {
	for try := 1; ; try++ {
		n, err = a.fetchOnce(ctx, c, s, p, format, file)
		var refused *client.Error
		var local errLocal
		switch {
		case err == nil, ctx.Err() != nil, errors.As(err, &local), try == fetchTries:
			return n, err
		case errors.As(err, &refused) && refused.Status < 500 && refused.Status != http.StatusTooManyRequests:
			return n, err
		}
		select {
		case <-ctx.Done():
			return 0, ctx.Err()
		case <-time.After(time.Duration(try) * retryWait):
		}
	}
}

// fetchOnce saves p under another name until it is whole. The file's time is when it was asked for, which tells a
// later run whether the day was over by then. It returns 0 when there is no data.
func (a *app) fetchOnce(ctx context.Context, c *client.Client, s waveStream, p period, format, file string) (n int64, err error) {
	asked := a.Now()
	resp, err := c.Do(ctx, client.Request{Method: "GET", Service: "fdsnws", Path: "/v1/export", Query: url.Values{
		"sid": {s.SID}, "start": {p.start.Format(time.RFC3339Nano)}, "end": {p.end.Format(time.RFC3339Nano)}, "format": {format}}})
	if err != nil {
		return 0, err
	}
	defer resp.Body.Close()
	if resp.StatusCode == http.StatusNoContent {
		return 0, nil
	}
	part := file + ".part"
	f, err := os.Create(part)
	if err != nil {
		return 0, errLocal{err}
	}
	defer func() {
		if err != nil {
			os.Remove(part)
		}
	}()
	out := &localWriter{w: f}
	n, err = io.Copy(out, resp.Body)
	if cerr := f.Close(); cerr != nil && out.err == nil {
		out.err = cerr
	}
	if out.err != nil {
		return 0, errLocal{out.err}
	}
	if err != nil {
		return 0, fmt.Errorf("the connection broke off: %w", err)
	}
	if err := errors.Join(os.Chtimes(part, asked, asked), os.Rename(part, file)); err != nil {
		return 0, errLocal{err}
	}
	return n, nil
}

// localWriter remembers that writing failed, and not reading.
type localWriter struct {
	w   io.Writer
	err error
}

func (l *localWriter) Write(b []byte) (int, error) {
	n, err := l.w.Write(b)
	l.err = err
	return n, err
}
