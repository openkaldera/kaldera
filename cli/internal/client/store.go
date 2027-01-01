// Package client signs in to an installation and calls its API.
package client

import (
	"encoding/json"
	"errors"
	"io/fs"
	"os"
	"path/filepath"
	"time"
)

// Session is a person's sign-in at one installation.
type Session struct {
	Token     string    `json:"token"`
	Subject   string    `json:"subject"`
	ExpiresAt time.Time `json:"expires_at"`
}

// Credentials are the sign-ins kept on this computer, by the installation's address.
type Credentials struct {
	Current  string             `json:"current"`
	Sessions map[string]Session `json:"sessions"`
}

// Store keeps Credentials in a file only its owner can read.
type Store struct{ Path string }

func (s Store) Load() (Credentials, error) {
	c := Credentials{Sessions: map[string]Session{}}
	b, err := os.ReadFile(s.Path)
	if errors.Is(err, fs.ErrNotExist) {
		return c, nil
	}
	if err != nil {
		return c, err
	}
	if err := json.Unmarshal(b, &c); err != nil {
		return c, errors.New(s.Path + " is damaged; delete it and sign in again")
	}
	if c.Sessions == nil {
		c.Sessions = map[string]Session{}
	}
	return c, nil
}

func (s Store) Save(c Credentials) error {
	b, err := json.MarshalIndent(c, "", "  ")
	if err != nil {
		return err
	}
	dir := filepath.Dir(s.Path)
	if err := os.MkdirAll(dir, 0o700); err != nil {
		return err
	}
	f, err := os.CreateTemp(dir, ".credentials-*") // created with mode 0600
	if err != nil {
		return err
	}
	defer os.Remove(f.Name())
	_, err = f.Write(append(b, '\n'))
	if err := errors.Join(err, f.Close()); err != nil {
		return err
	}
	return os.Rename(f.Name(), s.Path)
}

// Update changes the kept credentials.
func (s Store) Update(change func(*Credentials)) error {
	c, err := s.Load()
	if err != nil {
		return err
	}
	change(&c)
	return s.Save(c)
}
