package command

import (
	"encoding/json"
	"io"
	"net/http"
	"os"
	"path/filepath"
	"strings"
	"testing"
	"time"

	"github.com/openkaldera/kaldera/cli/internal/client"
)

const waveStreamsAnswer = `{"streams":[
	{"sid":"FDSN:XX_ST01_00_H_H_Z","network":"XX","station":"ST01","location":"00","channel":"HHZ","kind":"waveform","sample_rate":100,"downloadable":true},
	{"sid":"FDSN:XX_ST01_00_H_H_E","network":"XX","station":"ST01","location":"00","channel":"HHE","kind":"waveform","sample_rate":100,"downloadable":true},
	{"sid":"FDSN:XX_ST01__L_O_G","network":"XX","station":"ST01","location":"","channel":"LOG","kind":"log","sample_rate":0,"downloadable":true},
	{"sid":"FDSN:XX_ST02_00_H_H_Z","network":"XX","station":"ST02","location":"00","channel":"HHZ","kind":"waveform","sample_rate":100,"downloadable":false}]}`

func waveWorld(t *testing.T, now string) *world {
	w := newWorld(t)
	at, err := time.Parse(time.RFC3339, now)
	if err != nil {
		t.Fatal(err)
	}
	w.env.Now = func() time.Time { return at }
	err = w.store.Update(func(c *client.Credentials) {
		s := c.Sessions[w.url]
		s.ExpiresAt = at.Add(time.Hour)
		c.Sessions[w.url] = s
	})
	if err != nil {
		t.Fatal(err)
	}
	old := retryWait
	retryWait = 0
	t.Cleanup(func() { retryWait = old })
	w.mux.HandleFunc("GET /api/fdsnws/v1/streams", func(rw http.ResponseWriter, _ *http.Request) { answer(rw, 200, waveStreamsAnswer) })
	return w
}

func names(t *testing.T, dir string) string {
	t.Helper()
	entries, err := os.ReadDir(dir)
	if err != nil {
		t.Fatal(err)
	}
	out := []string{}
	for _, e := range entries {
		out = append(out, e.Name())
	}
	return strings.Join(out, " ")
}

func TestWaveformsListShowsGaps(t *testing.T) {
	w := waveWorld(t, "2027-01-10T00:00:00Z")
	w.mux.HandleFunc("GET /api/fdsnws/fdsnws/availability/1/query", func(rw http.ResponseWriter, r *http.Request) {
		if q := r.URL.Query(); q.Get("station") != "ST01" || q.Get("starttime") != "2027-01-01T00:00:00Z" || q.Get("endtime") != "2027-01-03T00:00:00Z" {
			t.Errorf("asked for %v", q)
		}
		answer(rw, 200, `{"datasources":[{"network":"XX","station":"ST01","location":"00","channel":"HHZ","timespans":[
			["2026-12-31T23:59:58Z","2027-01-01T12:00:00Z"],["2027-01-02T00:00:00Z","2027-01-03T00:00:01Z"]]}]}`)
	})
	code, out, errs := w.run("", "waveforms", "list", "st01", "--channel", "hh?", "--from", "2027-01-01", "--to", "2027-01-02")
	if code != 0 || !strings.Contains(out, "75.0%") || strings.Contains(out, "LOG") || strings.Contains(out, "ST02") {
		t.Fatalf("%d %q %q", code, out, errs)
	}
	for _, line := range strings.Split(out, "\n") {
		if strings.Contains(line, "HHE") && !strings.Contains(line, "no data") {
			t.Errorf("%q", line)
		}
	}
	if code, _, errs := w.run("", "waveforms", "list", "ST09"); code != 1 || !strings.Contains(errs, "ST09") {
		t.Errorf("unknown station: %d %q", code, errs)
	}
}

func TestWaveformsDownloadByDayAndResume(t *testing.T) {
	w := waveWorld(t, "2027-01-03T06:00:00Z")
	asked := map[string]int{}
	cut := true
	w.mux.HandleFunc("GET /api/fdsnws/v1/export", func(rw http.ResponseWriter, r *http.Request) {
		q := r.URL.Query()
		asked[q.Get("start")]++
		switch q.Get("start") {
		case "2027-01-01T00:00:00Z":
			if q.Get("sid") != "FDSN:XX_ST01_00_H_H_Z" || q.Get("end") != "2027-01-02T00:00:00Z" || q.Get("format") != "miniseed" {
				t.Errorf("asked for %v", q)
			}
			io.WriteString(rw, "first")
			if cut { // the archive failed part-way
				cut = false
				_ = http.NewResponseController(rw).Flush()
				panic(http.ErrAbortHandler)
			}
		case "2027-01-02T00:00:00Z":
			rw.WriteHeader(204)
		default:
			io.WriteString(rw, "today")
		}
	})
	dir := filepath.Join(t.TempDir(), "out")
	get := func(more ...string) (int, string, string) {
		return w.run("", append([]string{"waveforms", "download", "ST01", "--channel", "HHZ", "--from", "2027-01-01", "--to", "2027-01-05", "--dir", dir}, more...)...)
	}
	code, out, errs := get()
	if code != 0 || !strings.Contains(errs, "2 saved") || !strings.Contains(errs, "1 without data") {
		t.Fatalf("%d %q %q", code, out, errs)
	}
	if got := names(t, dir); got != "XX.ST01.00.HHZ.D.2027.001.mseed XX.ST01.00.HHZ.D.2027.003.mseed" {
		t.Fatalf("files: %s", got)
	}
	if b, _ := os.ReadFile(filepath.Join(dir, "XX.ST01.00.HHZ.D.2027.001.mseed")); string(b) != "first" {
		t.Errorf("the file cut short was kept: %q", b)
	}
	if asked["2027-01-01T00:00:00Z"] != 2 || asked["2027-01-04T00:00:00Z"] != 0 {
		t.Errorf("asked %v", asked)
	}
	// Again: the first day is there, and the day that was not over is fetched once more.
	code, out, errs = get("--json")
	var files []waveFile
	if err := json.Unmarshal([]byte(out), &files); err != nil || code != 0 || len(files) != 3 {
		t.Fatalf("%d %v %q %q", code, err, out, errs)
	}
	if files[0].State != "kept" || files[1].State != "empty" || files[2].State != "saved" || asked["2027-01-01T00:00:00Z"] != 2 {
		t.Errorf("%+v, asked %v", files, asked)
	}
	if code, _, _ := get("--overwrite"); code != 0 || asked["2027-01-01T00:00:00Z"] != 3 {
		t.Errorf("overwrite: %d, asked %v", code, asked)
	}
}

func TestWaveformsDownloadFailures(t *testing.T) {
	w := waveWorld(t, "2027-01-10T00:00:00Z")
	status := map[string]int{"2027-01-01T00:00:00Z": 502, "2027-01-02T00:00:00Z": 200}
	w.mux.HandleFunc("GET /api/fdsnws/v1/export", func(rw http.ResponseWriter, r *http.Request) {
		if s := status[r.URL.Query().Get("start")]; s != 200 {
			answer(rw, s, `{"detail":"the archive is down"}`)
			return
		}
		io.WriteString(rw, "data")
	})
	dir := t.TempDir()
	run := func(args ...string) (int, string) {
		code, _, errs := w.run("", append([]string{"waveforms", "download", "--dir", dir}, args...)...)
		return code, errs
	}
	if code, errs := run("XX.ST01.00.HHZ", "--from", "2027-01-01", "--to", "2027-01-02"); code != 1 || !strings.Contains(errs, "archive is down") || !strings.Contains(errs, "1 files failed") {
		t.Errorf("one day failed: %d %q", code, errs)
	}
	if got := names(t, dir); got != "XX.ST01.00.HHZ.D.2027.002.mseed" {
		t.Errorf("files: %s", got)
	}
	if code, errs := run("ST02", "--from", "2027-01-02"); code != 1 || !strings.Contains(errs, "not download") {
		t.Errorf("view only: %d %q", code, errs)
	}
	status["2027-01-02T00:00:00Z"] = 403
	if code, errs := run("ST01", "--from", "2027-01-02", "--overwrite"); code != 1 || strings.Count(errs, "archive is down") != 1 {
		t.Errorf("refused: %d %q", code, errs)
	}
	for _, args := range [][]string{{"ST01"}, {"--from", "2027-01-01"}, {"ST01", "--from", "1 Jan"}, {"ST01", "--from", "2027-01-02", "--to", "2027-01-01"},
		{"ST01", "--from", "2027-01-01T10:00:00Z"}, {"ST01", "--from", "2027-02-01"}, {"ST01", "--from", "2027-01-01", "--format", "sac"}} {
		if code, errs := run(args...); code != 2 {
			t.Errorf("%v: %d %q", args, code, errs)
		}
	}
}

func TestWaveFileNames(t *testing.T) {
	s := waveStream{Network: "XX", Station: "ST01", Channel: "HHZ"}
	at := time.Date(2027, 2, 1, 10, 0, 0, 0, time.UTC)
	if got, err := fileName(s, period{at, at.Add(10 * time.Minute)}, "csv"); err != nil || got != "XX.ST01..HHZ.20270201T100000Z_20270201T101000Z.csv" {
		t.Errorf("%s %v", got, err)
	}
	s.Station = "../ST01"
	if got, err := fileName(s, period{at, at.Add(time.Minute)}, "csv"); err == nil {
		t.Errorf("a code left the folder: %s", got)
	}
	if got := (period{at, at.Add(40 * time.Hour)}).days(); len(got) != 3 || !got[1].start.Equal(at.Truncate(day).Add(day)) || got[1].end.Sub(got[1].start) != day {
		t.Errorf("%v", got)
	}
}
