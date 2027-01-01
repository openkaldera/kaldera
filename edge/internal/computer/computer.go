// Package computer measures the computer the agent runs on, for the heartbeat: processor, memory, the disk of the data
// directory, temperature, load and uptime. What cannot be read is left out.
package computer

import (
	"bytes"
	"os"
	"path/filepath"
	"runtime"
	"strconv"
	"strings"
	"sync"
	"syscall"
	"time"

	"github.com/openkaldera/kaldera/contracts/go/wire"
)

// Meter reads the measurements. CPU use is between two reads, so the first has none.
type Meter struct {
	proc, sys, dir string
	now            func() time.Time

	mu          sync.Mutex
	busy, all   uint64
	hasPrevious bool
}

// New measures the disk that holds dir.
func New(dir string) *Meter { return &Meter{proc: "/proc", sys: "/sys", dir: dir, now: time.Now} }

func (m *Meter) Read() *wire.ComputerStatus {
	m.mu.Lock()
	defer m.mu.Unlock()
	c := &wire.ComputerStatus{Cores: runtime.NumCPU(), AgentMemory: m.resident(os.Getpid())}
	c.DiskUsed, c.DiskTotal = disk(m.dir)
	if runtime.GOOS == "darwin" {
		m.readDarwin(c)
		return c
	}
	c.CPUPercent = m.cpu()
	c.MemoryUsed, c.MemoryTotal = memory(m.file("meminfo"))
	if f := bytes.Fields(m.file("loadavg")); len(f) > 0 {
		c.Load1, _ = strconv.ParseFloat(string(f[0]), 64)
	}
	if f := bytes.Fields(m.file("uptime")); len(f) > 0 {
		s, _ := strconv.ParseFloat(string(f[0]), 64)
		c.UptimeSeconds = int64(s)
	}
	c.TemperatureC = m.temperature()
	return c
}

// Resident is the memory process pid holds, in bytes, or 0.
func Resident(pid int) int64 { return New("").resident(pid) }

func (m *Meter) file(name string) []byte {
	b, _ := os.ReadFile(filepath.Join(m.proc, name))
	return b
}

func (m *Meter) resident(pid int) int64 {
	if pid <= 0 {
		return 0
	}
	if runtime.GOOS == "darwin" {
		return residentDarwin(pid)
	}
	f := bytes.Fields(m.file(filepath.Join(strconv.Itoa(pid), "statm")))
	if len(f) < 2 {
		return 0
	}
	pages, _ := strconv.ParseInt(string(f[1]), 10, 64)
	return pages * int64(os.Getpagesize())
}

func (m *Meter) cpu() *float64 {
	busy, all, ok := cpuTimes(m.file("stat"))
	if !ok {
		return nil
	}
	lastBusy, lastAll, had := m.busy, m.all, m.hasPrevious
	m.busy, m.all, m.hasPrevious = busy, all, true
	if !had || all <= lastAll || busy < lastBusy {
		return nil
	}
	p := min(100, 100*float64(busy-lastBusy)/float64(all-lastAll))
	return &p
}

// cpuTimes reads the first line of /proc/stat: user, nice, system, idle, iowait, irq, softirq and steal, in ticks since
// the computer started. Guest time, which follows, is already part of user time.
func cpuTimes(stat []byte) (busy, all uint64, ok bool) {
	line, _, _ := strings.Cut(string(stat), "\n")
	f := strings.Fields(line)
	if len(f) < 6 || f[0] != "cpu" {
		return 0, 0, false
	}
	for i, s := range f[1:min(len(f), 9)] {
		n, err := strconv.ParseUint(s, 10, 64)
		if err != nil {
			return 0, 0, false
		}
		all += n
		if i != 3 && i != 4 {
			busy += n
		}
	}
	return busy, all, true
}

// memory counts what programs cannot get as used: caches that the system would give up are free.
func memory(meminfo []byte) (used, total int64) {
	var available int64
	for line := range strings.Lines(string(meminfo)) {
		f := strings.Fields(line)
		if len(f) < 2 {
			continue
		}
		kb, _ := strconv.ParseInt(f[1], 10, 64)
		switch f[0] {
		case "MemTotal:":
			total = kb << 10
		case "MemAvailable:":
			available = kb << 10
		}
	}
	if total == 0 || available == 0 {
		return 0, 0
	}
	return max(0, total-available), total
}

// temperature is that of the hottest thermal zone, or nil on a computer without one.
func (m *Meter) temperature() *float64 {
	zones, _ := filepath.Glob(filepath.Join(m.sys, "class/thermal/thermal_zone*/temp"))
	var hottest *float64
	for _, z := range zones {
		b, err := os.ReadFile(z)
		if err != nil {
			continue
		}
		milli, err := strconv.ParseFloat(strings.TrimSpace(string(b)), 64)
		// A zone that is switched off reads 0 or an impossible value.
		if c := milli / 1000; err == nil && c != 0 && c > -60 && c < 150 && (hottest == nil || c > *hottest) {
			hottest = &c
		}
	}
	return hottest
}

// disk counts the space kept for the system as neither used nor available, as df does.
func disk(dir string) (used, total int64) {
	var st syscall.Statfs_t
	if dir == "" || syscall.Statfs(dir, &st) != nil {
		return 0, 0
	}
	size := int64(st.Bsize)
	used = int64(st.Blocks-st.Bfree) * size
	return used, used + int64(st.Bavail)*size
}
