package exercises

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/http"
	"net/url"
	"os"
	"slices"
	"strings"
	"time"

	"github.com/openkaldera/kaldera/platform/internal/inventory"
	"github.com/openkaldera/kaldera/shared/mseed3"
)

var sourceIDs = []string{"registry", "ingest", "fdsnws", "alarms", "events", "aviation", "broadcast", "obslog", "gas"}

// Sources are the ids of the services this one can read or write.
func Sources() []string { return slices.Clone(sourceIDs) }

// Platform calls the copy's other services with this service's own token.
type Platform struct {
	URLs      map[string]string // by source id
	TokenFile string
	Client    *http.Client
}

var errNotConfigured = errors.New("not configured")

func (p *Platform) has(id string) bool { return p != nil && p.URLs[id] != "" }

func (p *Platform) send(ctx context.Context, source, method, path, kind string, body io.Reader) ([]byte, error) {
	if !p.has(source) {
		return nil, errNotConfigured
	}
	tok, err := os.ReadFile(p.TokenFile)
	if err != nil {
		return nil, err
	}
	ctx, cancel := context.WithTimeout(ctx, 20*time.Second)
	defer cancel()
	req, err := http.NewRequestWithContext(ctx, method, strings.TrimRight(p.URLs[source], "/")+path, body)
	if err != nil {
		return nil, err
	}
	req.Header.Set("Authorization", "Bearer "+strings.TrimSpace(string(tok)))
	if kind != "" {
		req.Header.Set("Content-Type", kind)
	}
	client := p.Client
	if client == nil {
		client = http.DefaultClient
	}
	res, err := client.Do(req)
	if err != nil {
		return nil, fmt.Errorf("%s does not answer", source)
	}
	defer res.Body.Close()
	b, err := io.ReadAll(io.LimitReader(res.Body, 64<<20))
	if err != nil {
		return nil, err
	}
	if res.StatusCode >= 300 {
		var problem struct {
			Detail string `json:"detail"`
		}
		_ = json.Unmarshal(b, &problem)
		return nil, fmt.Errorf("%s answered %d: %s", source, res.StatusCode, problem.Detail)
	}
	return b, nil
}

func (p *Platform) get(ctx context.Context, source, path string, out any) error {
	b, err := p.send(ctx, source, http.MethodGet, path, "", nil)
	if err != nil {
		return err
	}
	return json.Unmarshal(b, out)
}

func (p *Platform) post(ctx context.Context, source, path string, in any) error {
	b, err := json.Marshal(in)
	if err != nil {
		return err
	}
	_, err = p.send(ctx, source, http.MethodPost, path, "application/json", bytes.NewReader(b))
	return err
}

// Volcano is where a run plays.
type Volcano struct {
	ID         string  `json:"id"`
	Name       string  `json:"display_name"`
	Lat        float64 `json:"lat"`
	Lon        float64 `json:"lon"`
	ElevationM float64 `json:"elevation_m"`
}

func (p *Platform) volcano(ctx context.Context, id string) (*Volcano, error) {
	var net struct {
		Volcanoes []struct {
			ID        string `json:"id"`
			Name      string `json:"display_name"`
			Placement *struct {
				Kind string  `json:"kind"`
				Lat  float64 `json:"lat"`
				Lon  float64 `json:"lon"`
				Elev float64 `json:"elevation_m"`
			} `json:"placement"`
		} `json:"volcanoes"`
	}
	if err := p.get(ctx, "registry", "/v1/network", &net); err != nil {
		return nil, err
	}
	for _, v := range net.Volcanoes {
		if v.ID == id && v.Placement != nil && v.Placement.Kind == "geo" {
			return &Volcano{ID: v.ID, Name: v.Name, Lat: v.Placement.Lat, Lon: v.Placement.Lon, ElevationM: v.Placement.Elev}, nil
		}
	}
	return nil, nil
}

// stream is one waveform channel the copy's stations have.
type stream struct {
	sid, station string
	comp         byte // the synth package's component: 'F' for infrasound
	rate         float64
	lat, lon     float64
	elevM        float64
}

func (p *Platform) streams(ctx context.Context, now time.Time) ([]stream, error) {
	var inv inventory.Inventory
	if err := p.get(ctx, "registry", "/v1/inventory", &inv); err != nil {
		return nil, err
	}
	var out []stream
	for _, n := range inv.Networks {
		for _, st := range n.Stations {
			if st.HomeRegion != "" {
				continue
			}
			for _, x := range st.Streams {
				if x.Kind != inventory.KindWaveform || x.SampleRate < 20 || (x.End != nil && x.End.Before(now)) || (x.Start != nil && x.Start.After(now)) {
					continue
				}
				id, err := mseed3.ParseSID(x.SID)
				if err != nil || len(id.Channel) < 3 {
					continue
				}
				comp := id.Channel[len(id.Channel)-1]
				if strings.HasSuffix(id.Channel, "DF") {
					comp = 'F'
				}
				out = append(out, stream{sid: x.SID, station: st.Code, comp: comp, rate: x.SampleRate, lat: st.Latitude, lon: st.Longitude, elevM: st.ElevationM})
			}
		}
	}
	return out, nil
}

// recorded reads a stretch of the archive.
func (p *Platform) recorded(ctx context.Context, sid string, from, to time.Time) ([]*mseed3.Record, error) {
	q := url.Values{"sid": {sid}, "start": {from.UTC().Format(time.RFC3339Nano)}, "end": {to.UTC().Format(time.RFC3339Nano)}, "format": {"miniseed3"}}
	b, err := p.send(ctx, "fdsnws", http.MethodGet, "/v1/export?"+q.Encode(), "", nil)
	if err != nil {
		return nil, err
	}
	var out []*mseed3.Record
	for len(b) > 0 {
		r, n, err := mseed3.Decode(b)
		if err != nil {
			return nil, err
		}
		out, b = append(out, r), b[n:]
	}
	return out, nil
}
