// Package observations reads a station's channels from the data API, for services that keep their own copy.
package observations

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"net/http"
	"net/url"
	"os"
	"slices"
	"strconv"
	"strings"
	"time"
)

const (
	// limit is the most the data API returns at once.
	limit = 10000
	// shortest is the window that is not split further, however full it comes back.
	shortest = time.Second
)

type Sample struct {
	At    time.Time
	Value float64
	Unit  string
}

type Client struct {
	URL string
	// TokenFile holds the service token; read on every use, so it may be rotated.
	TokenFile string
	HTTP      *http.Client
}

var defaultHTTP = &http.Client{Timeout: 15 * time.Second}

// Fetch is every sample of a channel in [from, to), earliest first.
func (c *Client) Fetch(ctx context.Context, station, channel string, from, to time.Time) ([]Sample, error) {
	b, err := os.ReadFile(c.TokenFile)
	tok := strings.TrimSpace(string(b))
	if err != nil || tok == "" {
		return nil, errors.New("no service token")
	}
	out, err := c.window(ctx, tok, station, channel, from, to)
	if err != nil {
		return nil, err
	}
	slices.SortStableFunc(out, func(a, b Sample) int { return a.At.Compare(b.At) })
	return out, nil
}

func (c *Client) window(ctx context.Context, tok, station, channel string, from, to time.Time) ([]Sample, error) {
	got, err := c.page(ctx, tok, station, channel, from, to)
	if err != nil || len(got) < limit || to.Sub(from) <= shortest {
		return got, err
	}
	middle := from.Add(to.Sub(from) / 2)
	first, err := c.window(ctx, tok, station, channel, from, middle)
	if err != nil {
		return nil, err
	}
	second, err := c.window(ctx, tok, station, channel, middle, to)
	return append(first, second...), err
}

func (c *Client) page(ctx context.Context, tok, station, channel string, from, to time.Time) ([]Sample, error) {
	q := url.Values{"station": {station}, "channel": {channel}, "from": {from.UTC().Format(time.RFC3339Nano)}, "to": {to.UTC().Format(time.RFC3339Nano)},
		"limit": {strconv.Itoa(limit)}}
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, strings.TrimRight(c.URL, "/")+"/v1/observations?"+q.Encode(), nil)
	if err != nil {
		return nil, err
	}
	req.Header.Set("Authorization", "Bearer "+tok)
	hc := c.HTTP
	if hc == nil {
		hc = defaultHTTP
	}
	res, err := hc.Do(req)
	if err != nil {
		return nil, errors.New("the data API cannot be reached")
	}
	defer res.Body.Close()
	if res.StatusCode != http.StatusOK {
		return nil, fmt.Errorf("the data API answered %d", res.StatusCode)
	}
	var body struct {
		Items []struct {
			Time  time.Time `json:"time"`
			Value float64   `json:"value"`
			Unit  string    `json:"unit"`
		} `json:"items"`
	}
	if err := json.NewDecoder(res.Body).Decode(&body); err != nil {
		return nil, err
	}
	out := make([]Sample, len(body.Items))
	for i, it := range body.Items {
		out[i] = Sample{At: it.Time.UTC(), Value: it.Value, Unit: it.Unit}
	}
	return out, nil
}

// Increments turns a running total into what was added at each sample. A total that falls was reset, and counts from
// zero again. The first sample only sets the start.
func Increments(total []Sample) []Sample {
	if len(total) < 2 {
		return nil
	}
	out := make([]Sample, 0, len(total)-1)
	for i, s := range total[1:] {
		if before := total[i].Value; s.Value >= before {
			s.Value -= before
		}
		out = append(out, s)
	}
	return out
}
