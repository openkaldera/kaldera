-- migrate:allow blocking-index
-- The indexes are created with the tables, which are empty, so nothing waits on them.
-- Each row keeps a whole document; the other columns copy the fields it is found and ordered by.

CREATE TABLE IF NOT EXISTS webhooks_endpoints (
    id         TEXT PRIMARY KEY,
    doc        JSONB NOT NULL,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS webhooks_deliveries (
    id          TEXT PRIMARY KEY,
    endpoint_id TEXT NOT NULL DEFAULT '',
    status      TEXT NOT NULL DEFAULT '',
    event_type  TEXT NOT NULL DEFAULT '',
    next_at     TEXT NOT NULL DEFAULT '',
    sort_at     TEXT NOT NULL DEFAULT '',
    doc         JSONB NOT NULL,
    updated_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
    CONSTRAINT webhooks_deliveries_status CHECK (status IN ('pending', 'delivered', 'failed', 'cancelled'))
);
CREATE INDEX IF NOT EXISTS webhooks_deliveries_sort ON webhooks_deliveries (sort_at DESC);
CREATE INDEX IF NOT EXISTS webhooks_deliveries_endpoint ON webhooks_deliveries (endpoint_id, sort_at DESC);
CREATE INDEX IF NOT EXISTS webhooks_deliveries_due ON webhooks_deliveries (next_at) WHERE next_at <> '';

CREATE TABLE IF NOT EXISTS webhooks_state (
    id         TEXT PRIMARY KEY,
    doc        JSONB NOT NULL,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
