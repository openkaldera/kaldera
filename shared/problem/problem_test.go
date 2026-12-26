package problem

import (
	"strings"
	"testing"
)

func TestText(t *testing.T) {
	for body, want := range map[string]string{
		`{"type":"https://openkaldera.org/errors/not_found","detail":"station not found","code":"not_found"}`: "station not found",
		`{"title":"No detail"}`: `{"title":"No detail"}`,
		" bad gateway\n":        "bad gateway",
		"":                      "",
		`{"detail":"cut of`:     `{"detail":"cut of`,
	} {
		if got := Text([]byte(body)); got != want {
			t.Errorf("%q: %q, want %q", body, got, want)
		}
	}
	if got := Text([]byte(strings.Repeat("é", 1000))); len(got) != 500 {
		t.Errorf("a long body gave %d bytes", len(got))
	}
}
