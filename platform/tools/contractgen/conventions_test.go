package main

import (
	"maps"
	"os"
	"path/filepath"
	"regexp"
	"slices"
	"strings"
	"testing"

	"gopkg.in/yaml.v3"
)

// These tests hold docs/architecture/api-conventions.md.

var (
	snakeCase = regexp.MustCompile(`^[a-z][a-z0-9]*(_[a-z0-9]+)*$`)
	camelCase = regexp.MustCompile(`^[a-z][A-Za-z0-9]*$`)
	pathPart  = regexp.MustCompile(`^(\{[a-z_]+\}|[a-z0-9.-]+)(:[a-zA-Z]+)?$`)
)

// Names a contract takes from elsewhere.
var foreignNames = map[string][]string{
	"broadcast.yaml": {"hub.mode", "hub.verify_token", "hub.challenge"}, // the webhook handshake of a message provider
	"fdsnws.yaml":    {"timespanCount"},                                 // fdsnws-availability's JSON
	"iam.yaml":       {"manifestVersion", "publicKey"},                  // an app's manifest, and WebAuthn
}

func TestSpecsFollowTheConventions(t *testing.T) {
	files, _ := filepath.Glob("../../../contracts/openapi/*.yaml")
	if len(files) < 30 {
		t.Fatalf("%d specs", len(files))
	}
	version := ""
	for _, file := range files {
		name := filepath.Base(file)
		b, err := os.ReadFile(file)
		if err != nil {
			t.Fatal(err)
		}
		var spec map[string]any
		if err := yaml.Unmarshal(b, &spec); err != nil {
			t.Fatalf("%s: %v", name, err)
		}
		info, _ := spec["info"].(map[string]any)
		v, _ := info["version"].(string)
		if version == "" {
			version = v
		}
		if v == "" || v != version {
			t.Errorf("%s: version %q, the other specs have %q", name, v, version)
		}
		if o, _ := spec["openapi"].(string); !strings.HasPrefix(o, "3.1.") {
			t.Errorf("%s: OpenAPI %q, not 3.1", name, o)
		}
		checkNames(t, name, spec)
		seen := map[string]bool{}
		paths, _ := spec["paths"].(map[string]any)
		for path, item := range paths {
			for part := range strings.SplitSeq(strings.TrimPrefix(path, "/"), "/") {
				if !pathPart.MatchString(part) {
					t.Errorf("%s: %s: %q is not lower case with hyphens", name, path, part)
				}
			}
			methods, _ := item.(map[string]any)
			for method, op := range methods {
				if !slices.Contains([]string{"get", "post", "put", "patch", "delete"}, method) {
					continue
				}
				id, _ := op.(map[string]any)["operationId"].(string)
				if !camelCase.MatchString(id) || seen[id] {
					t.Errorf("%s: %s %s: operationId %q is missing, not camelCase or used twice", name, method, path, id)
				}
				seen[id] = true
			}
		}
	}
}

// checkNames looks at every field and query parameter below n: snake_case names, and RFC 3339 for what ends in _at.
func checkNames(t *testing.T, file string, n any) {
	t.Helper()
	switch n := n.(type) {
	case []any:
		for _, v := range n {
			checkNames(t, file, v)
		}
	case map[string]any:
		if in, _ := n["in"].(string); in == "query" {
			if name, _ := n["name"].(string); !snakeCase.MatchString(name) && !slices.Contains(foreignNames[file], name) {
				t.Errorf("%s: query parameter %s is not snake_case", file, name)
			}
		}
		props, _ := n["properties"].(map[string]any)
		for name, v := range props {
			if !snakeCase.MatchString(name) && !slices.Contains(foreignNames[file], name) {
				t.Errorf("%s: field %s is not snake_case", file, name)
			}
			f, _ := v.(map[string]any)
			_, listed := f["enum"]
			if strings.HasSuffix(name, "_at") && f["type"] == "string" && !listed && f["format"] != "date-time" {
				t.Errorf("%s: %s is not a date-time", file, name)
			}
		}
		for _, k := range slices.Sorted(maps.Keys(n)) {
			checkNames(t, file, n[k])
		}
	}
}

// Where code may do itself what the shared packages do for everything else, and why.
var (
	ownErrors = map[string]string{
		"internal/server/server.go":     "/readyz answers the cluster's probes",
		"internal/watchdog/watchdog.go": "the watchdog runs on its own, without the platform",
	}
	ownRandom = map[string]string{
		"internal/api/id.go":                "the shared identifiers",
		"internal/audittrail/audittrail.go": "an entry's id, made before it is sent so that a repeat is recognised",
		"internal/iam/delegate.go":          "token ids",
		"internal/iam/mfa.go":               "challenges and tickets",
		"internal/iam/mfa_crypto.go":        "keys and recovery codes",
		"internal/iam/passwords.go":         "salts and temporary passwords",
		"internal/iam/sessions.go":          "session ids, which are secret",
		"internal/live/seal.go":             "keys",
		"internal/seal/seal.go":             "nonces",
		"internal/server/server.go":         "request ids",
		"internal/watchdog/notify.go":       "message ids",
		"internal/webhooks/endpoints.go":    "the secrets deliveries are signed with",
		"cmd/iam/keys.go":                   "keys",
		"cmd/webhooks/main.go":              "keys",
	}
)

func TestServicesUseTheSharedErrorsAndIdentifiers(t *testing.T) {
	random := regexp.MustCompile(`"crypto/rand"`)
	plain := regexp.MustCompile(`\bhttp\.(Error|NotFound)\(`)
	used := map[string]bool{}
	for _, dir := range []string{"internal", "cmd"} {
		walk(t, "../../"+dir, ".go", func(path, src string) {
			if strings.HasSuffix(path, "_test.go") {
				return
			}
			path = strings.TrimPrefix(path, "../../")
			if plain.MatchString(src) {
				if used[path] = true; ownErrors[path] == "" {
					t.Errorf("%s: refuse with apierr, not with http.Error or http.NotFound", path)
				}
			}
			if random.MatchString(src) {
				if used[path] = true; ownRandom[path] == "" {
					t.Errorf("%s: make an identifier with api.NewID; if this is a key or a secret, list the file in ownRandom", path)
				}
			}
		})
	}
	for _, list := range []map[string]string{ownErrors, ownRandom} {
		for path := range list {
			if !used[path] {
				t.Errorf("%s no longer needs its exception", path)
			}
		}
	}

	refusal := regexp.MustCompile(`return \(?(Reply\()?[\w.]+, \{"error":`)
	ownID := regexp.MustCompile(`\bsecrets\.token_|\buuid\.uuid[14]\(`)
	shared := []string{"kaldera/service/ids.py", "kaldera/service/http.py", "kaldera/service/audit.py"}
	for _, dir := range []string{"../../../services", "../../sdk/python/kaldera"} {
		walk(t, dir, ".py", func(path, src string) {
			if strings.Contains(path, "/tests/") {
				return
			}
			if refusal.MatchString(src) {
				t.Errorf("%s: refuse with ApiError or Problem", path)
			}
			if ownID.MatchString(src) && !slices.ContainsFunc(shared, func(s string) bool { return strings.HasSuffix(path, s) }) {
				t.Errorf("%s: make an identifier with kaldera.service.ids.new_id", path)
			}
		})
	}
}

func TestProgramsLogAlike(t *testing.T) {
	own := regexp.MustCompile(`\bslog\.New(Text|JSON)Handler\(`)
	setup := regexp.MustCompile(`\b(server\.SetupLogging|logging\.Setup)\("[a-z]+"\)`)
	for _, dir := range []string{"../..", "../../../edge", "../../../shared"} {
		walk(t, dir, ".go", func(path, src string) {
			if strings.HasSuffix(path, "_test.go") || strings.HasSuffix(path, "shared/logging/logging.go") {
				return
			}
			if own.MatchString(src) {
				t.Errorf("%s: set up the log with shared/logging", path)
			}
			if strings.Contains(path, "/cmd/") && strings.HasSuffix(path, "/main.go") && strings.Contains(src, "slog.") && !setup.MatchString(src) {
				t.Errorf("%s: logs without server.SetupLogging or logging.Setup", path)
			}
		})
	}
	ownPython := regexp.MustCompile(`\blogging\.(basicConfig|StreamHandler|Formatter)\(`)
	for _, dir := range []string{"../../../services", "../../sdk/python/kaldera"} {
		walk(t, dir, ".py", func(path, src string) {
			if strings.Contains(path, "/tests/") || strings.HasSuffix(path, "kaldera/service/process.py") {
				return
			}
			if ownPython.MatchString(src) {
				t.Errorf("%s: set up the log with kaldera.service.process.setup_logging", path)
			}
			if name := filepath.Base(filepath.Dir(path)); filepath.Base(path) == "cli.py" && !strings.Contains(src, `setup_logging("`+name+`")`) {
				t.Errorf("%s: logs without setup_logging(%q)", path, name)
			}
		})
	}
}

func walk(t *testing.T, dir, ext string, f func(path, src string)) {
	t.Helper()
	n := 0
	err := filepath.WalkDir(dir, func(path string, d os.DirEntry, err error) error {
		if err != nil {
			return err
		}
		if d.IsDir() && (d.Name() == "node_modules" || d.Name() == ".venv" || d.Name() == "__pycache__") {
			return filepath.SkipDir
		}
		if d.IsDir() || filepath.Ext(path) != ext {
			return nil
		}
		b, err := os.ReadFile(path)
		if err != nil {
			return err
		}
		n++
		f(filepath.ToSlash(path), string(b))
		return nil
	})
	if err != nil || n == 0 {
		t.Fatalf("%s: %d files, %v", dir, n, err)
	}
}
