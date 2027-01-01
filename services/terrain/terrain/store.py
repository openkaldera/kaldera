"""Settings, elevation surveys, scenarios and runs: Postgres, or memory for tests and trials."""

from __future__ import annotations

import threading
from copy import deepcopy
from dataclasses import dataclass, field, fields, replace
from datetime import datetime, timedelta, timezone
from typing import Any, Protocol

from kaldera.service.postgres import PgPool

from .settings import DEFAULTS

STALE = timedelta(minutes=5)  # a running run not touched for this long has lost its worker
AGAIN = timedelta(seconds=20)  # between tries of a run whose sources did not answer


class Conflict(Exception):
    """Someone else changed the record first, or it exists already."""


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
    """Whether a specialist checked the flow model against the volcano's own deposits."""

    volcano: str
    validated: bool = False
    note: str = ""
    by: str = ""
    at: datetime | None = None


@dataclass
class Survey:
    """An elevation map. excluded holds why a person took it out of use."""

    id: str
    volcano: str
    kind: str
    title: str
    surveyed_at: datetime
    method: str
    accuracy_m: float
    note: str
    excluded: str
    file_name: str
    file_bytes: int
    sha256: str
    frame: dict[str, Any]
    created_by: str
    created_at: datetime

    @property
    def grid_key(self) -> str:
        """Where the heights are kept."""
        return f"surveys/{self.id}/grid.npz"

    @property
    def file_key(self) -> str:
        """Where the uploaded file is kept."""
        return f"surveys/{self.id}/original.tif"


@dataclass
class Comparison:
    """The change from one survey to another."""

    earlier: str
    later: str
    signature: str
    result: dict[str, Any]


@dataclass
class Scenario:
    """A flow prepared in advance."""

    id: str
    volcano: str
    version: int
    state: str
    title: str
    reason: str
    flow: dict[str, Any]
    created_by: str
    created_at: datetime
    updated_by: str
    updated_at: datetime
    approved_by: str = ""
    approved_at: datetime | None = None


@dataclass
class Run:
    """One computation of a scenario's version. inputs holds all it depended on, summary the answer without its map."""

    id: str
    volcano: str
    scenario_id: str
    scenario_version: int
    flow: dict[str, Any]
    created_by: str
    created_at: datetime
    status: str = "queued"
    error: str = ""
    attempts: int = 0
    updated_at: datetime | None = None
    finished_at: datetime | None = None
    model_version: str = ""
    seconds: float | None = None
    inputs: dict[str, Any] | None = None
    summary: dict[str, Any] | None = None
    result: dict[str, Any] | None = None


class Store(Protocol):
    """What the service keeps."""

    def ping(self) -> None: ...  # noqa: D102
    def settings(self, volcano: str) -> Settings: ...  # noqa: D102
    def put_settings(self, s: Settings) -> None: ...  # noqa: D102
    def validation(self, volcano: str) -> Validation: ...  # noqa: D102
    def put_validation(self, v: Validation) -> None: ...  # noqa: D102
    def surveys(self, volcano: str | None = None) -> list[Survey]: ...  # noqa: D102
    def survey(self, survey_id: str) -> Survey | None: ...  # noqa: D102
    def add_survey(self, s: Survey) -> None: ...  # noqa: D102
    def save_survey(self, s: Survey) -> None: ...  # noqa: D102
    def drop_survey(self, survey_id: str) -> None: ...  # noqa: D102
    def comparisons(self, volcano: str) -> list[Comparison]: ...  # noqa: D102
    def put_comparison(self, c: Comparison) -> None: ...  # noqa: D102
    def scenarios(self, volcano: str | None = None) -> list[Scenario]: ...  # noqa: D102
    def scenario(self, scenario_id: str) -> Scenario | None: ...  # noqa: D102
    def add_scenario(self, s: Scenario) -> None: ...  # noqa: D102
    def save_scenario(self, s: Scenario, was: int) -> None: ...  # noqa: D102
    def add_run(self, r: Run) -> None: ...  # noqa: D102
    def run(self, run_id: str) -> Run | None: ...  # noqa: D102
    def latest(self, volcano: str | None = None) -> dict[tuple[str, int], Run]: ...  # noqa: D102
    def claim_run(self) -> Run | None: ...  # noqa: D102
    def touch(self, run_id: str) -> None: ...  # noqa: D102
    def finish(self, r: Run) -> None: ...  # noqa: D102


def slim(r: Run) -> Run:
    """The run without its map and inputs."""
    return replace(r, inputs=None, result=None)


class MemoryStore:
    """Everything in memory."""

    def __init__(self) -> None:
        self._lock = threading.RLock()
        self._settings: dict[str, list[Settings]] = {}
        self._validations: dict[str, Validation] = {}
        self._surveys: dict[str, Survey] = {}
        self._comparisons: dict[tuple[str, str], Comparison] = {}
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

    def surveys(self, volcano: str | None = None) -> list[Survey]:
        """Oldest first."""
        with self._lock:
            got = [s for s in self._surveys.values() if volcano in (None, s.volcano)]
            return deepcopy(sorted(got, key=lambda s: (s.surveyed_at, s.id)))

    def survey(self, survey_id: str) -> Survey | None:
        """One survey."""
        with self._lock:
            return deepcopy(self._surveys.get(survey_id))

    def add_survey(self, s: Survey) -> None:
        """Store a new one; Conflict when the same file is there already."""
        with self._lock:
            if any((x.volcano, x.kind, x.sha256) == (s.volcano, s.kind, s.sha256) for x in self._surveys.values()):
                raise Conflict
            self._surveys[s.id] = deepcopy(s)

    def save_survey(self, s: Survey) -> None:
        """Change what is said about it."""
        with self._lock:
            self._surveys[s.id] = deepcopy(s)

    def drop_survey(self, survey_id: str) -> None:
        """Remove it and its comparisons."""
        with self._lock:
            self._surveys.pop(survey_id, None)
            self._comparisons = {k: c for k, c in self._comparisons.items() if survey_id not in k}

    def comparisons(self, volcano: str) -> list[Comparison]:
        """Those between the volcano's surveys."""
        with self._lock:
            return deepcopy([c for c in self._comparisons.values() if self._surveys[c.earlier].volcano == volcano])

    def put_comparison(self, c: Comparison) -> None:
        """Keep the newest between two surveys."""
        with self._lock:
            if c.earlier in self._surveys and c.later in self._surveys:
                self._comparisons[(c.earlier, c.later)] = deepcopy(c)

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

    def add_run(self, r: Run) -> None:
        """Queue a run."""
        with self._lock:
            self._runs[r.id] = deepcopy(replace(r, updated_at=r.updated_at or r.created_at))

    def run(self, run_id: str) -> Run | None:
        """One run, whole."""
        with self._lock:
            return deepcopy(self._runs.get(run_id))

    def latest(self, volcano: str | None = None) -> dict[tuple[str, int], Run]:
        """The newest run of each scenario's version, without maps."""
        with self._lock:
            out: dict[tuple[str, int], Run] = {}
            for r in sorted(self._runs.values(), key=lambda r: r.created_at):
                if volcano in (None, r.volcano):
                    out[(r.scenario_id, r.scenario_version)] = deepcopy(slim(r))
            return out

    def claim_run(self) -> Run | None:
        """The next queued run (or one whose worker went away), now running."""
        with self._lock:
            now = _now()
            ready = [
                r
                for r in self._runs.values()
                if (r.status == "queued" and (r.attempts == 0 or (r.updated_at or now) < now - AGAIN))
                or (r.status == "running" and (r.updated_at or now) < now - STALE)
            ]
            if not ready:
                return None
            r = min(ready, key=lambda r: r.created_at)
            r.status, r.updated_at, r.attempts = "running", now, r.attempts + 1
            return deepcopy(r)

    def touch(self, run_id: str) -> None:
        """The run is still being worked on."""
        with self._lock:
            if run_id in self._runs:
                self._runs[run_id].updated_at = _now()

    def finish(self, r: Run) -> None:
        """Record the outcome, or put it back in the queue."""
        with self._lock:
            done = None if r.status == "queued" else _now()
            self._runs[r.id] = deepcopy(replace(r, updated_at=_now(), finished_at=done))


def _columns(t: type) -> str:
    return ", ".join(f.name for f in fields(t))


_SURVEY, _SCENARIO, _RUN = _columns(Survey), _columns(Scenario), _columns(Run)
_SLIM = _RUN.replace("inputs, summary, result", "NULL, summary, NULL")


class PgStore(PgPool):
    """Everything in the service's Postgres (psycopg 3, a small pool of connections)."""

    def _row(self, x: Any) -> tuple[Any, ...]:  # noqa: ANN401
        return tuple(
            self._json(v) if isinstance(v, (dict, list)) else v for v in (getattr(x, f.name) for f in fields(x))
        )

    def _insert(self, table: str, x: Any, rest: str = "") -> int:  # noqa: ANN401
        with self._conn() as c:
            sql = f"INSERT INTO {table} ({_columns(type(x))}) VALUES ({_marks(len(fields(x)))}) {rest}"
            return int(c.execute(sql, self._row(x)).rowcount)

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
        self._insert("validations", v)

    def surveys(self, volcano: str | None = None) -> list[Survey]:
        """Oldest first."""
        with self._conn() as c:
            rows = c.execute(
                f"SELECT {_SURVEY} FROM surveys WHERE %s::text IS NULL OR volcano = %s ORDER BY surveyed_at, id",
                (volcano, volcano),
            ).fetchall()
        return [Survey(*r) for r in rows]

    def survey(self, survey_id: str) -> Survey | None:
        """One survey."""
        with self._conn() as c:
            row = c.execute(f"SELECT {_SURVEY} FROM surveys WHERE id = %s", (survey_id,)).fetchone()
        return Survey(*row) if row else None

    def add_survey(self, s: Survey) -> None:
        """Store a new one; Conflict when the same file is there already."""
        if self._insert("surveys", s, "ON CONFLICT (volcano, kind, sha256) DO NOTHING") == 0:
            raise Conflict

    def save_survey(self, s: Survey) -> None:
        """Change what is said about it."""
        with self._conn() as c:
            c.execute(
                "UPDATE surveys SET title = %s, surveyed_at = %s, method = %s, accuracy_m = %s, note = %s,"
                " excluded = %s WHERE id = %s",
                (s.title, s.surveyed_at, s.method, s.accuracy_m, s.note, s.excluded, s.id),
            )

    def drop_survey(self, survey_id: str) -> None:
        """Remove it and its comparisons."""
        with self._conn() as c:
            c.execute("DELETE FROM surveys WHERE id = %s", (survey_id,))

    def comparisons(self, volcano: str) -> list[Comparison]:
        """Those between the volcano's surveys."""
        with self._conn() as c:
            rows = c.execute(
                "SELECT c.earlier, c.later, c.signature, c.result FROM comparisons c JOIN surveys s ON s.id = c.earlier"
                " WHERE s.volcano = %s",
                (volcano,),
            ).fetchall()
        return [Comparison(*r) for r in rows]

    def put_comparison(self, c: Comparison) -> None:
        """Keep the newest between two surveys."""
        with self._conn() as conn:
            conn.execute(
                "INSERT INTO comparisons (earlier, later, signature, result) SELECT %s, %s, %s, %s WHERE"
                " (SELECT count(*) FROM surveys WHERE id IN (%s, %s)) = 2 ON CONFLICT (earlier, later) DO UPDATE SET"
                " signature = excluded.signature, result = excluded.result, made_at = now()",
                (c.earlier, c.later, c.signature, self._json(c.result), c.earlier, c.later),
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

    def add_scenario(self, s: Scenario) -> None:
        """Store a new one."""
        self._insert("scenarios", s)

    def save_scenario(self, s: Scenario, was: int) -> None:
        """Replace version was; Conflict when it is no longer the present one."""
        with self._conn() as c:
            n = c.execute(
                f"UPDATE scenarios SET ({_SCENARIO}) = ROW ({_marks(13)}) WHERE id = %s AND version = %s",
                (*self._row(s), s.id, was),
            ).rowcount
        if n == 0:
            raise Conflict

    def add_run(self, r: Run) -> None:
        """Queue a run."""
        self._insert("runs", replace(r, updated_at=r.updated_at or r.created_at))

    def run(self, run_id: str) -> Run | None:
        """One run, whole."""
        with self._conn() as c:
            row = c.execute(f"SELECT {_RUN} FROM runs WHERE id = %s", (run_id,)).fetchone()
        return Run(*row) if row else None

    def latest(self, volcano: str | None = None) -> dict[tuple[str, int], Run]:
        """The newest run of each scenario's version, without maps."""
        with self._conn() as c:
            rows = c.execute(
                f"SELECT DISTINCT ON (scenario_id, scenario_version) {_SLIM} FROM runs"
                " WHERE %s::text IS NULL OR volcano = %s ORDER BY scenario_id, scenario_version, created_at DESC",
                (volcano, volcano),
            ).fetchall()
        return {(r.scenario_id, r.scenario_version): r for r in (Run(*x) for x in rows)}

    def claim_run(self) -> Run | None:
        """The next queued run (or one whose worker went away), now running here."""
        with self._conn() as c:
            row = c.execute(
                "UPDATE runs SET status = 'running', updated_at = now(), attempts = attempts + 1 WHERE id = ("
                "SELECT id FROM runs WHERE (status = 'queued' AND (attempts = 0 OR updated_at < now() - %s))"
                " OR (status = 'running' AND updated_at < now() - %s)"
                f" ORDER BY created_at FOR UPDATE SKIP LOCKED LIMIT 1) RETURNING {_RUN}",
                (AGAIN, STALE),
            ).fetchone()
        return Run(*row) if row else None

    def touch(self, run_id: str) -> None:
        """The run is still being worked on."""
        with self._conn() as c:
            c.execute("UPDATE runs SET updated_at = now() WHERE id = %s", (run_id,))

    def finish(self, r: Run) -> None:
        """Record the outcome, or put it back in the queue."""
        docs = (None if d is None else self._json(d) for d in (r.inputs, r.summary, r.result))
        with self._conn() as c:
            c.execute(
                "UPDATE runs SET status = %s, error = %s, model_version = %s, seconds = %s, inputs = %s, summary = %s,"
                " result = %s, updated_at = now(), finished_at = CASE WHEN %s = 'queued' THEN NULL ELSE now() END"
                " WHERE id = %s",
                (r.status, r.error, r.model_version, r.seconds, *docs, r.status, r.id),
            )


def _marks(n: int) -> str:
    return ", ".join(["%s"] * n)
