-- migrate:allow blocking-index
-- The indexes are created with the tables, which are empty, so nothing waits on them.
-- The weather service's collections. A forecast row is one volcano's state at its last fetch; an hour row is the
-- weather over it at one hour, replaced by each newer forecast of that hour.

CREATE TABLE IF NOT EXISTS weather_forecasts (
    id         TEXT PRIMARY KEY,
    doc        JSONB NOT NULL,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS weather_hours (
    id         TEXT PRIMARY KEY,
    volcano    TEXT NOT NULL DEFAULT '',
    sort_at    TEXT NOT NULL DEFAULT '',
    doc        JSONB NOT NULL,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS weather_hours_volcano ON weather_hours (volcano, sort_at DESC);
