// Package webhooks sends what happens on the platform (alarms, the main catalogue's events, published assessments) to
// addresses an administrator registers. A delivery is a CloudEvent, signed as Standard Webhooks describes, and is tried
// again for about two days. contracts/openapi/webhooks.yaml is its contract.
package webhooks

import (
	"context"
	"embed"
	"io"
	"net/http"
	"net/netip"
	"time"

	"github.com/openkaldera/kaldera/platform/internal/api"
	"github.com/openkaldera/kaldera/platform/internal/auth"
	"github.com/openkaldera/kaldera/platform/internal/authz"
	"github.com/openkaldera/kaldera/platform/internal/docstore"
	"github.com/openkaldera/kaldera/platform/internal/seal"
)

const (
	pRead   = "webhooks.endpoints.read"
	pUpdate = "webhooks.endpoints.update"
	pSend   = "webhooks.deliveries.send"
)

type (
	tx    = docstore.Tx
	Store = docstore.Store
	// Route is one operation, with the permission it needs.
	Route = api.Route
)

//go:embed migrations/*.sql
var migrationFiles embed.FS

var schema = docstore.Schema{Service: "webhooks", Files: migrationFiles, MigrateLock: 0x77686b30, WriteLock: 0x77686b31}

func MigrateCommand(ctx context.Context, dsn, action string, out io.Writer) int {
	return schema.MigrateCommand(ctx, dsn, action, out)
}

func OpenPG(ctx context.Context, dsn, mode string) (*docstore.Postgres, error) {
	return schema.Open(ctx, dsn, mode)
}

func NewMemoryStore() Store { return docstore.NewMemory() }

type Service struct {
	Store Store
	Auth  *auth.Store
	Authz *authz.Authorizer
	// Sealer encrypts the secrets deliveries are signed with.
	Sealer *seal.Sealer
	// Private are the internal networks an endpoint may be in. Any other address must be public and use https.
	Private []netip.Prefix
	// Alarms are read from the alarms service; nil sends none.
	Alarms *AlarmSource
	// Region goes into the events made here.
	Region string
	// Exercise cancels every delivery, on a copy of the platform kept for rehearsals.
	Exercise bool
	Now      func() time.Time

	wake   chan struct{}
	routes []Route
}

func (s *Service) now() time.Time { return api.Clock(s.Now) }

type call struct {
	*api.Call
	s *Service
}

func (c *call) read(fn func(t tx)) { docstore.Run(c.Ctx(), c.s.Store.Read, fn) }

func (c *call) write(fn func(t tx)) { docstore.Run(c.Ctx(), c.s.Store.Write, fn) }

func (s *Service) handle(mux *http.ServeMux, pattern, permission string, fn func(c *call)) {
	srv := api.Server{Name: "webhooks", Title: "the webhooks service", Auth: s.Auth, Authz: s.Authz, Now: s.Now}
	s.routes = append(s.routes, srv.Handle(mux, pattern, permission, func(c *api.Call) { fn(&call{Call: c, s: s}) }))
}

// Routes registers every operation of the contract.
func (s *Service) Routes(mux *http.ServeMux) []Route {
	s.routes = nil
	if s.wake == nil {
		s.wake = make(chan struct{}, 1)
	}
	s.endpointRoutes(mux)
	s.deliveryRoutes(mux)
	return s.routes
}

func (s *Service) nudge() {
	select {
	case s.wake <- struct{}{}:
	default:
	}
}
