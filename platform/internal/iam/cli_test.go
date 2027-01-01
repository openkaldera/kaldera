package iam

import (
	"bytes"
	"slices"
	"strings"
	"testing"
	"time"

	"github.com/openkaldera/kaldera/platform/internal/auth"
)

const cliVerifier = "the-verifier-of-a-test-with-enough-characters-0"

func (e *settingsEnv) approveCLI(token string) string {
	e.t.Helper()
	code, got := e.do("POST", "/v1/auth/cli/authorizations", token, map[string]any{"code_challenge": pkceS256(cliVerifier)})
	if code != 201 {
		e.t.Fatalf("approve: %d %v", code, got)
	}
	return got["code"].(string)
}

func (e *settingsEnv) redeem(code, verifier string) (int, map[string]any) {
	e.t.Helper()
	return e.do("POST", "/v1/auth/cli/token", "", map[string]any{"code": code, "code_verifier": verifier})
}

func TestCLISignIn(t *testing.T) {
	e := newSettingsEnv(t)
	refused := func(what, code, verifier string) {
		t.Helper()
		if status, got := e.redeem(code, verifier); status != 410 || got["code"] != "iam.cli_code_invalid" {
			t.Fatalf("%s: %d %v", what, status, got)
		}
	}
	for _, bad := range []string{"", "short", strings.Repeat("=", 43)} {
		if code, _ := e.do("POST", "/v1/auth/cli/authorizations", e.viewr, map[string]any{"code_challenge": bad}); code != 400 {
			t.Fatalf("challenge %q: %d", bad, code)
		}
	}
	if code, _ := e.do("POST", "/v1/auth/cli/authorizations", "", map[string]any{"code_challenge": pkceS256(cliVerifier)}); code != 401 {
		t.Fatalf("without a sign-in: %d", code)
	}

	code := e.approveCLI(e.viewr)
	status, got := e.redeem(code, cliVerifier)
	if status != 200 || got["principal"] != "user:viewer@x.test" {
		t.Fatalf("redeem: %d %v", status, got)
	}
	tok := got["token"].(string)
	if !e.works(tok) {
		t.Fatal("the new session does not work")
	}
	browser, _ := e.svc.Verify(e.viewr)
	cli, _ := e.svc.Verify(tok)
	if cli.Session == browser.Session || cli.ExpiresAt > browser.ExpiresAt {
		t.Fatalf("session %+v from %+v", cli, browser)
	}
	if !slices.ContainsFunc(e.trail("session.created"), func(s string) bool { return strings.Contains(s, "method=cli") }) {
		t.Fatal("the sign-in is not in the trail")
	}
	refused("used twice", code, cliVerifier)

	code = e.approveCLI(e.viewr)
	refused("wrong verifier", code, strings.Repeat("x", 43))
	refused("after a wrong verifier", code, cliVerifier)

	code = e.approveCLI(e.viewr)
	now := e.svc.now
	e.svc.now = func() time.Time { return now().Add(challengeTTL + time.Second) }
	refused("expired", code, cliVerifier)
	e.svc.now = now

	code = e.approveCLI(e.viewr)
	if status, _ := e.do("POST", "/v1/auth/logout", e.viewr, nil); status != 204 {
		t.Fatal(status)
	}
	refused("after signing out of the console", code, cliVerifier)
	if !e.works(tok) {
		t.Fatal("signing out of the console ended the command line's session")
	}
}

func TestCLISignInNeedsARecentSecondFactor(t *testing.T) {
	e := newSettingsEnv(t)
	if err := e.svc.ConfigureMFA(MFAConfig{Key: bytes.Repeat([]byte{9}, 32)}); err != nil {
		t.Fatal(err)
	}
	e.approveCLI(e.viewr) // no factor yet, and none required

	code, setup := e.do("POST", "/v1/me/mfa/totp/options", e.viewr, nil)
	if code != 200 {
		t.Fatal(code, setup)
	}
	code, got := e.do("POST", "/v1/me/mfa/totp", e.viewr, map[string]any{"challenge_id": setup["challenge_id"], "code": totpNow(t, setup["secret"].(string), 0)})
	if code != 201 {
		t.Fatal(code, got)
	}
	if code, got := e.do("POST", "/v1/auth/cli/authorizations", e.viewr, map[string]any{"code_challenge": pkceS256(cliVerifier)}); code != 403 || got["code"] != "mfa_required" {
		t.Fatalf("with a password only: %d %v", code, got)
	}
	code, got = e.do("POST", "/v1/auth/mfa/verify", e.viewr, map[string]any{"method": "recovery", "code": strs(got["recovery_codes"])[0]})
	if code != 200 {
		t.Fatal(code, got)
	}
	status, grant := e.redeem(e.approveCLI(got["token"].(string)), cliVerifier)
	if status != 200 || !slices.Contains(strs(grant["amr"]), auth.AMRMFA) || grant["auth_time"] != got["auth_time"] {
		t.Fatalf("%d %v, approved by %v", status, grant, got)
	}
}
