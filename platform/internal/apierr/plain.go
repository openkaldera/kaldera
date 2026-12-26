package apierr

import (
	"bytes"
	"encoding/json"
	"net/http"
)

// PlainText hands every refusal of h to write, for a standard interface whose errors have a form of their own. The
// FDSN web services answer in plain text.
func PlainText(h http.HandlerFunc, write func(w http.ResponseWriter, r *http.Request, status int, detail string)) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		c := &capture{ResponseWriter: w}
		h(c, r)
		if !c.refused {
			return
		}
		var p Problem
		if err := json.Unmarshal(c.body.Bytes(), &p); err != nil {
			p = Problem{Status: http.StatusInternalServerError, Detail: "internal error"}
		}
		write(w, r, p.Status, p.Detail)
	}
}

// capture holds a refusal back and passes any other answer on.
type capture struct {
	http.ResponseWriter
	refused bool
	body    bytes.Buffer
}

func (c *capture) WriteHeader(status int) {
	if c.Header().Get("Content-Type") == ContentType {
		c.refused = true
		return
	}
	c.ResponseWriter.WriteHeader(status)
}

func (c *capture) Write(b []byte) (int, error) {
	if c.refused {
		return c.body.Write(b)
	}
	return c.ResponseWriter.Write(b)
}

func (c *capture) Unwrap() http.ResponseWriter { return c.ResponseWriter }
