package client

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net"
	"net/http"
	"net/url"
	"strings"
	"time"

	"github.com/openkaldera/kaldera/shared/problem"
)

// Error is a refusal by a service.
type Error struct {
	Status    int
	Code      string
	Detail    string
	RequestID string
}

func (e *Error) Error() string {
	s := e.Detail
	if s == "" {
		s = http.StatusText(e.Status)
	}
	if e.Code != "" {
		s += " (" + e.Code + ")"
	}
	if e.RequestID != "" {
		s += " [request " + e.RequestID + "]"
	}
	return s
}

// IsCode reports whether err is a service's refusal with this code.
func IsCode(err error, code string) bool {
	var e *Error
	return errors.As(err, &e) && e.Code == code
}

// Client calls one installation at the console's address, as the console does: <URL>/api/<service>/v1/….
type Client struct {
	URL       string
	Token     string
	UserAgent string
	// LogRequests asks the platform to log every request, for the console's page Requests.
	LogRequests bool
	// StepUp proves a second factor again and puts the fresh token in Token. Nil when nobody is there to ask.
	StepUp func(context.Context) error
}

// Request is one call. Body is asked for again when the call is repeated after a step-up.
type Request struct {
	Method      string
	Service     string
	Path        string
	Query       url.Values
	Header      map[string]string
	ContentType string
	Body        func() (io.ReadCloser, int64, error)
}

// JSON is a request body of v.
func JSON(v any) func() (io.ReadCloser, int64, error) {
	return func() (io.ReadCloser, int64, error) {
		b, err := json.Marshal(v)
		return io.NopCloser(bytes.NewReader(b)), int64(len(b)), err
	}
}

var transport = &http.Transport{
	Proxy:                 http.ProxyFromEnvironment,
	DialContext:           (&net.Dialer{Timeout: 15 * time.Second}).DialContext,
	TLSHandshakeTimeout:   15 * time.Second,
	ResponseHeaderTimeout: 5 * time.Minute,
	IdleConnTimeout:       90 * time.Second,
	ForceAttemptHTTP2:     true,
}

// A redirect is refused: following one could carry the token to another address.
var httpClient = &http.Client{Transport: transport, CheckRedirect: func(*http.Request, []*http.Request) error { return http.ErrUseLastResponse }}

// Do sends r and returns a successful response, whose body the caller closes.
func (c *Client) Do(ctx context.Context, r Request) (*http.Response, error) {
	resp, err := c.send(ctx, r)
	if IsCode(err, "mfa_required") && c.StepUp != nil {
		if err := c.StepUp(ctx); err != nil {
			return nil, err
		}
		return c.send(ctx, r)
	}
	return resp, err
}

func (c *Client) send(ctx context.Context, r Request) (*http.Response, error) {
	u := c.URL + "/api/" + r.Service + r.Path
	if len(r.Query) > 0 {
		sep := "?"
		if strings.Contains(u, "?") {
			sep = "&"
		}
		u += sep + r.Query.Encode()
	}
	var body io.ReadCloser
	var size int64
	if r.Body != nil {
		var err error
		if body, size, err = r.Body(); err != nil {
			return nil, err
		}
	}
	req, err := http.NewRequestWithContext(ctx, r.Method, u, nil)
	if err != nil {
		if body != nil {
			body.Close()
		}
		return nil, err
	}
	if body != nil {
		req.Body, req.ContentLength = body, size
		if size == 0 {
			body.Close()
			req.Body = http.NoBody
		}
		ct := r.ContentType
		if ct == "" {
			ct = "application/json"
		}
		req.Header.Set("Content-Type", ct)
	}
	if c.Token != "" {
		req.Header.Set("Authorization", "Bearer "+c.Token)
	}
	req.Header.Set("User-Agent", c.UserAgent)
	if c.LogRequests {
		req.Header.Set("X-Log-Request", "1")
	}
	for k, v := range r.Header {
		req.Header.Set(k, v)
	}
	resp, err := httpClient.Do(req)
	if err != nil {
		if ctx.Err() != nil {
			return nil, ctx.Err()
		}
		return nil, fmt.Errorf("could not reach %s: %w", c.URL, err)
	}
	page := strings.HasPrefix(resp.Header.Get("Content-Type"), "text/html")
	if resp.StatusCode < 300 && !page {
		return resp, nil
	}
	defer resp.Body.Close()
	if resp.StatusCode < 300 {
		return nil, fmt.Errorf("%s answered with a web page, not the API; check the address", c.URL)
	}
	if resp.StatusCode < 400 {
		return nil, fmt.Errorf("%s answered with a redirect to %q; sign in at the address the console really has", c.URL, resp.Header.Get("Location"))
	}
	b, _ := io.ReadAll(io.LimitReader(resp.Body, 1<<20))
	var p struct {
		Code      string `json:"code"`
		RequestID string `json:"request_id"`
	}
	_ = json.Unmarshal(b, &p)
	return nil, &Error{Status: resp.StatusCode, Code: p.Code, Detail: problem.Text(b), RequestID: p.RequestID}
}

// Call sends r and returns the body of the answer.
func (c *Client) Call(ctx context.Context, r Request) ([]byte, error) {
	resp, err := c.Do(ctx, r)
	if err != nil {
		return nil, err
	}
	defer resp.Body.Close()
	return io.ReadAll(resp.Body)
}

// CleanURL checks the console's address and returns it without a trailing slash. A token over plain HTTP can be read
// on the way, so only this computer's own addresses may use it unless allowHTTP is set.
func CleanURL(raw string, allowHTTP bool) (string, error) {
	if !strings.Contains(raw, "://") {
		raw = "https://" + raw
	}
	u, err := url.Parse(raw)
	if err != nil || u.Host == "" || u.User != nil || u.RawQuery != "" || u.Fragment != "" {
		return "", fmt.Errorf("%q is not the address of a console, such as https://kaldera.example.org", raw)
	}
	u.Scheme, u.Host = strings.ToLower(u.Scheme), strings.ToLower(u.Host)
	switch {
	case u.Scheme == "https":
	case u.Scheme != "http":
		return "", fmt.Errorf("%q must start with https://", raw)
	case !allowHTTP && !isLoopback(u.Hostname()):
		return "", fmt.Errorf("%s is not encrypted, so others on the network could take your sign-in; use https://, or add --allow-http if you accept that", raw)
	}
	return u.Scheme + "://" + u.Host + strings.TrimRight(u.Path, "/"), nil
}

func isLoopback(host string) bool {
	ip := net.ParseIP(host)
	return host == "localhost" || (ip != nil && ip.IsLoopback())
}
