package apierr

import (
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"testing"
)

func TestErrorIsAProblem(t *testing.T) {
	for status, want := range byStatus {
		w := httptest.NewRecorder()
		w.Header().Set("X-Request-Id", "r1")
		w.Header().Set("Content-Length", "9")
		Error(w, "no such thing\n", status)
		var p Problem
		if err := json.Unmarshal(w.Body.Bytes(), &p); err != nil {
			t.Fatal(err)
		}
		if w.Code != status || want.Status() != status || w.Header().Get("Content-Type") != ContentType || w.Header().Get("Content-Length") != "" {
			t.Errorf("%d: %d %v", status, w.Code, w.Header())
		}
		if p.Type != typeBase+want.name || p.Title == "" || p.Status != status || p.Detail != "no such thing" || p.Code != want.name || p.RequestID != "r1" {
			t.Errorf("%d: %+v", status, p)
		}
	}
	if c := ForStatus(http.StatusTeapot); c != Internal {
		t.Errorf("a status without a code: %s", c)
	}
}
