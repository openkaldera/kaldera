package client

import (
	"context"
	"crypto/rand"
	"crypto/sha256"
	"crypto/subtle"
	"encoding/base64"
	"encoding/json"
	"errors"
	"net"
	"net/http"
	"net/url"
	"strconv"
	"time"
)

// ErrRefused is the person choosing Refuse in the console.
var ErrRefused = errors.New("the sign-in was refused in the console")

// Login is one sign-in under way: an authorization code with PKCE (RFC 7636, RFC 8252).
type Login struct {
	URL       string
	UserAgent string
	verifier  string
	state     string
	listener  net.Listener
}

func secret() string {
	var b [32]byte
	_, _ = rand.Read(b[:])
	return base64.RawURLEncoding.EncodeToString(b[:])
}

// NewLogin prepares a sign-in. With listen, the browser on this computer brings the code; otherwise it is pasted.
func NewLogin(url, userAgent string, listen bool) (*Login, error) {
	l := &Login{URL: url, UserAgent: userAgent, verifier: secret(), state: secret()}
	if listen {
		var err error
		if l.listener, err = net.Listen("tcp4", "127.0.0.1:0"); err != nil {
			return nil, err
		}
	}
	return l, nil
}

// Page is the console's page where the person approves.
func (l *Login) Page() string {
	sum := sha256.Sum256([]byte(l.verifier))
	q := url.Values{"challenge": {base64.RawURLEncoding.EncodeToString(sum[:])}, "state": {l.state}}
	if l.listener != nil {
		q.Set("port", strconv.Itoa(l.listener.Addr().(*net.TCPAddr).Port))
	}
	return l.URL + "/cli?" + q.Encode()
}

// Wait returns the code the browser brings.
func (l *Login) Wait(ctx context.Context) (string, error) {
	type answer struct {
		code string
		err  error
	}
	got := make(chan answer, 1)
	mux := http.NewServeMux()
	mux.HandleFunc("GET /callback", func(w http.ResponseWriter, r *http.Request) {
		q := r.URL.Query()
		if subtle.ConstantTimeCompare([]byte(q.Get("state")), []byte(l.state)) != 1 {
			http.Error(w, "this is not the sign-in under way", http.StatusBadRequest)
			return
		}
		a := answer{code: q.Get("code")}
		if a.code == "" {
			a.err = ErrRefused
		}
		select {
		case got <- a:
		default:
		}
		w.Header().Set("Referrer-Policy", "no-referrer")
		w.Header().Set("Cache-Control", "no-store")
		http.Redirect(w, r, l.URL+"/cli?done=1", http.StatusSeeOther)
	})
	srv := &http.Server{Handler: mux, ReadHeaderTimeout: 10 * time.Second}
	go srv.Serve(l.listener)
	defer func() {
		// Lets the browser receive its redirect before the program goes on.
		end, cancel := context.WithTimeout(context.Background(), 2*time.Second)
		defer cancel()
		_ = srv.Shutdown(end)
	}()
	ctx, cancel := context.WithTimeoutCause(ctx, 10*time.Minute, errors.New("nobody approved the sign-in within 10 minutes"))
	defer cancel()
	select {
	case a := <-got:
		return a.code, a.err
	case <-ctx.Done():
		return "", context.Cause(ctx)
	}
}

// Redeem trades the code for a session.
func (l *Login) Redeem(ctx context.Context, code string) (Session, error) {
	c := &Client{URL: l.URL, UserAgent: l.UserAgent}
	b, err := c.Call(ctx, Request{Method: "POST", Service: "iam", Path: "/v1/auth/cli/token", Body: JSON(map[string]string{"code": code, "code_verifier": l.verifier})})
	if err != nil {
		return Session{}, err
	}
	return readSession(b)
}

func readSession(b []byte) (Session, error) {
	var s Session
	if err := json.Unmarshal(b, &s); err != nil || s.Token == "" {
		return s, errors.New("the answer to the sign-in could not be read; is this the address of a Kaldera console?")
	}
	return s, nil
}

// VerifyCode proves the second factor again with an authenticator code, for the session c has.
func (c *Client) VerifyCode(ctx context.Context, code string) (Session, error) {
	plain := *c
	plain.StepUp = nil
	b, err := plain.Call(ctx, Request{Method: "POST", Service: "iam", Path: "/v1/auth/mfa/verify", Body: JSON(map[string]string{"method": "totp", "code": code})})
	if err != nil {
		return Session{}, err
	}
	return readSession(b)
}
