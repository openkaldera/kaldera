// Package obszone reads the observatory's time zone, which an administrator sets in the platform settings (IAM).
package obszone

import (
	"context"
	"encoding/json"
	"fmt"
	"io"
	"net/http"
	"strings"
	"sync"
	"time"
	_ "time/tzdata"
)

var locations sync.Map

// Load finds an IANA time zone. It refuses "" and "Local", which name no zone of their own.
func Load(name string) (*time.Location, bool) {
	if l, ok := locations.Load(name); ok {
		return l.(*time.Location), true
	}
	if name == "" || name == "Local" {
		return nil, false
	}
	l, err := time.LoadLocation(name)
	if err != nil {
		return nil, false
	}
	locations.Store(name, l)
	return l, true
}

// Fetch asks IAM for the observatory's zone; an observatory that has not set one counts in UTC.
func Fetch(ctx context.Context, iam string) (string, error) {
	ctx, cancel := context.WithTimeout(ctx, 5*time.Second)
	defer cancel()
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, strings.TrimRight(iam, "/")+"/v1/settings/public", nil)
	if err != nil {
		return "", err
	}
	res, err := http.DefaultClient.Do(req)
	if err != nil {
		return "", err
	}
	defer res.Body.Close()
	if res.StatusCode != http.StatusOK {
		return "", fmt.Errorf("IAM answered %d", res.StatusCode)
	}
	var out struct {
		Settings *struct {
			Defaults struct {
				TimeZone string `json:"time_zone"`
			} `json:"defaults"`
		} `json:"settings"`
	}
	if err := json.NewDecoder(io.LimitReader(res.Body, 1<<20)).Decode(&out); err != nil {
		return "", err
	}
	if out.Settings == nil {
		return "", fmt.Errorf("IAM's answer has no settings")
	}
	zone := out.Settings.Defaults.TimeZone
	if zone == "" {
		return "UTC", nil
	}
	if _, ok := Load(zone); !ok {
		return "", fmt.Errorf("unknown time zone %q", zone)
	}
	return zone, nil
}
