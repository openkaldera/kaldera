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

-- A specialist's word on whether the flow model was checked against the volcano's own deposits; the newest counts.
CREATE TABLE IF NOT EXISTS validations (
    volcano   TEXT NOT NULL,
    at        TIMESTAMPTZ NOT NULL,
    validated BOOLEAN NOT NULL,
    note      TEXT NOT NULL,
    by        TEXT NOT NULL,
    PRIMARY KEY (volcano, at)
);

-- An elevation map: of the ground a flow runs over, or one survey of a dome. The heights are in object storage.
CREATE TABLE IF NOT EXISTS surveys (
    id          TEXT PRIMARY KEY,
    volcano     TEXT NOT NULL,
    kind        TEXT NOT NULL CHECK (kind IN ('ground', 'dome')),
    title       TEXT NOT NULL,
    surveyed_at TIMESTAMPTZ NOT NULL,
    method      TEXT NOT NULL,
    accuracy_m  DOUBLE PRECISION NOT NULL,
    note        TEXT NOT NULL DEFAULT '',
    excluded    TEXT NOT NULL DEFAULT '',
    file_name   TEXT NOT NULL,
    file_bytes  BIGINT NOT NULL,
    sha256      TEXT NOT NULL,
    frame       JSONB NOT NULL,
    created_by  TEXT NOT NULL,
    created_at  TIMESTAMPTZ NOT NULL,
    UNIQUE (volcano, kind, sha256)
);
CREATE INDEX IF NOT EXISTS surveys_volcano ON surveys (volcano, surveyed_at);

-- The change between two surveys, kept until the surveys or the settings it was made with change.
CREATE TABLE IF NOT EXISTS comparisons (
    earlier   TEXT NOT NULL REFERENCES surveys (id) ON DELETE CASCADE,
    later     TEXT NOT NULL REFERENCES surveys (id) ON DELETE CASCADE,
    signature TEXT NOT NULL,
    result    JSONB NOT NULL,
    made_at   TIMESTAMPTZ NOT NULL DEFAULT now(),
    PRIMARY KEY (earlier, later)
);

CREATE TABLE IF NOT EXISTS scenarios (
    id          TEXT PRIMARY KEY,
    volcano     TEXT NOT NULL,
    version     INTEGER NOT NULL,
    state       TEXT NOT NULL CHECK (state IN ('draft', 'approved', 'archived')),
    title       TEXT NOT NULL,
    reason      TEXT NOT NULL,
    flow        JSONB NOT NULL,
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
    volcano          TEXT NOT NULL,
    scenario_id      TEXT NOT NULL REFERENCES scenarios (id),
    scenario_version INTEGER NOT NULL,
    flow             JSONB NOT NULL,
    created_by       TEXT NOT NULL,
    created_at       TIMESTAMPTZ NOT NULL,
    status           TEXT NOT NULL CHECK (status IN ('queued', 'running', 'done', 'failed')),
    error            TEXT NOT NULL DEFAULT '',
    attempts         INTEGER NOT NULL DEFAULT 0,
    updated_at       TIMESTAMPTZ NOT NULL,
    finished_at      TIMESTAMPTZ,
    model_version    TEXT NOT NULL DEFAULT '',
    seconds          DOUBLE PRECISION,
    inputs           JSONB,
    summary          JSONB,
    result           JSONB
);
CREATE INDEX IF NOT EXISTS runs_scenario ON runs (scenario_id, scenario_version, created_at);
CREATE INDEX IF NOT EXISTS runs_status ON runs (status, created_at);
