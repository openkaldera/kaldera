// Package agentlog writes one line about a request from a station's agent, so that whoever builds the agent sees what
// the platform made of it: always when the request was refused or some of its readings were, and otherwise only when
// the agent asked with X-Log-Request, as it does while full logs are on.
package agentlog

import (
	"bytes"
	"context"
	"encoding/json"
	"io"
	"log/slog"
	"net/http"
	"regexp"
	"sync"
	"time"

	"github.com/openkaldera/kaldera/contracts/go/wire"
	"github.com/openkaldera/kaldera/platform/internal/auth"
	"github.com/openkaldera/kaldera/platform/internal/server"
	"github.com/openkaldera/kaldera/platform/internal/signedtoken"
)

const (
	// Message is the line's msg, by which the logs service finds these lines.
	Message = "agent request"

	// PerMinute bounds one station's lines, and UnknownPerMinute those of callers with no valid token together: such a
	// caller can name any station.
	PerMinute        = 600
	UnknownPerMinute = 300

	maxRefusal = 8 << 10
)

// Services are the ones that write these lines.
var Services = []string{"ingest", "device", "logs"}

var stationName = regexp.MustCompile(`^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$`)

type entry struct {
	station, caller string
	person          bool
	result          *wire.BatchResult
}

type ctxKey struct{}

func of(ctx context.Context) *entry {
	e, _ := ctx.Value(ctxKey{}).(*entry)
	return e
}

// Station names the station the request says it is from.
func Station(ctx context.Context, id string) {
	if e := of(ctx); e != nil && stationName.MatchString(id) {
		e.station = id
	}
}

// Caller records who sent the request. A request from a person or a service is not an agent's and is left out.
func Caller(ctx context.Context, t auth.Token) {
	e := of(ctx)
	if e == nil {
		return
	}
	e.caller, e.person = t.Principal, t.Kind != signedtoken.KindDevice
	if e.station == "" && !e.person {
		Station(ctx, t.Subject)
	}
}

// Result records what became of the items in the request.
func Result(ctx context.Context, res wire.BatchResult) {
	if e := of(ctx); e != nil {
		e.result = &res
	}
}

// Handler logs the requests to next, which names the station with Station or Caller.
func Handler(next http.HandlerFunc) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		e := &entry{}
		rec := &recorder{ResponseWriter: w, status: http.StatusOK}
		body := &counter{ReadCloser: r.Body}
		r = r.WithContext(context.WithValue(r.Context(), ctxKey{}, e))
		r.Body = body
		start := time.Now()
		next(rec, r)
		e.log(r, rec, body.n, time.Since(start))
	}
}

func (e *entry) log(r *http.Request, rec *recorder, size int64, took time.Duration) {
	if e.station == "" || e.person {
		return
	}
	refused := rec.status >= 400
	level := slog.LevelInfo
	if refused || (e.result != nil && e.result.Rejected > 0) {
		level = slog.LevelWarn
	} else if r.Header.Get(wire.LogRequestHeader) == "" {
		return
	}
	if !lines.allow(e.station, e.caller != "", time.Now()) {
		return
	}
	attrs := []slog.Attr{
		slog.String("station", e.station),
		slog.String("request_id", server.RequestID(r.Context())),
		slog.String("method", r.Method),
		slog.String("path", r.URL.Path),
		slog.Int("status", rec.status),
		slog.Int64("duration_ms", took.Milliseconds()),
		slog.Int64("body_bytes", size),
	}
	if e.caller != "" {
		attrs = append(attrs, slog.String("caller", e.caller))
	}
	if refused {
		var p struct{ Code, Detail string }
		if json.Unmarshal(rec.refusal.Bytes(), &p) == nil {
			attrs = append(attrs, slog.String("code", p.Code), slog.String("error", p.Detail))
		}
	}
	if e.result != nil {
		attrs = append(attrs, slog.Int("accepted", e.result.Accepted), slog.Int("rejected", e.result.Rejected))
		if len(e.result.Rejections) > 0 {
			attrs = append(attrs, slog.Any("rejections", e.result.Rejections))
		}
	}
	slog.LogAttrs(r.Context(), level, Message, attrs...)
}

var lines limiter

// limiter counts lines in the current minute.
type limiter struct {
	mu      sync.Mutex
	minute  int64
	station map[string]int
	unknown int
}

func (l *limiter) allow(station string, known bool, now time.Time) bool {
	l.mu.Lock()
	defer l.mu.Unlock()
	if m := now.Unix() / 60; m != l.minute || l.station == nil {
		l.minute, l.station, l.unknown = m, map[string]int{}, 0
	}
	if !known {
		l.unknown++
		return l.unknown <= UnknownPerMinute
	}
	l.station[station]++
	return l.station[station] <= PerMinute
}

type counter struct {
	io.ReadCloser
	n int64
}

func (c *counter) Read(p []byte) (int, error) {
	n, err := c.ReadCloser.Read(p)
	c.n += int64(n)
	return n, err
}

// recorder keeps the status, and the body of a refusal.
type recorder struct {
	http.ResponseWriter
	status  int
	wrote   bool
	refusal bytes.Buffer
}

func (r *recorder) WriteHeader(status int) {
	if !r.wrote {
		r.status, r.wrote = status, true
	}
	r.ResponseWriter.WriteHeader(status)
}

func (r *recorder) Write(b []byte) (int, error) {
	r.wrote = true
	if room := maxRefusal - r.refusal.Len(); r.status >= 400 && room > 0 {
		r.refusal.Write(b[:min(len(b), room)])
	}
	return r.ResponseWriter.Write(b)
}

// Unwrap lets http.ResponseController reach the underlying writer.
func (r *recorder) Unwrap() http.ResponseWriter { return r.ResponseWriter }
