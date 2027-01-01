package iam

import (
	"context"
	"crypto/sha256"
	"crypto/subtle"
	"encoding/base64"
	"encoding/json"
	"errors"
	"net/http"
	"regexp"
	"time"

	"github.com/openkaldera/kaldera/platform/internal/apierr"
	"github.com/openkaldera/kaldera/platform/internal/auth"
	"github.com/openkaldera/kaldera/platform/internal/signedtoken"
)

// Signing in the command line: an authorization code with PKCE (RFC 7636, S256). The person approves in the console
// and gets a one-time code; only the program holding the verifier of its challenge can trade it for a session.

// ErrCLICode covers every code that cannot be used, without saying why.
var ErrCLICode = errors.New("this code is wrong, was used already or has expired; sign in again")

const (
	challengeCLI = "cli"
	methodCLI    = "cli"
)

var (
	pkceChallenge = regexp.MustCompile(`^[A-Za-z0-9_-]{43}$`)
	pkceVerifier  = regexp.MustCompile(`^[A-Za-z0-9._~-]{43,128}$`)
)

// cliApproval is what the new session takes over from the sign-in that approved it.
type cliApproval struct {
	Challenge string    `json:"challenge"`
	Session   string    `json:"session"`
	AMR       []string  `json:"amr"`
	AuthTime  int64     `json:"auth_time"`
	ExpiresAt time.Time `json:"expires_at"`
}

func (s *Service) cliRoutes(mux *http.ServeMux) {
	mux.HandleFunc("POST /v1/auth/cli/authorizations", s.person(s.authorizeCLI))
	mux.HandleFunc("POST /v1/auth/cli/token", s.cliToken)
}

func (s *Service) authorizeCLI(w http.ResponseWriter, r *http.Request, c signedtoken.Claims) {
	var req struct {
		CodeChallenge string `json:"code_challenge"`
	}
	if !decode(w, r, &req) {
		return
	}
	if !pkceChallenge.MatchString(req.CodeChallenge) {
		writeError(w, http.StatusBadRequest, "code_challenge must be a base64url SHA-256")
		return
	}
	a, err := s.activeAccount(r.Context(), c.Subject)
	if err != nil {
		writeMFAError(w, err)
		return
	}
	// Without a second factor the new session ends with the one that approved it, so neither can prolong the other.
	exp := time.Unix(c.ExpiresAt, 0)
	if s.mfa != nil {
		f, err := s.factors(r.Context(), s.db, a.id)
		if err != nil {
			writeMFAError(w, err)
			return
		}
		if f.enrolled() {
			if !tokenOf(c).RecentMFA(s.now(), auth.StepUpMaxAge) {
				auth.WriteStepUp(w)
				return
			}
			exp = s.now().Add(UserTokenTTL)
		}
	}
	data, err := json.Marshal(cliApproval{Challenge: req.CodeChallenge, Session: c.Session, AMR: c.AMR, AuthTime: c.AuthTime, ExpiresAt: exp})
	if err != nil {
		writeError(w, http.StatusInternalServerError, "could not approve the sign-in")
		return
	}
	code, err := s.putChallenge(r.Context(), a.id, challengeCLI, string(data))
	if err != nil {
		writeError(w, http.StatusInternalServerError, "could not approve the sign-in")
		return
	}
	w.Header().Set("Cache-Control", "no-store")
	writeJSON(w, http.StatusCreated, map[string]any{"code": code, "expires_at": s.now().Add(challengeTTL).UTC()})
}

func (s *Service) cliToken(w http.ResponseWriter, r *http.Request) {
	var req struct {
		Code         string `json:"code"`
		CodeVerifier string `json:"code_verifier"`
	}
	if !decode(w, r, &req) {
		return
	}
	g, err := s.redeemCLI(r.Context(), req.Code, req.CodeVerifier, signInFrom{ip: clientIP(r), agent: r.UserAgent()})
	switch {
	case errors.Is(err, ErrCLICode):
		apierr.Write(w, apierr.IamCLICodeInvalid, err.Error())
	case err != nil:
		writeError(w, http.StatusInternalServerError, "could not sign in")
	default:
		w.Header().Set("Cache-Control", "no-store")
		writeToken(w, s, g.Token, g.ExpiresAt)
	}
}

// redeemCLI trades a code for a session. The code is spent by the first try, also one with the wrong verifier.
func (s *Service) redeemCLI(ctx context.Context, code, verifier string, from signInFrom) (SignedGrant, error) {
	var data, email string
	err := s.db.QueryRow(ctx, `DELETE FROM mfa_challenges c USING users u
		WHERE c.id_hash = $1 AND c.purpose = $2 AND c.expires_at > $3 AND u.id = c.user_id RETURNING c.data, u.email`,
		tokenHash(code), challengeCLI, s.now()).Scan(&data, &email)
	if isNoRows(err) {
		return SignedGrant{}, ErrCLICode
	}
	if err != nil {
		return SignedGrant{}, err
	}
	var ap cliApproval
	if err := json.Unmarshal([]byte(data), &ap); err != nil {
		return SignedGrant{}, err
	}
	if !pkceVerifier.MatchString(verifier) || subtle.ConstantTimeCompare([]byte(pkceS256(verifier)), []byte(ap.Challenge)) != 1 {
		return SignedGrant{}, ErrCLICode
	}
	live, err := s.touchSession(ctx, signedtoken.Claims{Kind: signedtoken.KindUser, Session: ap.Session, Subject: email})
	if err != nil {
		return SignedGrant{}, err
	}
	if !live || !s.now().Before(ap.ExpiresAt) {
		return SignedGrant{}, ErrCLICode
	}
	a, err := s.activeAccount(ctx, email)
	if errors.Is(err, ErrInactive) {
		return SignedGrant{}, ErrCLICode
	}
	if err != nil {
		return SignedGrant{}, err
	}
	tx, err := s.db.Begin(ctx)
	if err != nil {
		return SignedGrant{}, err
	}
	defer tx.Rollback(ctx)
	id, err := s.createSession(ctx, tx, a, methodCLI, from, ap.ExpiresAt)
	if err != nil {
		return SignedGrant{}, err
	}
	var at time.Time
	if ap.AuthTime != 0 {
		at = time.Unix(ap.AuthTime, 0)
	}
	var g SignedGrant
	if g.Token, g.ExpiresAt, err = s.signUser(a, id, ap.ExpiresAt, ap.AMR, at); err != nil {
		return SignedGrant{}, err
	}
	return g, tx.Commit(ctx)
}

func pkceS256(verifier string) string {
	sum := sha256.Sum256([]byte(verifier))
	return base64.RawURLEncoding.EncodeToString(sum[:])
}
