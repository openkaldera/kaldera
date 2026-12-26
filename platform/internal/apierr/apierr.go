// Package apierr is the one shape of a refused request, RFC 9457 Problem Details, and the codes it can carry. The codes
// are generated from contracts/errors.yaml, which says of each why it happens and what to do; a code that is not there
// does not compile.
package apierr

import (
	"encoding/json"
	"net/http"
	"strings"
)

// ContentType is the media type of a refusal.
const ContentType = "application/problem+json"

// typeBase and a code make the type of a problem. It names the kind of problem and need not open in a browser.
const typeBase = "https://openkaldera.org/errors/"

// Code is an entry of the catalogue.
type Code struct {
	name   string
	title  string
	status int
	retry  bool
}

func (c Code) String() string { return c.name }

// Status is the HTTP status the code is always sent with.
func (c Code) Status() int { return c.status }

// Retry reports whether the same request can succeed later with nothing changed.
func (c Code) Retry() bool { return c.retry }

// Problem is the body of every refusal.
type Problem struct {
	Type   string `json:"type"`
	Title  string `json:"title"`
	Status int    `json:"status"`
	// Detail says what is wrong, for people. Programs go by Code.
	Detail string `json:"detail"`
	Code   string `json:"code"`
	// RequestID finds the request in the logs; the same as the X-Request-Id header.
	RequestID string `json:"request_id"`
	// Field names the field or parameter at fault, when it is one.
	Field   string         `json:"field,omitempty"`
	Details map[string]any `json:"details,omitempty"`
}

// Write answers with code, its status and msg.
func Write(w http.ResponseWriter, code Code, msg string) {
	WriteProblem(w, code, Problem{Detail: msg})
}

// WriteProblem is Write for a refusal with a field or details. It fills in the rest.
func WriteProblem(w http.ResponseWriter, code Code, p Problem) {
	p.Type, p.Title, p.Status, p.Code = typeBase+code.name, code.title, code.status, code.name
	h := w.Header()
	p.RequestID = h.Get("X-Request-Id")
	h.Del("Content-Length")
	h.Set("Content-Type", ContentType)
	h.Set("X-Content-Type-Options", "nosniff")
	w.WriteHeader(code.status)
	_ = json.NewEncoder(w).Encode(p)
}

// Error is http.Error with the shared code of the status, for a refusal that needs no code of its own.
func Error(w http.ResponseWriter, msg string, status int) {
	Write(w, ForStatus(status), strings.TrimSpace(msg))
}

var byStatus = map[int]Code{
	http.StatusBadRequest:            InvalidRequest,
	http.StatusUnauthorized:          Unauthenticated,
	http.StatusForbidden:             PermissionDenied,
	http.StatusNotFound:              NotFound,
	http.StatusMethodNotAllowed:      MethodNotAllowed,
	http.StatusConflict:              Conflict,
	http.StatusGone:                  Gone,
	http.StatusPreconditionFailed:    VersionConflict,
	http.StatusRequestEntityTooLarge: BodyTooLarge,
	http.StatusUnsupportedMediaType:  UnsupportedMediaType,
	http.StatusUnprocessableEntity:   Unprocessable,
	http.StatusTooManyRequests:       TooManyRequests,
	http.StatusInternalServerError:   Internal,
	http.StatusNotImplemented:        NotImplemented,
	http.StatusBadGateway:            UpstreamFailed,
	http.StatusServiceUnavailable:    Unavailable,
	http.StatusGatewayTimeout:        UpstreamTimeout,
}

// ForStatus is the shared code of a status: Internal for one that has none.
func ForStatus(status int) Code {
	if c, ok := byStatus[status]; ok {
		return c
	}
	return Internal
}

// Named finds a code another service answered with.
func Named(name string) (Code, bool) {
	for _, c := range All {
		if c.name == name {
			return c, true
		}
	}
	return Code{}, false
}
