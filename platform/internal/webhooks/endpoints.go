package webhooks

import (
	"crypto/hmac"
	"crypto/rand"
	"crypto/sha256"
	"encoding/base64"
	"net/http"
	"net/url"
	"regexp"
	"slices"
	"strconv"
	"strings"
	"time"

	"github.com/openkaldera/kaldera/contracts/go/resname"
	"github.com/openkaldera/kaldera/platform/internal/api"
	"github.com/openkaldera/kaldera/platform/internal/apierr"
	"github.com/openkaldera/kaldera/platform/internal/docstore"
)

const (
	secretPrefix = "whsec_"
	// keepOldSecret is how long deliveries are also signed with the secret a new one replaced.
	keepOldSecret = 24 * time.Hour
	maxEndpoints  = 50
)

var volcanoID = regexp.MustCompile(`^[a-z0-9][a-z0-9-]{0,63}$`)

// Endpoint is an address that receives events.
type Endpoint struct {
	ID          string   `json:"id"`
	DisplayName string   `json:"display_name"`
	URL         string   `json:"url"`
	Types       []string `json:"types"`
	Volcanoes   []string `json:"volcanoes"`
	MinSeverity string   `json:"min_severity"`
	Note        string   `json:"note"`
	Active      bool     `json:"active"`
	// Stopped says why the service itself made it inactive.
	Stopped       string     `json:"stopped"`
	FailingSince  *time.Time `json:"failing_since"`
	LastSuccessAt *time.Time `json:"last_success_at"`
	LastError     string     `json:"last_error"`
	Version       int        `json:"version"`
	CreatedAt     time.Time  `json:"created_at"`
	CreatedBy     string     `json:"created_by"`
	UpdatedAt     time.Time  `json:"updated_at"`
	UpdatedBy     string     `json:"updated_by"`

	Secret    string     `json:"secret"`
	OldSecret string     `json:"old_secret"`
	OldUntil  *time.Time `json:"old_until"`
}

var kEndpoints = docstore.Kind{Table: "webhooks_endpoints"}

// endpointOut is an endpoint as the API shows it: without its secrets.
type endpointOut struct {
	Name          string     `json:"name"`
	ID            string     `json:"id"`
	DisplayName   string     `json:"display_name"`
	URL           string     `json:"url"`
	Types         []string   `json:"types"`
	Volcanoes     []string   `json:"volcanoes"`
	MinSeverity   string     `json:"min_severity"`
	Note          string     `json:"note"`
	Active        bool       `json:"active"`
	Stopped       string     `json:"stopped"`
	FailingSince  *time.Time `json:"failing_since"`
	LastSuccessAt *time.Time `json:"last_success_at"`
	LastError     string     `json:"last_error"`
	OldUntil      *time.Time `json:"old_secret_until"`
	Version       int        `json:"version"`
	CreatedAt     time.Time  `json:"created_at"`
	CreatedBy     string     `json:"created_by"`
	UpdatedAt     time.Time  `json:"updated_at"`
	UpdatedBy     string     `json:"updated_by"`
	// Secret is only in the answer that made it.
	Secret string `json:"secret,omitempty"`
}

func (e *Endpoint) out(now time.Time) endpointOut {
	o := endpointOut{Name: resname.MustBuild("webhook_endpoint", e.ID), ID: e.ID, DisplayName: e.DisplayName, URL: e.URL, Types: e.Types, Volcanoes: e.Volcanoes,
		MinSeverity: e.MinSeverity, Note: e.Note, Active: e.Active, Stopped: e.Stopped, FailingSince: e.FailingSince, LastSuccessAt: e.LastSuccessAt,
		LastError: e.LastError, Version: e.Version, CreatedAt: e.CreatedAt, CreatedBy: e.CreatedBy, UpdatedAt: e.UpdatedAt, UpdatedBy: e.UpdatedBy}
	if e.OldUntil != nil && e.OldUntil.After(now) {
		o.OldUntil = e.OldUntil
	}
	return o
}

func allEndpoints(t tx) []*Endpoint {
	var out []*Endpoint
	t.List(kEndpoints, docstore.Query{}, &out)
	slices.SortStableFunc(out, func(a, b *Endpoint) int { return strings.Compare(a.DisplayName, b.DisplayName) })
	return out
}

func mustEndpoint(t tx, id string) *Endpoint {
	e, ok := docstore.Get[Endpoint](t, kEndpoints, id)
	if !ok {
		api.NotFound("endpoint")
	}
	return e
}

func newSecret() string {
	b := make([]byte, 32)
	_, _ = rand.Read(b)
	return secretPrefix + base64.StdEncoding.EncodeToString(b)
}

// Sign is the webhook-signature of a body: version 1 of Standard Webhooks.
func Sign(secret, id string, at time.Time, body []byte) string {
	key, err := base64.StdEncoding.DecodeString(strings.TrimPrefix(secret, secretPrefix))
	if err != nil {
		return ""
	}
	m := hmac.New(sha256.New, key)
	m.Write([]byte(id + "." + strconv.FormatInt(at.Unix(), 10) + "."))
	m.Write(body)
	return "v1," + base64.StdEncoding.EncodeToString(m.Sum(nil))
}

// edit reads the fields of a request into the endpoint; those left out stay as they are.
func (s *Service) edit(b api.Object, e *Endpoint, created bool) {
	if created || b.Has("display_name") {
		e.DisplayName = *b.Text("display_name", 80, true)
	}
	if created || b.Has("url") {
		e.URL = s.checkURL(*b.Text("url", 500, true))
	}
	if created || b.Has("types") {
		e.Types = b.IDs("types", 50)
		if len(e.Types) == 0 {
			api.Required("types")
		}
		for _, p := range e.Types {
			prefix, wild := strings.CutSuffix(p, ".*")
			if !known(p) && !(wild && slices.ContainsFunc(eventTypes, func(t EventType) bool { return strings.HasPrefix(t.Type, prefix+".") })) {
				api.BadField("types", "%q is not an event type: GET /v1/event-types lists them", p)
			}
		}
	}
	if b.Has("volcanoes") {
		e.Volcanoes = b.IDs("volcanoes", 100)
		for _, v := range e.Volcanoes {
			if !volcanoID.MatchString(v) {
				api.BadField("volcanoes", "volcanoes must be a list of volcano ids")
			}
		}
	}
	if b.Has("min_severity") {
		e.MinSeverity = *b.OneOf("min_severity", append([]string{""}, severities...), true)
	}
	if note := b.Text("note", 1000, false); note != nil {
		e.Note = *note
	}
	if active := b.Bool("active", e.Active); active != e.Active || created {
		e.Active, e.Stopped, e.FailingSince = active, "", nil
	}
}

func (s *Service) checkURL(v string) string {
	u, err := url.Parse(v)
	switch {
	case err != nil || u.Hostname() == "" || (u.Scheme != "https" && u.Scheme != "http") || strings.ContainsAny(v, " \t\n"):
		api.BadField("url", "url must be a web address such as https://example.org/hook")
	case u.Scheme == "http" && len(s.Private) == 0:
		api.BadField("url", "url must use https")
	case u.User != nil:
		api.BadField("url", "url must not hold a user name or password")
	}
	u.Fragment = ""
	return u.String()
}

func (s *Service) endpointRoutes(mux *http.ServeMux) {
	s.handle(mux, "GET /v1/event-types", pRead, func(c *call) { c.Reply(200, map[string]any{"event_types": eventTypes}) })
	s.handle(mux, "GET /v1/endpoints", pRead, func(c *call) {
		out := []endpointOut{}
		c.read(func(t tx) {
			for _, e := range allEndpoints(t) {
				out = append(out, e.out(c.Now))
			}
		})
		c.Reply(200, map[string]any{"endpoints": out})
	})
	s.handle(mux, "GET /v1/endpoints/{id}", pRead, func(c *call) {
		var e *Endpoint
		c.read(func(t tx) { e = mustEndpoint(t, c.Path("id")) })
		c.Reply(200, e.out(c.Now))
	})
	s.handle(mux, "POST /v1/endpoints", pUpdate, func(c *call) {
		b, secret := c.Object(false), newSecret()
		e := &Endpoint{ID: api.NewID("we"), Active: true, Volcanoes: []string{}, Version: 1, CreatedAt: c.Now, CreatedBy: c.Actor, UpdatedAt: c.Now, UpdatedBy: c.Actor}
		s.edit(b, e, true)
		e.Secret = s.Sealer.Seal(secret, e.ID)
		c.write(func(t tx) {
			if len(allEndpoints(t)) >= maxEndpoints {
				api.Refuse(apierr.Conflict, "there are already %d endpoints, the most there can be", maxEndpoints)
			}
			t.Add(kEndpoints, e.ID, e)
		})
		o := e.out(c.Now)
		o.Secret = secret
		c.Audit("create", o.Name, "url_host", hostOf(e.URL))
		c.Reply(201, o)
	})
	s.handle(mux, "PATCH /v1/endpoints/{id}", pUpdate, func(c *call) {
		b := c.Object(false)
		was := b.Number("version", 1, 1e9, true)
		var e *Endpoint
		c.write(func(t tx) {
			e = mustEndpoint(t, c.Path("id"))
			if int(*was) != e.Version {
				api.Refuse(apierr.EditConflict, "someone else changed the endpoint; reload it")
			}
			s.edit(b, e, false)
			e.Version, e.UpdatedAt, e.UpdatedBy = e.Version+1, c.Now, c.Actor
			t.Put(kEndpoints, e.ID, e)
		})
		o := e.out(c.Now)
		c.Audit("update", o.Name, "url_host", hostOf(e.URL), "active", e.Active)
		c.Reply(200, o)
	})
	s.handle(mux, "DELETE /v1/endpoints/{id}", pUpdate, func(c *call) {
		c.write(func(t tx) {
			e := mustEndpoint(t, c.Path("id"))
			for {
				var list []*Delivery
				t.List(kDeliveries, docstore.Match("endpoint_id", e.ID).Top(500), &list)
				if len(list) == 0 {
					break
				}
				t.Del(kDeliveries, idsOf(list)...)
			}
			t.Del(kEndpoints, e.ID)
		})
		c.Audit("delete", resname.MustBuild("webhook_endpoint", c.Path("id")))
		c.W.WriteHeader(http.StatusNoContent)
	})
	s.handle(mux, "POST /v1/endpoints/{id}/rotate-secret", pUpdate, func(c *call) {
		secret, until := newSecret(), c.Now.Add(keepOldSecret)
		var e *Endpoint
		c.write(func(t tx) {
			e = mustEndpoint(t, c.Path("id"))
			e.OldSecret, e.OldUntil, e.Secret = e.Secret, &until, s.Sealer.Seal(secret, e.ID)
			e.Version, e.UpdatedAt, e.UpdatedBy = e.Version+1, c.Now, c.Actor
			t.Put(kEndpoints, e.ID, e)
		})
		o := e.out(c.Now)
		o.Secret = secret
		c.Audit("rotate_secret", o.Name)
		c.Reply(200, o)
	})
}

// hostOf is what the audit trail says of an address: its path and query may hold a key.
func hostOf(v string) string {
	u, err := url.Parse(v)
	if err != nil {
		return ""
	}
	return u.Host
}
