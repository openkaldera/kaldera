-- migrate:allow blocking-index
-- The index is created with its table, which is empty, so nothing waits on it.
-- Weather stations as people set them, how far each one's readings are copied, and the readings by ten minutes.

CREATE TABLE IF NOT EXISTS weather_stations (
    id         TEXT PRIMARY KEY,
    doc        JSONB NOT NULL,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS weather_station_copies (
    id         TEXT PRIMARY KEY,
    doc        JSONB NOT NULL,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS weather_records (
    id         TEXT PRIMARY KEY,
    station    TEXT NOT NULL DEFAULT '',
    sort_at    TEXT NOT NULL DEFAULT '',
    doc        JSONB NOT NULL,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS weather_records_station ON weather_records (station, sort_at DESC);
