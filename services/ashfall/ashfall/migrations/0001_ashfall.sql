-- migrate:allow blocking-index
-- The indexes are created with the tables, which are empty, so nothing waits on them.

-- One row per change: the newest version of a volcano is in force.
CREATE TABLE IF NOT EXISTS settings (
    volcano    TEXT NOT NULL,
    version    INTEGER NOT NULL,
    doc        JSONB NOT NULL,
    updated_by TEXT NOT NULL,
    updated_at TIMESTAMPTZ NOT NULL,
    PRIMARY KEY (volcano, version)
);

-- A specialist's word on whether the model was checked against the volcano's own deposits; the newest counts.
CREATE TABLE IF NOT EXISTS validations (
    volcano   TEXT NOT NULL,
    at        TIMESTAMPTZ NOT NULL,
    validated BOOLEAN NOT NULL,
    note      TEXT NOT NULL,
    by        TEXT NOT NULL,
    PRIMARY KEY (volcano, at)
);

CREATE TABLE IF NOT EXISTS scenarios (
    id          TEXT PRIMARY KEY,
    volcano     TEXT NOT NULL,
    version     INTEGER NOT NULL,
    state       TEXT NOT NULL CHECK (state IN ('draft', 'approved', 'archived')),
    title       TEXT NOT NULL,
    reason      TEXT NOT NULL,
    eruption    JSONB NOT NULL,
    created_by  TEXT NOT NULL,
    created_at  TIMESTAMPTZ NOT NULL,
    updated_by  TEXT NOT NULL,
    updated_at  TIMESTAMPTZ NOT NULL,
    approved_by TEXT NOT NULL DEFAULT '',
    approved_at TIMESTAMPTZ
);
CREATE INDEX IF NOT EXISTS scenarios_volcano ON scenarios (volcano, created_at);

CREATE TABLE IF NOT EXISTS runs (
    id               TEXT PRIMARY KEY,
    kind             TEXT NOT NULL CHECK (kind IN ('eruption', 'outlook')),
    volcano          TEXT NOT NULL,
    start_at         TIMESTAMPTZ NOT NULL,
    created_by       TEXT NOT NULL,
    created_at       TIMESTAMPTZ NOT NULL,
    note             TEXT NOT NULL DEFAULT '',
    scenario_id      TEXT NOT NULL DEFAULT '',
    scenario_version INTEGER NOT NULL DEFAULT 0,
    scenario_title   TEXT NOT NULL DEFAULT '',
    batch            TEXT NOT NULL DEFAULT '',
    signature        TEXT NOT NULL DEFAULT '',
    status           TEXT NOT NULL CHECK (status IN ('queued', 'running', 'done', 'failed')),
    error            TEXT NOT NULL DEFAULT '',
    updated_at       TIMESTAMPTZ NOT NULL,
    finished_at      TIMESTAMPTZ,
    model_version    TEXT NOT NULL DEFAULT '',
    seconds          DOUBLE PRECISION,
    inputs           JSONB NOT NULL,
    places           JSONB,
    result           JSONB
);
CREATE INDEX IF NOT EXISTS runs_volcano ON runs (volcano, kind, created_at);
CREATE INDEX IF NOT EXISTS runs_status ON runs (status, created_at);
