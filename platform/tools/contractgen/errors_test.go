package main

import (
	"os"
	"path/filepath"
	"regexp"
	"strings"
	"testing"

	"github.com/openkaldera/kaldera/platform/internal/apierr"

	"gopkg.in/yaml.v3"
)

func readErrors(t *testing.T) map[string]errorCode {
	t.Helper()
	var in struct {
		Errors map[string]errorCode `yaml:"errors"`
	}
	if err := readYAML("../../../"+errorsIn, &in); err != nil {
		t.Fatal(err)
	}
	return in.Errors
}

func TestRejectsBadErrorCodes(t *testing.T) {
	text := errorText{"Why.", "Do this."}
	ok := errorCode{Status: 409, EN: text, ID: text}
	if err := checkErrors(map[string]errorCode{"in_use": ok, "gas.in_use": ok}); err != nil {
		t.Error(err)
	}
	for name, c := range map[string]errorCode{
		"InUse":        ok,
		"gas.a.b":      ok,
		"gas.no_fix":   {Status: 409, EN: errorText{Cause: "Why."}, ID: text},
		"gas.no_id":    {Status: 409, EN: text},
		"gas.a_status": {Status: 200, EN: text, ID: text},
		"gas.braces":   {Status: 409, EN: errorText{"Why {x}.", "Do."}, ID: text},
	} {
		if checkErrors(map[string]errorCode{name: c}) == nil {
			t.Errorf("%s accepted", name)
		}
	}
	if checkErrors(map[string]errorCode{"gas.in_use": ok, "gas_in_use": ok}) == nil {
		t.Error("two codes with one constant accepted")
	}
}

// Every code is refused with somewhere, and a service's own code only by that service or by one that calls it.
func TestEveryErrorCodeIsUsed(t *testing.T) {
	codes := readErrors(t)
	byName := map[string]string{}
	for c := range codes {
		byName[goErrorName(c)] = c
	}
	use := regexp.MustCompile(`apierr\.([A-Z]\w+)`)
	refused := regexp.MustCompile(`(?:Refuse|RefuseWith|Write|WriteProblem)\((?:w, |rec, |c\.W, |u\.ResponseWriter, )?apierr\.([A-Z]\w+)`)
	used := map[string]bool{}
	for _, c := range apierr.All {
		if apierr.ForStatus(c.Status()) == c {
			used[c.String()] = true
		}
	}
	look := func(path string, d os.DirEntry, err error) error {
		if err != nil || d.IsDir() || !strings.HasSuffix(path, ".go") || strings.HasSuffix(path, "_test.go") {
			return err
		}
		b, err := os.ReadFile(path)
		if err != nil {
			return err
		}
		for _, m := range use.FindAllStringSubmatch(string(b), -1) {
			if c := byName[m[1]]; c != "" {
				used[c] = true
			}
		}
		for _, m := range refused.FindAllStringSubmatch(string(b), -1) {
			if service, _, own := strings.Cut(byName[m[1]], "."); own && filepath.Base(filepath.Dir(path)) != service {
				t.Errorf("%s refuses with %s, a code of another service", path, byName[m[1]])
			}
		}
		return nil
	}
	for _, dir := range []string{"../../internal", "../../cmd"} {
		if err := filepath.WalkDir(dir, look); err != nil {
			t.Fatal(err)
		}
	}
	for c := range codes {
		if !used[c] {
			t.Errorf("no service refuses with %s: remove it from %s, or use it", c, errorsIn)
		}
	}
}

type specResponse struct {
	Ref     string               `yaml:"$ref"`
	Content map[string]yaml.Node `yaml:"content"`
}

// Every service refuses with the one Error schema, as application/problem+json. The FDSN web services answer in plain
// text, as their specification asks, and the edge agent's local API tells its programs whether to retry.
func TestSpecsShareTheErrorShape(t *testing.T) {
	files, err := filepath.Glob("../../../contracts/openapi/*.yaml")
	if err != nil || len(files) < 30 {
		t.Fatalf("%d specs, %v", len(files), err)
	}
	var first string
	for _, file := range files {
		name := filepath.Base(file)
		if name == "agent.yaml" {
			continue
		}
		var spec struct {
			Components struct {
				Schemas   map[string]yaml.Node    `yaml:"schemas"`
				Responses map[string]specResponse `yaml:"responses"`
			} `yaml:"components"`
			Paths map[string]yaml.Node `yaml:"paths"`
		}
		b, err := os.ReadFile(file)
		if err != nil {
			t.Fatal(err)
		}
		if err := yaml.Unmarshal(b, &spec); err != nil {
			t.Fatalf("%s: %v", name, err)
		}
		n := spec.Components.Schemas["Error"]
		out, _ := yaml.Marshal(&n)
		if first == "" {
			first = string(out)
		}
		if string(out) != first || !strings.Contains(string(out), "RFC 9457") {
			t.Errorf("%s: its Error schema differs from the other services'", name)
		}
		for path, item := range spec.Paths {
			var methods map[string]yaml.Node
			if err := item.Decode(&methods); err != nil {
				t.Fatalf("%s: %s: %v", name, path, err)
			}
			for method, node := range methods {
				var op struct {
					Responses map[string]specResponse `yaml:"responses"`
				}
				if method == "parameters" || node.Decode(&op) != nil {
					continue
				}
				for status, r := range op.Responses {
					if status[0] != '4' && status[0] != '5' {
						continue
					}
					if r.Ref != "" {
						r = spec.Components.Responses[r.Ref[strings.LastIndex(r.Ref, "/")+1:]]
					}
					want := apierr.ContentType
					if strings.HasPrefix(path, "/fdsnws/") {
						want = "text/plain"
						if status == "404" {
							continue
						}
					}
					if _, ok := r.Content[want]; !ok || len(r.Content) != 1 {
						t.Errorf("%s: %s %s %s is not described as %s", name, method, path, status, want)
					}
				}
			}
		}
	}
}
