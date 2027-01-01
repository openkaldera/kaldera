// Package exercises rehearses a volcanic crisis on a copy of the platform kept for that: it feeds the copy's stations a
// made-up or recorded crisis, step by step, and measures how long the people on duty take to notice each sign and to
// decide. contracts/openapi/exercises.yaml is its contract.
package exercises

import (
	"context"
	"embed"
	"io"
	"net/http"
	"sync"
	"time"

	"github.com/openkaldera/kaldera/platform/internal/api"
	"github.com/openkaldera/kaldera/platform/internal/auth"
	"github.com/openkaldera/kaldera/platform/internal/authz"
	"github.com/openkaldera/kaldera/platform/internal/docstore"
)

const (
	pRead           = "exercises.runs.read"
	pNote           = "exercises.runs.note"
	pControl        = "exercises.runs.control"
	pScenarioRead   = "exercises.scenarios.read"
	pScenarioUpdate = "exercises.scenarios.update"
)

type (
	tx    = docstore.Tx
	Store = docstore.Store
	// Route is one operation, with the permission it needs.
	Route = api.Route
)

//go:embed migrations/*.sql
var migrationFiles embed.FS

var schema = docstore.Schema{Service: "exercises", Files: migrationFiles, MigrateLock: 0x65786530, WriteLock: 0x65786531}

func MigrateCommand(ctx context.Context, dsn, action string, out io.Writer) int {
	return schema.MigrateCommand(ctx, dsn, action, out)
}

func OpenPG(ctx context.Context, dsn, mode string) (*docstore.Postgres, error) {
	return schema.Open(ctx, dsn, mode)
}

func NewMemoryStore() Store { return docstore.NewMemory() }

type Service struct {
	Store    Store
	Auth     *auth.Store
	Authz    *authz.Authorizer
	Platform *Platform
	Now      func() time.Time

	routes []Route

	mu      sync.Mutex
	feed    FeedState
	sources map[string]SourceState

	standing   []string
	standingAt time.Time
}

// FeedState is how the signals of the copy's stations are getting on.
type FeedState struct {
	Streams int        `json:"streams"`
	SentTo  *time.Time `json:"sent_to"`
	Error   string     `json:"error"`
}

// SourceState is whether a service this one reads or writes answered when last asked.
type SourceState struct {
	ID         string     `json:"id"`
	Configured bool       `json:"configured"`
	Error      string     `json:"error"`
	At         *time.Time `json:"at"`
}

func (s *Service) now() time.Time { return api.Clock(s.Now) }

type call struct {
	*api.Call
	s *Service
}

func (c *call) read(fn func(t tx)) { docstore.Run(c.Ctx(), c.s.Store.Read, fn) }

func (c *call) write(fn func(t tx)) { docstore.Run(c.Ctx(), c.s.Store.Write, fn) }

func (s *Service) handle(mux *http.ServeMux, pattern, permission string, fn func(c *call)) {
	srv := api.Server{Name: "exercises", Title: "the exercises service", Auth: s.Auth, Authz: s.Authz, Now: s.Now}
	s.routes = append(s.routes, srv.Handle(mux, pattern, permission, func(c *api.Call) { fn(&call{Call: c, s: s}) }))
}

// Routes registers every operation of the contract.
func (s *Service) Routes(mux *http.ServeMux) []Route {
	s.routes = nil
	s.handle(mux, "GET /v1/status", pRead, func(c *call) {
		out := struct {
			Feed     FeedState     `json:"feed"`
			Sources  []SourceState `json:"sources"`
			Running  *string       `json:"running"`
			Standing []string      `json:"standing_alarms"`
		}{Sources: []SourceState{}, Standing: []string{}}
		s.mu.Lock()
		out.Feed = s.feed
		for _, id := range sourceIDs {
			st := s.sources[id]
			st.ID, st.Configured = id, s.Platform.has(id)
			out.Sources = append(out.Sources, st)
		}
		s.mu.Unlock()
		c.read(func(t tx) {
			if r := running(t); r != nil {
				out.Running = &r.ID
			}
		})
		if out.Running == nil {
			out.Standing = s.standingAlarms(c.Ctx())
		}
		c.Reply(200, out)
	})
	s.scenarioRoutes(mux)
	s.runRoutes(mux)
	return s.routes
}

// heard keeps whether a source answered.
func (s *Service) heard(id string, err error) {
	now := s.now()
	st := SourceState{At: &now}
	if err != nil {
		st.Error = err.Error()
	}
	s.mu.Lock()
	defer s.mu.Unlock()
	if s.sources == nil {
		s.sources = map[string]SourceState{}
	}
	s.sources[id] = st
}
