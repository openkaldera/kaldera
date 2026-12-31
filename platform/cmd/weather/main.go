// Command weather keeps the forecast wind by height, temperature and rain over each volcano of the registry, and what
// the weather stations measure.
//
//	weather                    serve (with the jobs that fetch forecasts and copy the stations' readings)
//	weather migrate up|status|check
//
//	WEATHER_ADDR                 default :8129
//	WEATHER_DATABASE_URL         required in production; without it, everything is kept in memory
//	WEATHER_MIGRATE              auto (default) or check
//	WEATHER_SOURCE_URL           an Open-Meteo API: https://api.open-meteo.com or a copy the observatory runs, or
//	                             file:///folder with one answer per volcano, <volcano>.json; empty fetches nothing
//	WEATHER_MODEL                the weather model to ask for; empty lets the source choose
//	WEATHER_API_KEY_FILE         the key of a paid plan, read on every use
//	WEATHER_FETCH_EVERY          default 3h, at least 15m
//	WEATHER_DATA_URL             the data API, for the weather stations' readings; empty reads no station
//	WEATHER_SIMULATE             true makes up the forecasts, two stations and their readings (refused in production)
//	WEATHER_REGISTRY_URL         the registry, for the volcanoes and their positions
//	WEATHER_SERVICE_TOKEN_FILE   the service's own token (service:weather), read on every use
//	TOKENS_FILE, SIGNING_PUBLIC_KEYS_FILE, AUTH_REVOCATIONS_URL
//	AUTHZ_URL, AUTHZ_STORE, AUTHZ_TOKEN_FILE, AUTHZ_APPS_URL, AUTHZ_APPS_TOKEN_FILE
package main

import (
	"context"
	"fmt"
	"log/slog"
	"net/http"
	"net/url"
	"os"
	"os/signal"
	"syscall"
	"time"

	"github.com/openkaldera/kaldera/platform/internal/auth"
	"github.com/openkaldera/kaldera/platform/internal/authz"
	"github.com/openkaldera/kaldera/platform/internal/observations"
	"github.com/openkaldera/kaldera/platform/internal/server"
	"github.com/openkaldera/kaldera/platform/internal/weather"
)

func main() {
	server.SetupLogging("weather")
	ctx := context.Background()
	dsn := os.Getenv("WEATHER_DATABASE_URL")
	if len(os.Args) > 1 {
		if os.Args[1] == "migrate" && len(os.Args) == 3 && dsn != "" {
			os.Exit(weather.MigrateCommand(ctx, dsn, os.Args[2], os.Stdout))
		}
		fmt.Fprintln(os.Stderr, "usage: WEATHER_DATABASE_URL=... weather [migrate up|status|check]")
		os.Exit(2)
	}
	prod := server.Production()
	if prod && dsn == "" {
		fail("WEATHER_DATABASE_URL is required in production")
	}
	must(server.RefuseDevSecret("WEATHER_DATABASE_URL", dsn))
	source, err := sourceFromEnv(prod)
	if err != nil {
		fail(err.Error())
	}
	every := 3 * time.Hour
	if v := os.Getenv("WEATHER_FETCH_EVERY"); v != "" {
		if every, err = time.ParseDuration(v); err != nil || every < 15*time.Minute {
			fail("WEATHER_FETCH_EVERY must be a duration of at least 15m")
		}
	}
	registry := os.Getenv("WEATHER_REGISTRY_URL")
	if source != nil && registry == "" {
		fail("WEATHER_REGISTRY_URL is required with a source: it places the volcanoes")
	}
	authStore, err := auth.FromEnv()
	must(err)
	az, err := authz.FromEnv()
	must(err)

	svc := &weather.Service{Auth: authStore, Authz: az, Source: source, Every: every,
		Volcanoes: weather.Registry(registry, os.Getenv("WEATHER_SERVICE_TOKEN_FILE"))}
	ready := []server.Check{{Name: "authz", Func: az.Ready}}
	if dsn != "" {
		pg, err := weather.OpenPG(ctx, dsn, os.Getenv("WEATHER_MIGRATE"))
		must(err)
		svc.Store = pg
		ready = append(ready, server.Check{Name: "postgres", Func: pg.Ping})
	} else {
		slog.Warn("weather: no WEATHER_DATABASE_URL; forecasts are kept in memory and lost on restart")
		svc.Store = weather.NewMemoryStore()
	}
	if _, simulated := source.(weather.Simulated); simulated {
		svc.Readings = weather.SimulatedReadings{}
		must(svc.SeedStations(ctx))
	} else if u := os.Getenv("WEATHER_DATA_URL"); u != "" {
		svc.Readings = &weather.Telemetry{Client: observations.Client{URL: u, TokenFile: os.Getenv("WEATHER_SERVICE_TOKEN_FILE")}}
	} else {
		slog.Warn("weather: no WEATHER_DATA_URL; no weather station is read")
	}
	if source == nil {
		slog.Warn("weather: no WEATHER_SOURCE_URL; no forecast is fetched")
	}
	jobs, stop := signal.NotifyContext(ctx, syscall.SIGINT, syscall.SIGTERM)
	defer stop()
	go svc.Run(jobs)
	go svc.RunStations(jobs)

	mux := http.NewServeMux()
	svc.Routes(mux)
	must(server.RunWith(server.Options{Name: "weather", Addr: server.Addr("WEATHER_ADDR", ":8129"), Ready: ready}, mux))
}

func sourceFromEnv(prod bool) (weather.Source, error) {
	model := os.Getenv("WEATHER_MODEL")
	if os.Getenv("WEATHER_SIMULATE") == "true" {
		if prod {
			return nil, fmt.Errorf("WEATHER_SIMULATE is refused in production")
		}
		slog.Warn("weather: simulating the weather")
		return weather.Simulated{}, nil
	}
	raw := os.Getenv("WEATHER_SOURCE_URL")
	if raw == "" {
		return nil, nil
	}
	u, err := url.Parse(raw)
	switch {
	case err == nil && u.Scheme == "file" && u.Host == "" && u.Path != "":
		return &weather.Files{Dir: u.Path, Model: model}, nil
	case err == nil && (u.Scheme == "https" || u.Scheme == "http") && u.Host != "":
		return &weather.OpenMeteo{URL: raw, Model: model, APIKeyFile: os.Getenv("WEATHER_API_KEY_FILE")}, nil
	}
	return nil, fmt.Errorf("WEATHER_SOURCE_URL must be an http(s) address or file:///folder")
}

func fail(msg string) {
	slog.Error(msg)
	os.Exit(2)
}

func must(err error) {
	if err != nil {
		slog.Error("weather", "err", err)
		os.Exit(1)
	}
}
