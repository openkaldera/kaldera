-- What the planner keeps about the platform, such as the observatory's time zone as it last read it from IAM.
CREATE TABLE IF NOT EXISTS planner_settings (
    id         TEXT PRIMARY KEY,
    doc        JSONB NOT NULL,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
