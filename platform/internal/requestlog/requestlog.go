// Package requestlog writes one line about a request from a person or a program, so that whoever builds the program sees
// what the platform made of it: always when a program's request was refused, and otherwise only when the caller asked with
// X-Log-Request. A station agent's requests have their own lines (package agentlog). No line holds a token, a value of
// the query or any of the body.
package requestlog

import (
	"bytes"
	"context"
	"encoding/json"
	"io"
	"log/slog"
	"net/http"
	"slices"
	"strings"
	"sync"
	"time"

	"github.com/openkaldera/kaldera/contracts/go/wire"
)

const (
	// Message is the line's msg, by which the logs service finds these lines.
	Message = "api request"

	// PerMinute bounds the lines of one caller in each replica, and UnknownPerMinute those of callers without a valid
	// token together.
	PerMinute        = 300
	UnknownPerMinute = 120

	maxRefusal = 8 << 10
)

type ctxKey struct{}

// Entry is one request being served.
type Entry struct {
	mu          sync.Mutex
	caller, via string
	asked       bool
	body        int64
	refusal     bytes.Buffer
	start       time.Time
}

// Caller names the verified caller of the request, and the app that acts for them. The auth package calls it.
func Caller(ctx context.Context, principal, via string) {
	if e, _ := ctx.Value(ctxKey{}).(*Entry); e != nil {
		e.mu.Lock()
		e.caller, e.via = principal, via
		e.mu.Unlock()
	}
}

// Watch follows a request.
func Watch(r *http.Request) (*http.Request, *Entry) {
	e := &Entry{asked: r.Header.Get(wire.LogRequestHeader) != "", start: time.Now()}
	r = r.WithContext(context.WithValue(r.Context(), ctxKey{}, e))
	if r.Body != nil && r.Body != http.NoBody {
		r.Body = &counter{r.Body, e}
	}
	return r, e
}

type counter struct {
	io.ReadCloser
	e *Entry
}

func (c *counter) Read(p []byte) (int, error) {
	n, err := c.ReadCloser.Read(p)
	c.e.mu.Lock()
	c.e.body += int64(n)
	c.e.mu.Unlock()
	return n, err
}

// Refusal keeps the start of a refusal's body, for its code and its words.
func (e *Entry) Refusal(b []byte) {
	if room := maxRefusal - e.refusal.Len(); room > 0 {
		e.refusal.Write(b[:min(room, len(b))])
	}
}

// Done writes the line, when the request is to have one.
func (e *Entry) Done(r *http.Request, id string, status int) {
	e.mu.Lock()
	defer e.mu.Unlock()
	kind, _, _ := strings.Cut(e.caller, ":")
	refused := status >= 400
	program := kind == "service" || e.via != ""
	if kind == "device" || (!e.asked && !(refused && program)) || !lines.allow(e.caller, time.Now()) {
		return
	}
	level := slog.LevelInfo
	if refused {
		level = slog.LevelWarn
	}
	attrs := []slog.Attr{slog.String("request_id", id), slog.String("method", r.Method), slog.String("path", r.URL.Path), slog.Int("status", status),
		slog.Int64("duration_ms", time.Since(e.start).Milliseconds()), slog.Int64("body_bytes", e.body)}
	if names := queryNames(r); len(names) > 0 {
		attrs = append(attrs, slog.Any("query", names))
	}
	if e.caller != "" {
		attrs = append(attrs, slog.String("caller", e.caller))
	}
	if e.via != "" {
		attrs = append(attrs, slog.String("via", e.via))
	}
	if refused {
		var p struct{ Code, Detail, Field string }
		if json.Unmarshal(e.refusal.Bytes(), &p) == nil {
			attrs = append(attrs, slog.String("code", p.Code), slog.String("error", p.Detail))
			if p.Field != "" {
				attrs = append(attrs, slog.String("field", p.Field))
			}
		}
	}
	slog.LogAttrs(r.Context(), level, Message, attrs...)
}

func queryNames(r *http.Request) []string {
	q := r.URL.Query()
	out := make([]string, 0, len(q))
	for k := range q {
		if len(k) <= 64 {
			out = append(out, k)
		}
	}
	slices.Sort(out)
	return out[:min(len(out), 30)]
}

var lines limiter

// limiter counts lines in the current minute.
type limiter struct {
	mu     sync.Mutex
	minute int64
	count  map[string]int
}

func (l *limiter) allow(caller string, now time.Time) bool {
	l.mu.Lock()
	defer l.mu.Unlock()
	if m := now.Unix() / 60; m != l.minute || l.count == nil {
		l.minute, l.count = m, map[string]int{}
	}
	l.count[caller]++
	most := PerMinute
	if caller == "" {
		most = UnknownPerMinute
	}
	return l.count[caller] <= most
}
