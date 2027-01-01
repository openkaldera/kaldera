package main

import (
	"encoding/json"
	"os"
	"strings"
	"testing"
)

func TestCLIOperationsAreReachable(t *testing.T) {
	ops, err := readOperations("../../..")
	if err != nil {
		t.Fatal(err)
	}
	raw, err := cliOperations(ops)
	if err != nil {
		t.Fatal(err)
	}
	var got []cliOperation
	if err := json.Unmarshal(raw, &got); err != nil {
		t.Fatal(err)
	}
	nginx := ""
	for _, f := range []string{"images/console/nginx.conf", "k8s/components/exercise/nginx.conf"} {
		b, err := os.ReadFile("../../../deploy/" + f)
		if err != nil {
			t.Fatal(err)
		}
		nginx += string(b)
	}
	owner := map[string]string{}
	for _, o := range got {
		if !strings.Contains(nginx, "location /api/"+o.Service+"/") {
			t.Errorf("%s %s: the console does not proxy %s", o.Method, o.Path, o.Service)
		}
		if o.Summary == "" {
			t.Errorf("%s %s has no summary", o.Method, o.Path)
		}
		owner[o.Method+" "+o.Path] += o.Service + " "
	}
	for route, want := range map[string]string{"POST /v1/segments:upload": "ingest ", "GET /v1/segments": "data ", "GET /v1/stations/status": "device "} {
		if owner[route] != want {
			t.Errorf("%s is of %q, want %q", route, owner[route], want)
		}
	}
	if _, err := cliOperations([]Operation{{Service: "platform", Method: "GET", Path: "/v1/new"}}); err == nil {
		t.Error("a path of platform.yaml without a service was accepted")
	}
}

func TestWords(t *testing.T) {
	if got := words("listTaskTemplates"); got != "List task templates" {
		t.Error(got)
	}
}
