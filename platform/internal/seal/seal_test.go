package seal

import (
	"strings"
	"testing"
)

func TestSealer(t *testing.T) {
	s, err := New([]byte(strings.Repeat("0f", 32)))
	if err != nil {
		t.Fatal(err)
	}
	sealed := s.Seal("p@ss", "email/smtp_password")
	if strings.Contains(sealed, "p@ss") {
		t.Fatal("sealed")
	}
	if got, err := s.Open(sealed, "email/smtp_password"); err != nil || got != "p@ss" {
		t.Fatalf("open: %q %v", got, err)
	}
	if _, err := s.Open(sealed, "sms/api_key"); err == nil {
		t.Fatal("a sealed value is bound to its channel and name")
	}
	other, _ := New([]byte(strings.Repeat("1e", 32)))
	if _, err := other.Open(sealed, "email/smtp_password"); err == nil || !strings.Contains(err.Error(), "another key") {
		t.Fatalf("another key: %v", err)
	}
	if _, err := New([]byte("short")); err == nil {
		t.Fatal("a short key is refused")
	}
}
