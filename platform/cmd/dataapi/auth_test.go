package main

import (
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"strings"
	"testing"

	"github.com/openkaldera/kaldera/platform/internal/auth"
	"github.com/openkaldera/kaldera/platform/internal/authz"
	"github.com/openkaldera/kaldera/platform/internal/authz/authztest"
	"github.com/openkaldera/kaldera/platform/internal/dataaccess"
)

func testAPI(t *testing.T) *api {
	t.Helper()
	dir := t.TempDir()
	path := filepath.Join(dir, "tokens.json")
	os.WriteFile(path, []byte(`[{"token":"viewer-st01-001","principal":"user:v@example.org"},
		{"token":"nobody-token-01","principal":"user:n@example.org"},
		{"token":"downloader-st01","principal":"user:d@example.org"}]`), 0o600)
	store, err := auth.LoadTokens(path)
	if err != nil {
		t.Fatal(err)
	}
	az := authztest.New(t,
		authz.Tuple{User: authz.Platform, Relation: "parent", Object: "volcano:v1"},
		authz.Tuple{User: "volcano:v1", Relation: "parent", Object: "station:ST01"},
		authz.Tuple{User: "volcano:v1", Relation: "parent", Object: "station:ST02"},
		authz.Tuple{User: "station:ST01", Relation: "parent", Object: "stream:XX_ST01_CM_Y_I_V"},
		authz.Tuple{User: "station:ST02", Relation: "parent", Object: "stream:XX_ST02_CM_Y_I_V"},
		authz.Tuple{User: "user:v@example.org", Relation: "viewer", Object: "station:ST01"},
		authz.Tuple{User: "user:d@example.org", Relation: "data_downloader", Object: "station:ST01"},
	)
	return &api{auth: store, authz: az, access: dataaccess.New(az)}
}

func TestReadAccess(t *testing.T) {
	a := testAPI(t)
	type tc struct {
		name, token string
		station     string
		sids        []string
		want        int
	}
	for _, c := range []tc{
		{"own station", "viewer-st01-001", "ST01", nil, 200},
		{"other station", "viewer-st01-001", "ST02", nil, 403},
		{"no grants", "nobody-token-01", "ST01", nil, 403},
		{"no token", "", "ST01", nil, 401},
		{"own stream", "viewer-st01-001", "", []string{"FDSN:XX_ST01_CM_Y_I_V"}, 200},
		{"one stream not readable", "viewer-st01-001", "", []string{"FDSN:XX_ST01_CM_Y_I_V", "FDSN:XX_ST02_CM_Y_I_V"}, 403},
	} {
		w := httptest.NewRecorder()
		r := httptest.NewRequest("GET", "/", nil)
		if c.token != "" {
			r.Header.Set("Authorization", "Bearer "+c.token)
		}
		var ok bool
		if c.sids != nil {
			ok = a.canReadStreams(w, r, c.sids...)
		} else {
			ok = a.canReadStation(w, r, c.station)
		}
		if ok {
			w.Code = 200
		}
		if w.Code != c.want {
			t.Errorf("%s: %d, want %d", c.name, w.Code, c.want)
		}
	}
}

func TestDownloadAccess(t *testing.T) {
	a := testAPI(t)
	for _, c := range []struct {
		name, token, station string
		want                 int
		viewOnly             bool
	}{
		{"viewer", "viewer-st01-001", "ST01", 403, true},
		{"downloader", "downloader-st01", "ST01", 200, false},
		{"downloader of another station", "downloader-st01", "ST02", 403, false},
		{"no grants", "nobody-token-01", "ST01", 403, false},
	} {
		for what, check := range map[string]func(http.ResponseWriter, *http.Request) bool{
			"readings": func(w http.ResponseWriter, r *http.Request) bool { return a.canDownloadStation(w, r, c.station) },
			"files": func(w http.ResponseWriter, r *http.Request) bool {
				return a.canDownloadStream(w, r, "FDSN:XX_"+c.station+"_CM_Y_I_V")
			},
		} {
			w := httptest.NewRecorder()
			r := httptest.NewRequest("GET", "/", nil)
			r.Header.Set("Authorization", "Bearer "+c.token)
			if check(w, r) != (c.want == 200) || w.Code != c.want || strings.Contains(w.Body.String(), "not download") != c.viewOnly {
				t.Errorf("%s, %s: %d %s", c.name, what, w.Code, w.Body)
			}
		}
	}
}

func TestCatalogNeedsSignIn(t *testing.T) {
	a := testAPI(t)
	w := httptest.NewRecorder()
	r := httptest.NewRequest("GET", "/v1/catalog", nil)
	r.Header.Set("Authorization", "Bearer nobody-token-01")
	a.catalog(w, r)
	if w.Code != 200 || !strings.Contains(w.Body.String(), `"name":"rsam"`) {
		t.Fatalf("%d %s", w.Code, w.Body)
	}
	w = httptest.NewRecorder()
	a.catalog(w, httptest.NewRequest("GET", "/v1/catalog", nil))
	if w.Code != 401 {
		t.Fatalf("anonymous: %d", w.Code)
	}
}
