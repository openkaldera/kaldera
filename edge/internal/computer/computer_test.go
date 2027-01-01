package computer

import (
	"os"
	"path/filepath"
	"runtime"
	"strconv"
	"testing"
	"time"
)

func write(t *testing.T, root string, files map[string]string) {
	t.Helper()
	for name, text := range files {
		p := filepath.Join(root, name)
		if err := os.MkdirAll(filepath.Dir(p), 0o755); err != nil {
			t.Fatal(err)
		}
		if err := os.WriteFile(p, []byte(text), 0o644); err != nil {
			t.Fatal(err)
		}
	}
}

func TestCPUIsBetweenTwoReads(t *testing.T) {
	root := t.TempDir()
	m := &Meter{proc: root, sys: root, now: time.Now}
	write(t, root, map[string]string{"stat": "cpu  100 0 100 700 100 0 0 0 50 0\ncpu0 1 1 1 1\n"})
	if p := m.cpu(); p != nil {
		t.Fatalf("first read gave %v", *p)
	}
	// 30 busy ticks of 100; guest time is not counted twice.
	write(t, root, map[string]string{"stat": "cpu  120 0 110 760 110 0 0 0 70 0\n"})
	if p := m.cpu(); p == nil || *p != 30 {
		t.Fatalf("got %v, want 30", p)
	}
	write(t, root, map[string]string{"stat": "cpu  1 0 1 1 1 0 0 0\n"}) // counters began again
	if p := m.cpu(); p != nil {
		t.Fatalf("counters that went back gave %v", *p)
	}
}

func TestMemoryCountsCachesAsFree(t *testing.T) {
	used, total := memory([]byte("MemTotal:        1000 kB\nMemFree:          100 kB\nMemAvailable:     600 kB\nCached:  500 kB\n"))
	if used != 400<<10 || total != 1000<<10 {
		t.Fatalf("used %d of %d", used, total)
	}
	if used, total = memory([]byte("nonsense")); used != 0 || total != 0 {
		t.Fatalf("unreadable memory gave %d of %d", used, total)
	}
}

func TestTemperatureIsTheHottestZoneThatWorks(t *testing.T) {
	root := t.TempDir()
	m := &Meter{proc: root, sys: root, now: time.Now}
	if m.temperature() != nil {
		t.Fatal("no zone, yet a temperature")
	}
	write(t, root, map[string]string{"class/thermal/thermal_zone0/temp": "48312\n", "class/thermal/thermal_zone1/temp": "55100\n",
		"class/thermal/thermal_zone2/temp": "-274000\n", "class/thermal/thermal_zone3/temp": "0\n"})
	if c := m.temperature(); c == nil || *c != 55.1 {
		t.Fatalf("got %v, want 55.1", c)
	}
}

func TestReadOnThisComputer(t *testing.T) {
	c := New(t.TempDir()).Read()
	if c.DiskTotal <= 0 || c.DiskUsed < 0 || c.DiskUsed > c.DiskTotal || c.Cores < 1 || c.AgentMemory <= 0 {
		t.Fatalf("%+v", c)
	}
	if c.MemoryTotal <= 0 || c.MemoryUsed <= 0 || c.MemoryUsed > c.MemoryTotal || c.UptimeSeconds <= 0 {
		t.Fatalf("%s: %+v", runtime.GOOS, c)
	}
}

func TestResidentOfAProcessThatIsGone(t *testing.T) {
	root := t.TempDir()
	if runtime.GOOS == "darwin" {
		t.Skip("reads /proc")
	}
	write(t, root, map[string]string{strconv.Itoa(7) + "/statm": "900 10 5 1 0 50 0\n"})
	m := &Meter{proc: root}
	if got := m.resident(7); got != int64(10*os.Getpagesize()) {
		t.Fatalf("got %d", got)
	}
	if got := m.resident(8); got != 0 {
		t.Fatalf("no such process, got %d", got)
	}
}
