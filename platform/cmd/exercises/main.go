// Command exercises rehearses volcanic crises on an exercise copy of the platform: it makes the copy's signals, plays a
// scenario step by step, and measures how long the team takes. It refuses to run on a platform that is not one.
//
//	exercises                   serve (with the signals, the running exercise and its judging)
//	exercises migrate up|status|check
//
//	KALDERA_EXERCISE            must be true, as on every other service of the copy
//	EXERCISES_ADDR              default :8133
//	EXERCISES_DATABASE_URL      required in production; without it, everything is kept in memory
//	EXERCISES_MIGRATE           auto (default) or check
//	EXERCISES_TOKEN_FILE        the service's own token (service:exercises), read on every use
//	EXERCISES_REGISTRY_URL      the volcanoes and the stream inventory; required
//	EXERCISES_INGEST_URL        takes the signals; required
//	EXERCISES_FDSNWS_URL        the archive, for recorded signals
//	EXERCISES_ALARMS_URL, EXERCISES_EVENTS_URL, EXERCISES_AVIATION_URL, EXERCISES_BROADCAST_URL
//	                            where the team's decisions are read
//	EXERCISES_OBSLOG_URL, EXERCISES_GAS_URL
//	                            take what observers and gas instruments report
//	TOKENS_FILE, SIGNING_PUBLIC_KEYS_FILE, AUTH_REVOCATIONS_URL
//	AUTHZ_URL, AUTHZ_STORE, AUTHZ_TOKEN_FILE, AUTHZ_APPS_URL, AUTHZ_APPS_TOKEN_FILE
//
// Run one replica: two would send every signal twice.
package main

import (
	"context"
	"fmt"
	"log/slog"
	"net/http"
	"os"
	"os/signal"
	"strings"
	"sync"
	"syscall"

	"github.com/openkaldera/kaldera/platform/internal/auth"
	"github.com/openkaldera/kaldera/platform/internal/authz"
	"github.com/openkaldera/kaldera/platform/internal/exercises"
	"github.com/openkaldera/kaldera/platform/internal/server"
)

func main() {
	server.SetupLogging("exercises")
	ctx := context.Background()
	dsn := os.Getenv("EXERCISES_DATABASE_URL")
	if len(os.Args) > 1 {
		if os.Args[1] == "migrate" && len(os.Args) == 3 && dsn != "" {
			os.Exit(exercises.MigrateCommand(ctx, dsn, os.Args[2], os.Stdout))
		}
		fmt.Fprintln(os.Stderr, "usage: EXERCISES_DATABASE_URL=... exercises [migrate up|status|check]")
		os.Exit(2)
	}
	if !server.Exercise() {
		fail("exercises runs only on an exercise copy of the platform: KALDERA_EXERCISE is not true")
	}
	if server.Production() && dsn == "" {
		fail("EXERCISES_DATABASE_URL is required in production")
	}
	must(server.RefuseDevSecret("EXERCISES_DATABASE_URL", dsn))
	authStore, err := auth.FromEnv()
	must(err)
	az, err := authz.FromEnv()
	must(err)
	urls := map[string]string{}
	for _, id := range exercises.Sources() {
		urls[id] = os.Getenv("EXERCISES_" + strings.ToUpper(id) + "_URL")
	}
	if urls["registry"] == "" || urls["ingest"] == "" {
		fail("EXERCISES_REGISTRY_URL and EXERCISES_INGEST_URL are required")
	}
	svc := &exercises.Service{Auth: authStore, Authz: az, Platform: &exercises.Platform{URLs: urls, TokenFile: os.Getenv("EXERCISES_TOKEN_FILE")}}
	ready := []server.Check{{Name: "authz", Func: az.Ready}}
	if dsn != "" {
		pg, err := exercises.OpenPG(ctx, dsn, os.Getenv("EXERCISES_MIGRATE"))
		must(err)
		defer pg.Close()
		svc.Store = pg
		ready = append(ready, server.Check{Name: "postgres", Func: pg.Ping})
	} else {
		slog.Warn("exercises: no EXERCISES_DATABASE_URL; exercises are kept in memory and lost on restart")
		svc.Store = exercises.NewMemoryStore()
	}
	mux := http.NewServeMux()
	svc.Routes(mux)

	jobs, stop := signal.NotifyContext(ctx, syscall.SIGINT, syscall.SIGTERM)
	defer stop()
	var wg sync.WaitGroup
	wg.Go(func() { svc.Feed(jobs) })
	wg.Go(func() { svc.Play(jobs) })
	err = server.RunWith(server.Options{Name: "exercises", Addr: server.Addr("EXERCISES_ADDR", ":8133"), Ready: ready}, mux)
	stop()
	wg.Wait()
	must(err)
}

func fail(msg string) {
	slog.Error(msg)
	os.Exit(2)
}

func must(err error) {
	if err != nil {
		slog.Error("exercises", "err", err)
		os.Exit(1)
	}
}
