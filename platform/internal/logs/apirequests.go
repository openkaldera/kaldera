package logs

import (
	"cmp"
	"errors"
	"net/http"
	"regexp"
	"strconv"
	"strings"

	"github.com/openkaldera/kaldera/contracts/go/resname"
	"github.com/openkaldera/kaldera/platform/internal/apierr"
	"github.com/openkaldera/kaldera/platform/internal/auth"
	"github.com/openkaldera/kaldera/platform/internal/authz"
	"github.com/openkaldera/kaldera/platform/internal/requestlog"
)

// APIRequest is one request of a person or a program, as the service that took it saw it.
type APIRequest struct {
	Time       string   `json:"time"`
	Service    string   `json:"service"`
	Method     string   `json:"method"`
	Path       string   `json:"path"`
	Query      []string `json:"query,omitempty"`
	Status     int      `json:"status"`
	DurationMS int64    `json:"duration_ms"`
	BodyBytes  int64    `json:"body_bytes"`
	RequestID  string   `json:"request_id"`
	Caller     string   `json:"caller,omitempty"`
	Via        string   `json:"via,omitempty"`
	Code       string   `json:"code,omitempty"`
	Error      string   `json:"error,omitempty"`
	Field      string   `json:"field,omitempty"`
}

var (
	callerName    = regexp.MustCompile(`^(user|service):[^\s"\\` + "`" + `]{1,254}$`)
	requestIDForm = regexp.MustCompile(`^[A-Za-z0-9._-]{1,128}$`)
)

const everyone = "*"

// apiRequestsQuery finds the lines of requestlog. Lines that stations push carry a station label and are left out, so a
// station cannot make up a request.
func apiRequestsQuery(caller, service, id string, problems bool) string {
	f := Filter{}
	if service != "" {
		f.Services = []string{service}
	}
	if problems {
		f.Levels = []string{"warn"}
	}
	q := strings.TrimSuffix(f.Selector(), "}") + `, station=""} |= ` + strconv.Quote(`"msg":"`+requestlog.Message+`"`)
	if caller != everyone {
		q += " |= " + strconv.Quote(`"caller":"`+caller+`"`)
	}
	if id != "" {
		q += " |= " + strconv.Quote(`"request_id":"`+id+`"`)
	}
	return q
}

func (s *Service) apiRequests(w http.ResponseWriter, r *http.Request) {
	tok, ok := s.Auth.Require(w, r, func(auth.Token) bool { return true })
	if !ok {
		return
	}
	q := r.URL.Query()
	caller, service, id := cmp.Or(q.Get("caller"), tok.Principal), q.Get("service"), q.Get("request_id")
	switch {
	case caller != everyone && !callerName.MatchString(caller):
		apierr.Error(w, "caller must be user:<email>, service:<name> or *", http.StatusBadRequest)
		return
	case service != "" && !serviceName.MatchString(service):
		apierr.Error(w, "service is not a service's name", http.StatusBadRequest)
		return
	case id != "" && !requestIDForm.MatchString(id):
		apierr.Error(w, "request_id is not a request's id", http.StatusBadRequest)
		return
	}
	if caller != tok.Principal {
		allowed, err := s.Authz.CheckToken(r.Context(), tok, "logs.lines.read", resname.Platform)
		if errors.Is(err, authz.ErrUnavailable) {
			apierr.Write(w, apierr.AuthorizationUnavailable, "authorization unavailable")
			return
		}
		if err != nil || !allowed {
			apierr.Error(w, "forbidden: only your own requests without logs.lines.read", http.StatusForbidden)
			return
		}
	}
	a, ok := s.requestRange(w, r)
	if !ok {
		return
	}
	got, truncated, ok := readRequests(s, w, r, apiRequestsQuery(caller, service, id, a.problems), a, func(l *APIRequest, service, at string) bool {
		l.Time, l.Service = at, service
		return caller == everyone || l.Caller == caller
	})
	if !ok {
		return
	}
	writeJSON(w, map[string]any{"requests": got, "truncated": truncated})
}
