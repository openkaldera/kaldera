package devicestore

import (
	"context"
	"time"

	"github.com/openkaldera/kaldera/contracts/go/wire"
)

// ComputerHistoryKept is how far back a station's computer history goes.
const ComputerHistoryKept = 14 * 24 * time.Hour

// DiskUse is the most that was used of a station's disk in one hour, in bytes.
type DiskUse struct {
	Hour        time.Time
	Used, Total int64
}

func highest(a, b *float64) *float64 {
	if a == nil || (b != nil && *b > *a) {
		return b
	}
	return a
}

// add raises each of s's measurements to o's where that is higher.
func add(s *wire.ComputerSample, o wire.ComputerSample) {
	s.CPUPercent, s.TemperatureC = highest(s.CPUPercent, o.CPUPercent), highest(s.TemperatureC, o.TemperatureC)
	s.MemoryUsed, s.MemoryTotal = max(s.MemoryUsed, o.MemoryUsed), max(s.MemoryTotal, o.MemoryTotal)
	s.DiskUsed, s.DiskTotal = max(s.DiskUsed, o.DiskUsed), max(s.DiskTotal, o.DiskTotal)
	s.AgentMemory = max(s.AgentMemory, o.AgentMemory)
}

func stepStart(t time.Time, step time.Duration) time.Time {
	return time.Unix(0, t.UnixNano()/int64(step)*int64(step)).UTC()
}

func (f *File) PutComputer(_ context.Context, id string, at time.Time, c wire.ComputerStatus) error {
	f.mu.Lock()
	defer f.mu.Unlock()
	s := wire.ComputerSample{Time: stepStart(at, time.Minute), CPUPercent: c.CPUPercent, MemoryUsed: c.MemoryUsed, MemoryTotal: c.MemoryTotal,
		DiskUsed: c.DiskUsed, DiskTotal: c.DiskTotal, TemperatureC: c.TemperatureC, AgentMemory: c.AgentMemory}
	h := f.computer[id]
	if n := len(h); n > 0 && !h[n-1].Time.Before(s.Time) {
		add(&h[n-1], s)
		return nil
	}
	f.computer[id] = append(h, s)
	return nil
}

func (f *File) ComputerHistory(_ context.Context, id string, since time.Time, step time.Duration) ([]wire.ComputerSample, error) {
	f.mu.Lock()
	defer f.mu.Unlock()
	out := []wire.ComputerSample{}
	for _, s := range f.computer[id] {
		if s.Time.Before(since) {
			continue
		}
		s.Time = stepStart(s.Time, step)
		if n := len(out); n > 0 && out[n-1].Time.Equal(s.Time) {
			add(&out[n-1], s)
		} else {
			out = append(out, s)
		}
	}
	return out, nil
}

func (f *File) RecentComputer(_ context.Context, window time.Duration) (map[string][]wire.ComputerSample, error) {
	f.mu.Lock()
	defer f.mu.Unlock()
	out := map[string][]wire.ComputerSample{}
	for id, hb := range f.beats {
		for _, s := range f.computer[id] {
			if !s.Time.Before(hb.LastSeen.Add(-window)) {
				out[id] = append(out[id], s)
			}
		}
	}
	return out, nil
}

func (f *File) DiskUseByHour(_ context.Context, since time.Time) (map[string][]DiskUse, error) {
	f.mu.Lock()
	defer f.mu.Unlock()
	out := map[string][]DiskUse{}
	for id, samples := range f.computer {
		var h []DiskUse
		for _, s := range samples {
			if s.DiskTotal <= 0 || s.Time.Before(since) {
				continue
			}
			hour := stepStart(s.Time, time.Hour)
			if n := len(h); n > 0 && h[n-1].Hour.Equal(hour) {
				h[n-1].Used, h[n-1].Total = max(h[n-1].Used, s.DiskUsed), max(h[n-1].Total, s.DiskTotal)
			} else {
				h = append(h, DiskUse{Hour: hour, Used: s.DiskUsed, Total: s.DiskTotal})
			}
		}
		if h != nil {
			out[id] = h
		}
	}
	return out, nil
}

func (f *File) PruneComputer(_ context.Context, now time.Time) error {
	f.mu.Lock()
	defer f.mu.Unlock()
	for id, h := range f.computer {
		i := 0
		for i < len(h) && h[i].Time.Before(now.Add(-ComputerHistoryKept)) {
			i++
		}
		f.computer[id] = append([]wire.ComputerSample(nil), h[i:]...)
	}
	return nil
}

func (p *Postgres) PutComputer(ctx context.Context, id string, at time.Time, c wire.ComputerStatus) error {
	_, err := p.db.Exec(ctx, `INSERT INTO device_computer_history AS h
  (station_id, minute, cpu_percent, memory_used, memory_total, disk_used, disk_total, temperature_c, agent_memory)
VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)
ON CONFLICT (station_id, minute) DO UPDATE SET cpu_percent = GREATEST(h.cpu_percent, EXCLUDED.cpu_percent),
  memory_used = GREATEST(h.memory_used, EXCLUDED.memory_used), memory_total = GREATEST(h.memory_total, EXCLUDED.memory_total),
  disk_used = GREATEST(h.disk_used, EXCLUDED.disk_used), disk_total = GREATEST(h.disk_total, EXCLUDED.disk_total),
  temperature_c = GREATEST(h.temperature_c, EXCLUDED.temperature_c), agent_memory = GREATEST(h.agent_memory, EXCLUDED.agent_memory)`,
		id, stepStart(at, time.Minute), c.CPUPercent, c.MemoryUsed, c.MemoryTotal, c.DiskUsed, c.DiskTotal, c.TemperatureC, c.AgentMemory)
	return err
}

func (p *Postgres) ComputerHistory(ctx context.Context, id string, since time.Time, step time.Duration) ([]wire.ComputerSample, error) {
	rows, err := p.db.Query(ctx, `SELECT to_timestamp(floor(extract(epoch FROM minute) / $3::bigint) * $3::bigint) AS step,
  max(cpu_percent), max(memory_used), max(memory_total), max(disk_used), max(disk_total), max(temperature_c), max(agent_memory)
FROM device_computer_history WHERE station_id = $1 AND minute >= $2 GROUP BY step ORDER BY step`, id, since, int64(step/time.Second))
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := []wire.ComputerSample{}
	for rows.Next() {
		var s wire.ComputerSample
		if err := rows.Scan(&s.Time, &s.CPUPercent, &s.MemoryUsed, &s.MemoryTotal, &s.DiskUsed, &s.DiskTotal, &s.TemperatureC, &s.AgentMemory); err != nil {
			return nil, err
		}
		s.Time = s.Time.UTC()
		out = append(out, s)
	}
	return out, rows.Err()
}

func (p *Postgres) RecentComputer(ctx context.Context, window time.Duration) (map[string][]wire.ComputerSample, error) {
	rows, err := p.db.Query(ctx, `SELECT h.station_id, c.minute, c.cpu_percent, c.memory_used, c.memory_total, c.disk_used, c.disk_total, c.temperature_c, c.agent_memory
FROM device_heartbeats h JOIN device_computer_history c ON c.station_id = h.station_id AND c.minute >= h.last_seen - $1::bigint * interval '1 second'
ORDER BY h.station_id, c.minute`, int64(window/time.Second))
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := map[string][]wire.ComputerSample{}
	for rows.Next() {
		var id string
		var s wire.ComputerSample
		if err := rows.Scan(&id, &s.Time, &s.CPUPercent, &s.MemoryUsed, &s.MemoryTotal, &s.DiskUsed, &s.DiskTotal, &s.TemperatureC, &s.AgentMemory); err != nil {
			return nil, err
		}
		s.Time = s.Time.UTC()
		out[id] = append(out[id], s)
	}
	return out, rows.Err()
}

func (p *Postgres) DiskUseByHour(ctx context.Context, since time.Time) (map[string][]DiskUse, error) {
	rows, err := p.db.Query(ctx, `SELECT station_id, date_trunc('hour', minute, 'UTC') AS hour, max(disk_used), max(disk_total)
FROM device_computer_history WHERE minute >= $1 AND disk_total > 0 GROUP BY station_id, hour ORDER BY station_id, hour`, since)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := map[string][]DiskUse{}
	for rows.Next() {
		var id string
		var u DiskUse
		if err := rows.Scan(&id, &u.Hour, &u.Used, &u.Total); err != nil {
			return nil, err
		}
		u.Hour = u.Hour.UTC()
		out[id] = append(out[id], u)
	}
	return out, rows.Err()
}

func (p *Postgres) PruneComputer(ctx context.Context, now time.Time) error {
	_, err := p.db.Exec(ctx, `DELETE FROM device_computer_history WHERE minute < $1`, now.Add(-ComputerHistoryKept))
	return err
}
