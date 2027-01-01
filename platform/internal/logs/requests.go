package logs

import (
	"cmp"
	"encoding/json"
	"errors"
	"net/http"
	"net/url"
	"slices"
	"strconv"
	"time"

	"github.com/openkaldera/kaldera/contracts/go/wire"
	"github.com/openkaldera/kaldera/platform/internal/agentlog"
	"github.com/openkaldera/kaldera/platform/internal/apierr"
	"github.com/openkaldera/kaldera/platform/internal/auth"
	"github.com/openkaldera/kaldera/platform/internal/authz"
)

// AgentRequest is one request a station's agent made, as the platform saw it. A refused one has Code and Error.
type AgentRequest struct {
	Time       string           `json:"time"`
	Service    string           `json:"service"`
	Method     string           `json:"method"`
	Path       string           `json:"path"`
	Status     int              `json:"status"`
	DurationMS int64            `json:"duration_ms"`
	BodyBytes  int64            `json:"body_bytes"`
	RequestID  string           `json:"request_id"`
	Caller     string           `json:"caller,omitempty"`
	Code       string           `json:"code,omitempty"`
	Error      string           `json:"error,omitempty"`
	Accepted   *int             `json:"accepted,omitempty"`
	Rejected   *int             `json:"rejected,omitempty"`
	Rejections []wire.Rejection `json:"rejections,omitempty"`
}

type agentRequestsOut struct {
	Requests  []AgentRequest `json:"requests"`
	Truncated bool           `json:"truncated"`
}

// agentRequestsQuery finds a station's lines among those of agentlog. A quote inside a JSON string is escaped, so text
// a station sent cannot match either filter; the services filter leaves out the lines stations push themselves.
func agentRequestsQuery(station string, problems bool) string {
	f := Filter{Services: agentlog.Services}
	if problems {
		f.Levels = []string{"warn"}
	}
	return f.Selector() + " |= " + strconv.Quote(`"msg":"`+agentlog.Message+`"`) + " |= " + strconv.Quote(`"station":"`+station+`"`)
}

func (s *Service) agentRequests(w http.ResponseWriter, r *http.Request) {
	tok, ok := s.Auth.Require(w, r, func(auth.Token) bool { return true })
	if !ok {
		return
	}
	station := r.URL.Query().Get("station")
	if !stationName.MatchString(station) {
		apierr.Error(w, "station is required", http.StatusBadRequest)
		return
	}
	allowed, err := s.Authz.CheckToken(r.Context(), tok, "logs.agentRequests.list", stationResource(station))
	if errors.Is(err, authz.ErrUnavailable) {
		apierr.Write(w, apierr.AuthorizationUnavailable, "authorization unavailable")
		return
	}
	if err != nil || !allowed {
		apierr.Error(w, "forbidden", http.StatusForbidden)
		return
	}
	a, ok := s.requestRange(w, r)
	if !ok {
		return
	}
	got, truncated, ok := readRequests(s, w, r, agentRequestsQuery(station, a.problems), a, func(l *agentLine, service, at string) bool {
		l.Time, l.Service = at, service
		return l.Station == station
	})
	if !ok {
		return
	}
	out := agentRequestsOut{Requests: make([]AgentRequest, len(got)), Truncated: truncated}
	for i, l := range got {
		out.Requests[i] = l.AgentRequest
	}
	writeJSON(w, out)
}

type agentLine struct {
	AgentRequest
	Station string `json:"station"`
}

type requestRange struct {
	start, end time.Time
	problems   bool
	limit      int
}

// requestRange reads the parameters both lists of requests take.
func (s *Service) requestRange(w http.ResponseWriter, r *http.Request) (requestRange, bool) {
	q := r.URL.Query()
	a := requestRange{limit: DefaultLimit}
	var err error
	if a.start, a.end, err = parseRange(url.Values{"start": q["start"], "end": q["end"]}, s.now()); err != nil {
		apierr.Error(w, err.Error(), http.StatusBadRequest)
		return a, false
	}
	outcome := cmp.Or(q.Get("outcome"), "all")
	if outcome != "all" && outcome != "problems" {
		apierr.Error(w, `outcome must be "all" or "problems"`, http.StatusBadRequest)
		return a, false
	}
	a.problems = outcome == "problems"
	if v := q.Get("limit"); v != "" {
		if a.limit, err = strconv.Atoi(v); err != nil || a.limit < 1 || a.limit > MaxLimit {
			apierr.Error(w, "limit must be between 1 and 1000", http.StatusBadRequest)
			return a, false
		}
	}
	return a, true
}

// readRequests reads lines of requests, newest first, keeping those that keep takes, and whether older ones remain.
func readRequests[T any](s *Service, w http.ResponseWriter, r *http.Request, query string, a requestRange, keep func(line *T, service, at string) bool) ([]T, bool, bool) {
	ctx, cancel := s.ctx(r)
	defer cancel()
	res, err := s.Loki.streams(ctx, query, a.start, a.end, a.limit, "backward")
	if err != nil {
		s.unavailable(w, r, err)
		return nil, false, false
	}
	type found struct {
		ts   int64
		line T
	}
	var all []found
	n := 0
	for _, st := range res {
		for _, v := range st.Values {
			n++
			ns, err := strconv.ParseInt(v[0], 10, 64)
			var line T
			if err != nil || json.Unmarshal([]byte(v[1]), &line) != nil || !keep(&line, st.Stream["service"], time.Unix(0, ns).UTC().Format(time.RFC3339Nano)) {
				continue
			}
			all = append(all, found{ns, line})
		}
	}
	slices.SortStableFunc(all, func(a, b found) int { return cmp.Compare(b.ts, a.ts) })
	out := make([]T, min(a.limit, len(all)))
	for i := range out {
		out[i] = all[i].line
	}
	return out, n >= a.limit, true
}
