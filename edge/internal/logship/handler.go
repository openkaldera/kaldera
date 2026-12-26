package logship

import (
	"bytes"
	"context"
	"log/slog"

	"github.com/openkaldera/kaldera/shared/logging"
)

// Handler sends the agent's own records to the shipper as JSON lines, besides handing them to base unchanged.
// Records below base's level are still built when the shipper wants them, during full logs at debug.
func (s *Shipper) Handler(base slog.Handler) slog.Handler {
	w := &agentLines{s: s}
	return &tee{base: base, ship: logging.JSON(w, slog.LevelDebug), s: s}
}

type tee struct {
	base, ship slog.Handler
	s          *Shipper
}

func (t *tee) Enabled(ctx context.Context, l slog.Level) bool {
	return t.base.Enabled(ctx, l) || t.s.Wants(logging.Level(l))
}

func (t *tee) Handle(ctx context.Context, r slog.Record) error {
	var err error
	if t.base.Enabled(ctx, r.Level) {
		err = t.base.Handle(ctx, r)
	}
	if t.s.Wants(logging.Level(r.Level)) {
		_ = t.ship.Handle(ctx, r)
	}
	return err
}

func (t *tee) WithAttrs(as []slog.Attr) slog.Handler {
	return &tee{base: t.base.WithAttrs(as), ship: t.ship.WithAttrs(as), s: t.s}
}

func (t *tee) WithGroup(name string) slog.Handler {
	return &tee{base: t.base.WithGroup(name), ship: t.ship.WithGroup(name), s: t.s}
}

// agentLines receives one formatted record per Write from the JSON handler.
type agentLines struct{ s *Shipper }

func (a *agentLines) Write(b []byte) (int, error) {
	line := string(bytes.TrimRight(b, "\n"))
	level, ok := lineLevel(line)
	if !ok {
		level = Info
	}
	a.s.Add("agent", level, line)
	return len(b), nil
}
