package main

import (
	"bytes"
	"encoding/json"
	"errors"
	"fmt"
	"strings"
	"unicode"
)

const cliOut = "cli/internal/operations/operations_gen.json"

// notProxied are the contracts of programs the console's address does not lead to.
var notProxied = map[string]bool{"agent": true, "classifier": true, "federate": true}

// platformOwner is the service behind each path of platform.yaml, which describes three. The longest prefix counts.
var platformOwner = map[string]string{
	"/v1/batches":         "ingest",
	"/v1/waveforms":       "ingest",
	"/v1/streams:append":  "ingest",
	"/v1/segments:upload": "ingest",
	"/v1/stations/":       "device",
	"/v1/gateways":        "device",
	"/v1/alarms":          "device",
	"/v1/observations":    "data",
	"/v1/channels/":       "data",
	"/v1/catalog":         "data",
	"/v1/segments":        "data",
}

type cliOperation struct {
	Service    string `json:"service"`
	Method     string `json:"method"`
	Path       string `json:"path"`
	Summary    string `json:"summary"`
	Permission string `json:"permission,omitempty"`
	StepUp     bool   `json:"step_up,omitempty"`
}

// cliOperations is what `kaldera api list` shows, one operation to a line.
func cliOperations(ops []Operation) ([]byte, error) {
	var b bytes.Buffer
	var errs []error
	b.WriteString("[")
	sep := "\n"
	for _, o := range ops {
		if notProxied[o.Service] {
			continue
		}
		service := o.Service
		if service == "platform" {
			longest := ""
			for p := range platformOwner {
				if strings.HasPrefix(o.Path, p) && len(p) > len(longest) {
					longest = p
				}
			}
			if service = platformOwner[longest]; service == "" {
				errs = append(errs, fmt.Errorf("platform: %s: name its service in platformOwner (platform/tools/contractgen/cli.go)", o.Route()))
				continue
			}
		}
		summary := strings.TrimSuffix(o.Summary, " ("+service+")")
		if summary == "" {
			summary = words(o.ID)
		}
		var line bytes.Buffer
		enc := json.NewEncoder(&line)
		enc.SetEscapeHTML(false)
		if err := enc.Encode(cliOperation{service, o.Method, o.Path, summary, o.Permission, o.StepUp}); err != nil {
			return nil, err
		}
		b.WriteString(sep)
		b.Write(bytes.TrimSpace(line.Bytes()))
		sep = ",\n"
	}
	b.WriteString("\n]\n")
	return b.Bytes(), errors.Join(errs...)
}

// words turns an operationId into a phrase: "listTaskTemplates" is "List task templates".
func words(id string) string {
	var b strings.Builder
	for i, r := range id {
		switch {
		case i == 0:
			b.WriteRune(unicode.ToUpper(r))
		case unicode.IsUpper(r):
			b.WriteString(" " + string(unicode.ToLower(r)))
		default:
			b.WriteRune(r)
		}
	}
	return b.String()
}
