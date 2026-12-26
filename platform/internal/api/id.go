package api

import "crypto/rand"

// NewID is a random id such as "al-k3v9x2m7qdh4t8wz": 80 random bits, without the letters and digits that look
// alike. The document store writes over an id that exists, so an id must never come up twice.
func NewID(prefix string) string {
	const alphabet = "abcdefghijkmnpqrstuvwxyz23456789"
	b := make([]byte, 16)
	_, _ = rand.Read(b)
	for i := range b {
		b[i] = alphabet[int(b[i])%len(alphabet)]
	}
	return prefix + "-" + string(b)
}
