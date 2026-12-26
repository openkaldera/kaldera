// Package logging gives every Go program the platform's one log format, set out in
// docs/architecture/api-conventions.md. The Python services write the same through kaldera.service.process.
//
// Environment:
//
//	LOG_FORMAT   json (default), or text to read by eye
//	LOG_LEVEL    debug, info (default), warn, error
package logging

import (
	"io"
	"log/slog"
	"os"
	"strings"
	"time"
)

// Setup makes the default logger write to stderr, with the program's name on every line.
func Setup(service string) {
	slog.SetDefault(slog.New(Stderr()).With("service", service))
}

// Stderr is the handler Setup uses, for a program that wraps it.
func Stderr() slog.Handler {
	var level slog.Level
	if err := level.UnmarshalText([]byte(os.Getenv("LOG_LEVEL"))); err != nil {
		level = slog.LevelInfo
	}
	if strings.EqualFold(strings.TrimSpace(os.Getenv("LOG_FORMAT")), "text") {
		return slog.NewTextHandler(os.Stderr, &slog.HandlerOptions{Level: level, ReplaceAttr: field})
	}
	return JSON(os.Stderr, level)
}

// JSON writes one JSON object per line.
func JSON(w io.Writer, level slog.Leveler) slog.Handler {
	return slog.NewJSONHandler(w, &slog.HandlerOptions{Level: level, ReplaceAttr: field})
}

// Level is the name of a level: debug, info, warn or error.
func Level(l slog.Level) string {
	switch {
	case l >= slog.LevelError:
		return "error"
	case l >= slog.LevelWarn:
		return "warn"
	case l >= slog.LevelInfo:
		return "info"
	}
	return "debug"
}

func field(groups []string, a slog.Attr) slog.Attr {
	if len(groups) == 0 {
		switch a.Key {
		case slog.LevelKey:
			if l, ok := a.Value.Any().(slog.Level); ok {
				return slog.String(a.Key, Level(l))
			}
		case "err":
			a.Key = "error"
		}
	}
	switch a.Value.Kind() {
	case slog.KindTime:
		a.Value = slog.StringValue(a.Value.Time().UTC().Format(time.RFC3339Nano))
	case slog.KindDuration:
		a.Value = slog.StringValue(a.Value.Duration().String())
	}
	return a
}
