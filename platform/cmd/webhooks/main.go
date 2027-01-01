// Command webhooks sends alarms, catalogue events and published assessments to the addresses administrators register,
// signed and tried again until they are taken.
//
//	webhooks                    serve (with the deliveries, the alarm reader and the Kafka consumers)
//	webhooks migrate up|status|check
//
//	WEBHOOKS_ADDR               default :8132
//	WEBHOOKS_DATABASE_URL       required in production; without it, everything is kept in memory
//	WEBHOOKS_MIGRATE            auto (default) or check
//	WEBHOOKS_SECRETS_KEY_FILE   32 bytes (raw, hex or base64) that seal the endpoints' secrets; required with a database
//	WEBHOOKS_PRIVATE_NETWORKS   internal networks endpoints may be in, as CIDRs with commas between; by default none.
//	                            Plain http is taken only there
//	WEBHOOKS_ALARMS_URL         the alarms service; without it no alarms are sent
//	WEBHOOKS_ALARMS_EVERY       how often alarms are read; default 10s
//	WEBHOOKS_TOKEN_FILE         the service's own token (service:webhooks), read on every use
//	WEBHOOKS_REGION             this region's ID, in the events made here; default dev
//	KAFKA_BROKERS               follow event.catalog.v1 and assessment.v1 (KAFKA_TLS_* as in kafkaconn)
//	WEBHOOKS_KAFKA_GROUP        the consumer group; default webhooks
//	TOKENS_FILE, SIGNING_PUBLIC_KEYS_FILE, AUTH_REVOCATIONS_URL
//	AUTHZ_URL, AUTHZ_STORE, AUTHZ_TOKEN_FILE, AUTHZ_APPS_URL, AUTHZ_APPS_TOKEN_FILE
package main

import (
	"context"
	"crypto/rand"
	"fmt"
	"log/slog"
	"net/http"
	"net/netip"
	"os"
	"os/signal"
	"strings"
	"sync"
	"syscall"
	"time"

	"github.com/openkaldera/kaldera/platform/internal/auth"
	"github.com/openkaldera/kaldera/platform/internal/authz"
	"github.com/openkaldera/kaldera/platform/internal/seal"
	"github.com/openkaldera/kaldera/platform/internal/server"
	"github.com/openkaldera/kaldera/platform/internal/webhooks"
)

func main() {
	server.SetupLogging("webhooks")
	ctx := context.Background()
	dsn := os.Getenv("WEBHOOKS_DATABASE_URL")
	if len(os.Args) > 1 {
		if os.Args[1] == "migrate" && len(os.Args) == 3 && dsn != "" {
			os.Exit(webhooks.MigrateCommand(ctx, dsn, os.Args[2], os.Stdout))
		}
		fmt.Fprintln(os.Stderr, "usage: WEBHOOKS_DATABASE_URL=... webhooks [migrate up|status|check]")
		os.Exit(2)
	}
	if server.Production() && dsn == "" {
		fail("WEBHOOKS_DATABASE_URL is required in production")
	}
	must(server.RefuseDevSecret("WEBHOOKS_DATABASE_URL", dsn))
	authStore, err := auth.FromEnv()
	must(err)
	az, err := authz.FromEnv()
	must(err)
	svc := &webhooks.Service{Auth: authStore, Authz: az, Region: server.Addr("WEBHOOKS_REGION", "dev"), Exercise: server.Exercise()}
	for _, v := range strings.Split(os.Getenv("WEBHOOKS_PRIVATE_NETWORKS"), ",") {
		if v = strings.TrimSpace(v); v == "" {
			continue
		}
		p, err := netip.ParsePrefix(v)
		if err != nil {
			fail("WEBHOOKS_PRIVATE_NETWORKS: " + v + " is not a network such as 10.20.0.0/16")
		}
		svc.Private = append(svc.Private, p)
	}
	ready := []server.Check{{Name: "authz", Func: az.Ready}}
	key := make([]byte, 32)
	if f := os.Getenv("WEBHOOKS_SECRETS_KEY_FILE"); f != "" {
		key, err = os.ReadFile(f)
		must(err)
	} else if dsn != "" {
		fail("WEBHOOKS_SECRETS_KEY_FILE is required with a database")
	} else {
		_, _ = rand.Read(key)
	}
	svc.Sealer, err = seal.New(key)
	must(err)
	if dsn != "" {
		pg, err := webhooks.OpenPG(ctx, dsn, os.Getenv("WEBHOOKS_MIGRATE"))
		must(err)
		defer pg.Close()
		svc.Store = pg
		ready = append(ready, server.Check{Name: "postgres", Func: pg.Ping})
	} else {
		slog.Warn("webhooks: no WEBHOOKS_DATABASE_URL; endpoints and deliveries are kept in memory and lost on restart")
		svc.Store = webhooks.NewMemoryStore()
	}
	mux := http.NewServeMux()
	svc.Routes(mux)

	jobs, stop := signal.NotifyContext(ctx, syscall.SIGINT, syscall.SIGTERM)
	defer stop()
	var wg sync.WaitGroup
	wg.Go(func() { svc.Run(jobs) })
	if u := os.Getenv("WEBHOOKS_ALARMS_URL"); u != "" {
		every := 10 * time.Second
		if v := os.Getenv("WEBHOOKS_ALARMS_EVERY"); v != "" {
			if every, err = time.ParseDuration(v); err != nil || every < time.Second {
				fail("WEBHOOKS_ALARMS_EVERY must be a duration of at least 1s")
			}
		}
		svc.Alarms = &webhooks.AlarmSource{URL: u, TokenFile: os.Getenv("WEBHOOKS_TOKEN_FILE")}
		go svc.WatchAlarms(jobs, every)
	} else {
		slog.Warn("webhooks: no WEBHOOKS_ALARMS_URL; no alarms are sent")
	}
	if brokers := os.Getenv("KAFKA_BROKERS"); brokers != "" {
		go consume(jobs, svc, strings.Split(brokers, ","), server.Addr("WEBHOOKS_KAFKA_GROUP", "webhooks"))
	} else {
		slog.Warn("webhooks: no KAFKA_BROKERS; no catalogue events or assessments are sent")
	}
	err = server.RunWith(server.Options{Name: "webhooks", Addr: server.Addr("WEBHOOKS_ADDR", ":8132"), Ready: ready}, mux)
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
		slog.Error("webhooks", "err", err)
		os.Exit(1)
	}
}
