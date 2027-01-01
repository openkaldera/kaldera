-- migrate:allow blocking-index
-- The index is created with its table, which is empty, so nothing waits on it.

-- The station's computer: as its last heartbeat reported it, and the highest of each measurement in each minute, kept for
-- 14 days. Sizes are in bytes; 0 means not measured.

ALTER TABLE device_heartbeats ADD COLUMN IF NOT EXISTS computer JSONB;

CREATE TABLE IF NOT EXISTS device_computer_history (
    station_id    TEXT NOT NULL,
    minute        TIMESTAMPTZ NOT NULL,
    cpu_percent   DOUBLE PRECISION,
    memory_used   BIGINT NOT NULL DEFAULT 0,
    memory_total  BIGINT NOT NULL DEFAULT 0,
    disk_used     BIGINT NOT NULL DEFAULT 0,
    disk_total    BIGINT NOT NULL DEFAULT 0,
    temperature_c DOUBLE PRECISION,
    agent_memory  BIGINT NOT NULL DEFAULT 0,
    PRIMARY KEY (station_id, minute)
);

CREATE INDEX IF NOT EXISTS device_computer_history_minute ON device_computer_history (minute);
