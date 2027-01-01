package computer

import (
	"context"
	"os/exec"
	"strconv"
	"strings"
	"time"

	"github.com/openkaldera/kaldera/contracts/go/wire"
)

// Stations run Linux. This gives the local demo on a Mac something to show; macOS has no temperature to read.

func output(name string, args ...string) string {
	ctx, cancel := context.WithTimeout(context.Background(), 2*time.Second)
	defer cancel()
	b, _ := exec.CommandContext(ctx, name, args...).Output()
	return string(b)
}

func (m *Meter) readDarwin(c *wire.ComputerStatus) {
	var percent float64
	processes := strings.Fields(output("ps", "-A", "-o", "%cpu="))
	for _, f := range processes {
		n, _ := strconv.ParseFloat(strings.ReplaceAll(f, ",", "."), 64)
		percent += n
	}
	if len(processes) > 0 {
		percent = min(100, percent/float64(c.Cores))
		c.CPUPercent = &percent
	}
	for line := range strings.Lines(output("sysctl", "hw.memsize", "kern.memorystatus_level", "vm.loadavg", "kern.boottime")) {
		name, value, _ := strings.Cut(strings.TrimSpace(line), ": ")
		f := strings.Fields(value)
		if len(f) == 0 {
			continue
		}
		switch name {
		case "hw.memsize":
			c.MemoryTotal, _ = strconv.ParseInt(f[0], 10, 64)
		case "kern.memorystatus_level":
			if free, err := strconv.ParseInt(f[0], 10, 64); err == nil {
				c.MemoryUsed = c.MemoryTotal / 100 * (100 - free)
			}
		case "vm.loadavg":
			if len(f) > 1 {
				c.Load1, _ = strconv.ParseFloat(strings.ReplaceAll(f[1], ",", "."), 64)
			}
		case "kern.boottime": // { sec = 1796046655, usec = 613491 } ...
			if len(f) > 3 {
				if sec, err := strconv.ParseInt(strings.TrimSuffix(f[3], ","), 10, 64); err == nil {
					c.UptimeSeconds = m.now().Unix() - sec
				}
			}
		}
	}
}

func residentDarwin(pid int) int64 {
	kb, _ := strconv.ParseInt(strings.TrimSpace(output("ps", "-o", "rss=", "-p", strconv.Itoa(pid))), 10, 64)
	return kb << 10
}
