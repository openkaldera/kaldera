// Package seal encrypts the secrets a service keeps in its database with a key that is not in it.
package seal

import (
	"crypto/aes"
	"crypto/cipher"
	"crypto/rand"
	"crypto/sha256"
	"encoding/base64"
	"encoding/hex"
	"errors"
	"strings"
)

// Sealer encrypts with AES-256-GCM.
type Sealer struct {
	aead cipher.AEAD
	// keyID tells which key sealed a value, so a rotated key fails clearly instead of decrypting garbage.
	keyID string
}

// New takes a 32-byte key, raw or as hex or base64 text (as a key file holds it).
func New(key []byte) (*Sealer, error) {
	k := strings.TrimSpace(string(key))
	var raw []byte
	if b, err := hex.DecodeString(k); err == nil && len(b) == 32 {
		raw = b
	} else if b, err := base64.StdEncoding.DecodeString(k); err == nil && len(b) == 32 {
		raw = b
	} else if len(key) == 32 {
		raw = key
	} else {
		return nil, errors.New("the secrets key must be 32 bytes (raw, hex or base64)")
	}
	block, err := aes.NewCipher(raw)
	if err != nil {
		return nil, err
	}
	aead, err := cipher.NewGCM(block)
	if err != nil {
		return nil, err
	}
	sum := sha256.Sum256(raw)
	return &Sealer{aead: aead, keyID: hex.EncodeToString(sum[:4])}, nil
}

// Seal encrypts a secret; about names what it belongs to, and Open needs the same.
func (s *Sealer) Seal(plain, about string) string {
	nonce := make([]byte, s.aead.NonceSize())
	_, _ = rand.Read(nonce)
	out := s.aead.Seal(nonce, nonce, []byte(plain), []byte(about))
	return "v1:" + s.keyID + ":" + base64.StdEncoding.EncodeToString(out)
}

func (s *Sealer) Open(sealed, about string) (string, error) {
	parts := strings.SplitN(sealed, ":", 3)
	if len(parts) != 3 || parts[0] != "v1" {
		return "", errors.New("unknown sealed secret format")
	}
	if parts[1] != s.keyID {
		return "", errors.New("the secret was sealed with another key")
	}
	b, err := base64.StdEncoding.DecodeString(parts[2])
	if err != nil || len(b) < s.aead.NonceSize() {
		return "", errors.New("corrupt sealed secret")
	}
	plain, err := s.aead.Open(nil, b[:s.aead.NonceSize()], b[s.aead.NonceSize():], []byte(about))
	if err != nil {
		return "", errors.New("the secret does not open with this key")
	}
	return string(plain), nil
}
