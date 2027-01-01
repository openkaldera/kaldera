package main

import (
	"context"
	"log/slog"
	"net/http"
	"strconv"
	"time"

	"github.com/openkaldera/kaldera/contracts/go/wire"
	"github.com/openkaldera/kaldera/platform/internal/apierr"
	"github.com/openkaldera/kaldera/platform/internal/devicestore"
)

const (
	maxComputerHours   = int(devicestore.ComputerHistoryKept / time.Hour)
	computerHistoryMax = 300 // about how many steps an answer has
)

// heartbeatComputer drops what a station cannot have measured.
func heartbeatComputer(c *wire.ComputerStatus) *wire.ComputerStatus {
	if c == nil {
		return nil
	}
	if p := c.CPUPercent; p != nil && (*p < 0 || *p > 100) {
		c.CPUPercent = nil
	}
	if t := c.TemperatureC; t != nil && (*t < -60 || *t > 150) {
		c.TemperatureC = nil
	}
	if c.MemoryUsed < 0 || c.MemoryUsed > c.MemoryTotal {
		c.MemoryUsed, c.MemoryTotal = 0, 0
	}
	if c.DiskUsed < 0 || c.DiskUsed > c.DiskTotal {
		c.DiskUsed, c.DiskTotal = 0, 0
	}
	c.Cores, c.Load1 = max(0, c.Cores), max(0, c.Load1)
	c.UptimeSeconds, c.AgentMemory = max(0, c.UptimeSeconds), max(0, c.AgentMemory)
	return c
}

// computerStep is the shortest round step that keeps an answer to computerHistoryMax steps.
func computerStep(hours int) time.Duration {
	for _, minutes := range []int{1, 2, 5, 10, 15, 30, 60} {
		if hours*60/minutes <= computerHistoryMax {
			return time.Duration(minutes) * time.Minute
		}
	}
	return 2 * time.Hour
}

func (s *service) computerHistory(w http.ResponseWriter, r *http.Request) {
	id := r.PathValue("id")
	if _, ok := s.requireStation(w, r, "device.stations.getStatus", id); !ok {
		return
	}
	hours := 24
	if v := r.URL.Query().Get("hours"); v != "" {
		var err error
		if hours, err = strconv.Atoi(v); err != nil || hours < 1 || hours > maxComputerHours {
			apierr.Error(w, "hours must be between 1 and "+strconv.Itoa(maxComputerHours), http.StatusBadRequest)
			return
		}
	}
	step := computerStep(hours)
	samples, err := s.store.ComputerHistory(r.Context(), id, time.Now().Add(-time.Duration(hours)*time.Hour), step)
	if err != nil {
		apierr.Error(w, "state unavailable", http.StatusServiceUnavailable)
		return
	}
	writeJSON(w, map[string]any{"station_id": id, "step_seconds": int(step / time.Second), "samples": samples, "disk_forecast": s.disk(id).now})
}

func (s *service) pruneComputerEvery(ctx context.Context, every time.Duration) {
	for {
		if err := s.store.PruneComputer(ctx, time.Now()); err != nil {
			slog.Warn("computer history not pruned", "err", err)
		}
		select {
		case <-ctx.Done():
			return
		case <-time.After(every):
		}
	}
}
