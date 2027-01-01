-- migrate:allow blocking-index
-- The indexes are created with the tables, which are empty, so nothing waits on them.

-- Each row keeps a whole document; the other columns copy the fields it is found and ordered by.

CREATE TABLE IF NOT EXISTS exercises_scenarios (
    id         TEXT PRIMARY KEY,
    doc        JSONB NOT NULL,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS exercises_runs (
    id         TEXT PRIMARY KEY,
    status     TEXT NOT NULL DEFAULT '',
    sort_at    TEXT NOT NULL DEFAULT '',
    doc        JSONB NOT NULL,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    CONSTRAINT exercises_runs_status CHECK (status IN ('running', 'ended'))
);
CREATE INDEX IF NOT EXISTS exercises_runs_sort ON exercises_runs (sort_at DESC);
CREATE UNIQUE INDEX IF NOT EXISTS exercises_runs_one ON exercises_runs (status) WHERE status = 'running';

CREATE TABLE IF NOT EXISTS exercises_state (
    id         TEXT PRIMARY KEY,
    doc        JSONB NOT NULL,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
