"""The service's Postgres migrations, under the platform's rules (kaldera.service.migrate)."""

from __future__ import annotations

from pathlib import Path

from kaldera.service.migrate import Migrations

MIGRATIONS = Migrations("terrain", Path(__file__).parent / "migrations", lock_key=0x5445_0131)
