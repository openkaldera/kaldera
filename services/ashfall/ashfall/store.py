"""Settings, scenarios and runs: Postgres, or memory for tests and trials."""

from __future__ import annotations

import threading
from copy import deepcopy
from dataclasses import dataclass, field, replace
from datetime import datetime, timedelta, timezone
from typing import Any, Protocol

from kaldera.service.postgres import PgPool

from .settings import DEFAULTS

STALE = timedelta(minutes=10)  # a running run not touched for this long has lost its worker


class Conflict(Exception):
    """Someone else changed the record first."""


def _now() -> datetime:
    return datetime.now(timezone.utc)


@dataclass
class Settings:
    """A volcano's document; version 0 is the defaults."""

    volcano: str
    version: int = 0
    doc: dict[str, Any] = field(default_factory=lambda: deepcopy(DEFAULTS))
    updated_by: str = ""
    updated_at: datetime | None = None


@dataclass
class Validation:
    """Whether a specialist checked the model against the volcano's own deposits."""

    volcano: str
    validated: bool = False
    note: str = ""
    by: str = ""
    at: datetime | None = None


@dataclass
class Scenario:
    """An eruption prepared in advance."""

    id: str
    volcano: str
    version: int
    state: str
    title: str
    reason: str
    eruption: dict[str, Any]
    created_by: str
    created_at: datetime
    updated_by: str
    updated_at: datetime
    approved_by: str = ""
    approved_at: datetime | None = None


@dataclass
class Run:
    """One forecast. inputs holds all it depends on; result the grid; places the answer per place."""

    id: str
    kind: str
    volcano: str
    start_at: datetime
    created_by: str
    created_at: datetime
    note: str = ""
    scenario_id: str = ""
    scenario_version: int = 0
    scenario_title: str = ""
    batch: str = ""
    signature: str = ""
    status: str = "queued"
    error: str = ""
    updated_at: datetime | None = None
    finished_at: datetime | None = None
    model_version: str = ""
    seconds: float | None = None
    inputs: dict[str, Any] = field(default_factory=dict)
    places: list[dict[str, Any]] | None = None
    result: dict[str, Any] | None = None


class Store(Protocol):
    """What the service keeps."""

    def ping(self) -> None: ...  # noqa: D102
    def settings(self, volcano: str) -> Settings: ...  # noqa: D102
    def put_settings(self, s: Settings) -> None: ...  # noqa: D102
    def validation(self, volcano: str) -> Validation: ...  # noqa: D102
    def put_validation(self, v: Validation) -> None: ...  # noqa: D102
    def scenarios(self, volcano: str | None = None) -> list[Scenario]: ...  # noqa: D102
    def scenario(self, scenario_id: str) -> Scenario | None: ...  # noqa: D102
    def add_scenario(self, s: Scenario) -> None: ...  # noqa: D102
    def save_scenario(self, s: Scenario, was: int) -> None: ...  # noqa: D102
    def add_runs(self, runs: list[Run]) -> None: ...  # noqa: D102
    def run(self, run_id: str) -> Run | None: ...  # noqa: D102
    def runs(self, volcano: str | None, kind: str | None, limit: int) -> list[Run]: ...  # noqa: D102
    def outlook(self, volcano: str, since: datetime) -> list[Run]: ...  # noqa: D102
    def last_outlook(self, volcano: str) -> Run | None: ...  # noqa: D102
    def drop_outlook(self, volcano: str, keep_since: datetime) -> int: ...  # noqa: D102
    def claim_run(self) -> Run | None: ...  # noqa: D102
    def touch(self, run_id: str) -> None: ...  # noqa: D102
    def finish(self, r: Run) -> None: ...  # noqa: D102


class MemoryStore:
    """Everything in memory."""

    def __init__(self) -> None:
        self._lock = threading.RLock()
        self._settings: dict[str, list[Settings]] = {}
        self._validations: dict[str, Validation] = {}
        self._scenarios: dict[str, Scenario] = {}
        self._runs: dict[str, Run] = {}

    def ping(self) -> None:
        """Always answers."""

    def settings(self, volcano: str) -> Settings:
        """The document in force."""
        with self._lock:
            kept = self._settings.get(volcano)
            return deepcopy(kept[-1]) if kept else Settings(volcano)

    def put_settings(self, s: Settings) -> None:
        """Add a version; Conflict unless it follows the one in force."""
        with self._lock:
            if s.version != self.settings(s.volcano).version + 1:
                raise Conflict
            self._settings.setdefault(s.volcano, []).append(deepcopy(s))

    def validation(self, volcano: str) -> Validation:
        """The newest word on it."""
        with self._lock:
            return deepcopy(self._validations.get(volcano) or Validation(volcano))

    def put_validation(self, v: Validation) -> None:
        """Record a new word on it."""
        with self._lock:
            self._validations[v.volcano] = deepcopy(v)

    def scenarios(self, volcano: str | None = None) -> list[Scenario]:
        """Oldest first."""
        with self._lock:
            got = [s for s in self._scenarios.values() if volcano in (None, s.volcano)]
            return deepcopy(sorted(got, key=lambda s: (s.created_at, s.id)))

    def scenario(self, scenario_id: str) -> Scenario | None:
        """One scenario."""
        with self._lock:
            return deepcopy(self._scenarios.get(scenario_id))

    def add_scenario(self, s: Scenario) -> None:
        """Store a new one."""
        with self._lock:
            self._scenarios[s.id] = deepcopy(s)

    def save_scenario(self, s: Scenario, was: int) -> None:
        """Replace version was; Conflict when it is no longer the present one."""
        with self._lock:
            if self._scenarios[s.id].version != was:
                raise Conflict
            self._scenarios[s.id] = deepcopy(s)

    def add_runs(self, runs: list[Run]) -> None:
        """Queue runs."""
        with self._lock:
            for r in runs:
                self._runs[r.id] = deepcopy(replace(r, updated_at=r.updated_at or r.created_at))

    def run(self, run_id: str) -> Run | None:
        """One run, whole."""
        with self._lock:
            return deepcopy(self._runs.get(run_id))

    def runs(self, volcano: str | None, kind: str | None, limit: int) -> list[Run]:
        """Newest first, without grids."""
        with self._lock:
            got = [r for r in self._runs.values() if volcano in (None, r.volcano) and kind in (None, r.kind)]
            got.sort(key=lambda r: r.created_at, reverse=True)
            return [_slim(r) for r in got[:limit]]

    def outlook(self, volcano: str, since: datetime) -> list[Run]:
        """The newest finished run of each scenario and start from since on, without grids."""
        with self._lock:
            best: dict[tuple[str, datetime], Run] = {}
            for r in self._runs.values():
                if r.kind != "outlook" or r.volcano != volcano or r.status != "done" or r.start_at < since:
                    continue
                k = (r.scenario_id, r.start_at)
                if k not in best or r.created_at > best[k].created_at:
                    best[k] = r
            return [_slim(r) for r in sorted(best.values(), key=lambda r: (r.start_at, r.scenario_id))]

    def last_outlook(self, volcano: str) -> Run | None:
        """Any run of the newest batch, without its grid."""
        with self._lock:
            got = [r for r in self._runs.values() if r.kind == "outlook" and r.volcano == volcano]
            return _slim(max(got, key=lambda r: r.created_at)) if got else None

    def drop_outlook(self, volcano: str, keep_since: datetime) -> int:
        """Remove queued outlook runs, which a newer batch replaces, and those created before keep_since."""
        with self._lock:
            gone = [
                r.id
                for r in self._runs.values()
                if r.kind == "outlook" and r.volcano == volcano and (r.status == "queued" or r.created_at < keep_since)
            ]
            for i in gone:
                del self._runs[i]
            return len(gone)

    def claim_run(self) -> Run | None:
        """The next queued run (or one whose worker went away), now running; an eruption's go first."""
        with self._lock:
            now = _now()
            ready = [
                r
                for r in self._runs.values()
                if r.status == "queued" or (r.status == "running" and (r.updated_at or now) < now - STALE)
            ]
            if not ready:
                return None
            r = min(ready, key=lambda r: (r.kind == "outlook", r.created_at, r.start_at))
            r.status, r.updated_at = "running", now
            return deepcopy(r)

    def touch(self, run_id: str) -> None:
        """The run is still being worked on."""
        with self._lock:
            if run_id in self._runs:
                self._runs[run_id].updated_at = _now()

    def finish(self, r: Run) -> None:
        """Record the outcome."""
        with self._lock:
            if r.id in self._runs:
                self._runs[r.id] = deepcopy(replace(r, updated_at=_now(), finished_at=_now()))


def _slim(r: Run) -> Run:
    inputs = {**r.inputs, "wind": {k: v for k, v in r.inputs.get("wind", {}).items() if k != "hours"}}
    inputs["ground"] = {k: v for k, v in r.inputs.get("ground", {}).items() if k != "elevation_m"}
    inputs.pop("places", None)
    return deepcopy(replace(r, inputs=inputs, result=None))


_SCENARIO = (
    "id, volcano, version, state, title, reason, eruption, created_by, created_at, updated_by, updated_at,"
    " approved_by, approved_at"
)
_HEAD = (
    "id, kind, volcano, start_at, created_by, created_at, note, scenario_id, scenario_version, scenario_title, batch,"
    " signature, status, error, updated_at, finished_at, model_version, seconds"
)
_SLIM = f"{_HEAD}, inputs #- '{{wind,hours}}' #- '{{ground,elevation_m}}' #- '{{places}}', places, NULL"
_RUN = f"{_HEAD}, inputs, places, result"


class PgStore(PgPool):
    """Everything in the service's Postgres (psycopg 3, a small pool of connections)."""

    def settings(self, volcano: str) -> Settings:
        """The document in force."""
        with self._conn() as c:
            row = c.execute(
                "SELECT volcano, version, doc, updated_by, updated_at FROM settings WHERE volcano = %s"
                " ORDER BY version DESC LIMIT 1",
                (volcano,),
            ).fetchone()
        return Settings(*row) if row else Settings(volcano)

    def put_settings(self, s: Settings) -> None:
        """Add a version; Conflict unless it follows the one in force."""
        with self._conn() as c:
            n = c.execute(
                "INSERT INTO settings (volcano, version, doc, updated_by, updated_at)"
                " SELECT %s, %s, %s, %s, %s WHERE %s = 1 + COALESCE("
                "(SELECT max(version) FROM settings WHERE volcano = %s), 0) ON CONFLICT DO NOTHING",
                (s.volcano, s.version, self._json(s.doc), s.updated_by, s.updated_at, s.version, s.volcano),
            ).rowcount
        if n == 0:
            raise Conflict

    def validation(self, volcano: str) -> Validation:
        """The newest word on it."""
        with self._conn() as c:
            row = c.execute(
                "SELECT volcano, validated, note, by, at FROM validations WHERE volcano = %s ORDER BY at DESC LIMIT 1",
                (volcano,),
            ).fetchone()
        return Validation(*row) if row else Validation(volcano)

    def put_validation(self, v: Validation) -> None:
        """Record a new word on it."""
        with self._conn() as c:
            c.execute(
                "INSERT INTO validations (volcano, validated, note, by, at) VALUES (%s, %s, %s, %s, %s)",
                (v.volcano, v.validated, v.note, v.by, v.at),
            )

    def scenarios(self, volcano: str | None = None) -> list[Scenario]:
        """Oldest first."""
        with self._conn() as c:
            rows = c.execute(
                f"SELECT {_SCENARIO} FROM scenarios WHERE %s::text IS NULL OR volcano = %s ORDER BY created_at, id",
                (volcano, volcano),
            ).fetchall()
        return [Scenario(*r) for r in rows]

    def scenario(self, scenario_id: str) -> Scenario | None:
        """One scenario."""
        with self._conn() as c:
            row = c.execute(f"SELECT {_SCENARIO} FROM scenarios WHERE id = %s", (scenario_id,)).fetchone()
        return Scenario(*row) if row else None

    def _scenario_row(self, s: Scenario) -> tuple[Any, ...]:
        return (
            s.id, s.volcano, s.version, s.state, s.title, s.reason, self._json(s.eruption), s.created_by, s.created_at,
            s.updated_by, s.updated_at, s.approved_by, s.approved_at,
        )  # fmt: skip

    def add_scenario(self, s: Scenario) -> None:
        """Store a new one."""
        with self._conn() as c:
            c.execute(f"INSERT INTO scenarios ({_SCENARIO}) VALUES ({_marks(13)})", self._scenario_row(s))

    def save_scenario(self, s: Scenario, was: int) -> None:
        """Replace version was; Conflict when it is no longer the present one."""
        with self._conn() as c:
            n = c.execute(
                f"UPDATE scenarios SET ({_SCENARIO}) = ROW ({_marks(13)}) WHERE id = %s AND version = %s",
                (*self._scenario_row(s), s.id, was),
            ).rowcount
        if n == 0:
            raise Conflict

    def add_runs(self, runs: list[Run]) -> None:
        """Queue runs in one transaction."""
        with self._conn() as c:
            for r in runs:
                c.execute(
                    f"INSERT INTO runs ({_RUN}) VALUES ({_marks(21)})",
                    (
                        r.id, r.kind, r.volcano, r.start_at, r.created_by, r.created_at, r.note, r.scenario_id,
                        r.scenario_version, r.scenario_title, r.batch, r.signature, r.status, r.error,
                        r.updated_at or r.created_at, r.finished_at, r.model_version, r.seconds, self._json(r.inputs),
                        None if r.places is None else self._json(r.places),
                        None if r.result is None else self._json(r.result),
                    ),
                )  # fmt: skip

    def run(self, run_id: str) -> Run | None:
        """One run, whole."""
        with self._conn() as c:
            row = c.execute(f"SELECT {_RUN} FROM runs WHERE id = %s", (run_id,)).fetchone()
        return Run(*row) if row else None

    def runs(self, volcano: str | None, kind: str | None, limit: int) -> list[Run]:
        """Newest first, without grids."""
        with self._conn() as c:
            rows = c.execute(
                f"SELECT {_SLIM} FROM runs WHERE (%s::text IS NULL OR volcano = %s) AND (%s::text IS NULL OR kind = %s)"
                " ORDER BY created_at DESC LIMIT %s",
                (volcano, volcano, kind, kind, limit),
            ).fetchall()
        return [Run(*r) for r in rows]

    def outlook(self, volcano: str, since: datetime) -> list[Run]:
        """The newest finished run of each scenario and start from since on, without grids."""
        with self._conn() as c:
            rows = c.execute(
                f"SELECT DISTINCT ON (start_at, scenario_id) {_SLIM} FROM runs WHERE kind = 'outlook' AND volcano = %s"
                " AND status = 'done' AND start_at >= %s ORDER BY start_at, scenario_id, created_at DESC",
                (volcano, since),
            ).fetchall()
        return [Run(*r) for r in rows]

    def last_outlook(self, volcano: str) -> Run | None:
        """Any run of the newest batch, without its grid."""
        with self._conn() as c:
            row = c.execute(
                f"SELECT {_SLIM} FROM runs WHERE kind = 'outlook' AND volcano = %s ORDER BY created_at DESC LIMIT 1",
                (volcano,),
            ).fetchone()
        return Run(*row) if row else None

    def drop_outlook(self, volcano: str, keep_since: datetime) -> int:
        """Remove queued outlook runs, which a newer batch replaces, and those created before keep_since."""
        with self._conn() as c:
            return int(
                c.execute(
                    "DELETE FROM runs WHERE kind = 'outlook' AND volcano = %s"
                    " AND (status = 'queued' OR created_at < %s)",
                    (volcano, keep_since),
                ).rowcount
            )

    def claim_run(self) -> Run | None:
        """The next queued run (or one whose worker went away), now running here; an eruption's go first."""
        with self._conn() as c:
            row = c.execute(
                "UPDATE runs SET status = 'running', updated_at = now() WHERE id = (SELECT id FROM runs"
                " WHERE status = 'queued' OR (status = 'running' AND updated_at < now() - %s)"
                " ORDER BY kind = 'outlook', created_at, start_at FOR UPDATE SKIP LOCKED LIMIT 1)"
                f" RETURNING {_RUN}",
                (STALE,),
            ).fetchone()
        return Run(*row) if row else None

    def touch(self, run_id: str) -> None:
        """The run is still being worked on."""
        with self._conn() as c:
            c.execute("UPDATE runs SET updated_at = now() WHERE id = %s", (run_id,))

    def finish(self, r: Run) -> None:
        """Record the outcome."""
        with self._conn() as c:
            c.execute(
                "UPDATE runs SET status = %s, error = %s, model_version = %s, seconds = %s, places = %s, result = %s,"
                " updated_at = now(), finished_at = now() WHERE id = %s",
                (
                    r.status,
                    r.error,
                    r.model_version,
                    r.seconds,
                    None if r.places is None else self._json(r.places),
                    None if r.result is None else self._json(r.result),
                    r.id,
                ),
            )


def _marks(n: int) -> str:
    return ", ".join(["%s"] * n)
