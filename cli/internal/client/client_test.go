package client

import (
	"context"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
)

func TestCleanURL(t *testing.T) {
	for raw, want := range map[string]string{
		"kaldera.example.org":          "https://kaldera.example.org",
		"https://Kaldera.Example.org/": "https://kaldera.example.org",
		"http://localhost:5173/":       "http://localhost:5173",
		"http://127.0.0.1:8091":        "http://127.0.0.1:8091",
	} {
		if got, err := CleanURL(raw, false); err != nil || got != want {
			t.Errorf("%s: %q %v", raw, got, err)
		}
	}
	for _, raw := range []string{"", "http://kaldera.example.org", "ftp://x.test", "https://a:b@x.test", "https://x.test/?q=1"} {
		if got, err := CleanURL(raw, false); err == nil {
			t.Errorf("%q accepted as %q", raw, got)
		}
	}
	if _, err := CleanURL("http://kaldera.example.org", true); err != nil {
		t.Error(err)
	}
}

func TestTheTokenDoesNotFollowARedirect(t *testing.T) {
	other := httptest.NewServer(http.HandlerFunc(func(_ http.ResponseWriter, r *http.Request) {
		t.Errorf("followed with %q", r.Header.Get("Authorization"))
	}))
	defer other.Close()
	srv := httptest.NewServer(http.RedirectHandler(other.URL, http.StatusTemporaryRedirect))
	defer srv.Close()
	c := Client{URL: srv.URL, Token: "t"}
	if _, err := c.Call(context.Background(), Request{Method: "GET", Service: "iam", Path: "/v1/me"}); err == nil || !strings.Contains(err.Error(), "redirect") {
		t.Fatal(err)
	}
}
