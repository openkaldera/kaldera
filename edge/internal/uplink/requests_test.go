package uplink

import (
	"context"
	"errors"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"

	"github.com/openkaldera/kaldera/contracts/go/wire"
)

func TestRequestsAskToBeLoggedOnlyDuringFullLogs(t *testing.T) {
	var got []string
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		got = append(got, r.Header.Get(wire.LogRequestHeader))
	}))
	defer srv.Close()
	c := New(srv.URL, srv.URL, "ST01", "tok")
	full := false
	c.LogRequests = func() bool { return full }
	for _, full = range []bool{false, true} {
		if _, err := c.Heartbeat(context.Background(), wire.Heartbeat{}); err != nil {
			t.Fatal(err)
		}
	}
	if len(got) != 2 || got[0] != "" || got[1] == "" {
		t.Fatalf("%q", got)
	}
}

func TestARefusalNamesItsRequest(t *testing.T) {
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("X-Request-Id", "5f0c")
		http.Error(w, "unauthorized", http.StatusUnauthorized)
	}))
	defer srv.Close()
	_, err := New(srv.URL, srv.URL, "ST01", "tok").SendBatch(context.Background(), batch(1))
	var se *StatusError
	if !errors.As(err, &se) || se.Code != 401 || !strings.Contains(err.Error(), "(request 5f0c)") {
		t.Fatalf("%v", err)
	}
}
