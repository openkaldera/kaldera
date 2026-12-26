// Package problem reads the refusals of the platform's services, which are RFC 9457 Problem Details.
package problem

import (
	"encoding/json"
	"strings"
)

// Text is what a refusal says, for the log or the error of the program that was refused: a problem's detail, or the
// start of the body when it is anything else, such as a proxy's page.
func Text(body []byte) string {
	var p struct {
		Detail string `json:"detail"`
	}
	if json.Unmarshal(body, &p) == nil && p.Detail != "" {
		return p.Detail
	}
	return strings.TrimSpace(strings.ToValidUTF8(string(body[:min(len(body), 500)]), ""))
}
