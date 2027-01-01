// Package operations lists every operation of the API, generated from contracts/openapi by contractgen.
package operations

import (
	_ "embed"
	"encoding/json"
	"slices"
	"strings"
)

//go:embed operations_gen.json
var raw []byte

type Operation struct {
	Service    string `json:"service"`
	Method     string `json:"method"`
	Path       string `json:"path"`
	Summary    string `json:"summary"`
	Permission string `json:"permission,omitempty"`
	StepUp     bool   `json:"step_up,omitempty"`
}

func All() []Operation {
	var out []Operation
	if err := json.Unmarshal(raw, &out); err != nil {
		panic(err)
	}
	return out
}

func HasService(name string) bool {
	return slices.ContainsFunc(All(), func(o Operation) bool { return o.Service == name })
}

// Search returns the operations that contain every word, in any letter case.
func Search(words []string) []Operation {
	out := []Operation{}
next:
	for _, o := range All() {
		text := strings.ToLower(o.Method + " " + o.Service + o.Path + " " + o.Summary + " " + o.Permission)
		for _, w := range words {
			if !strings.Contains(text, strings.ToLower(w)) {
				continue next
			}
		}
		out = append(out, o)
	}
	return out
}
