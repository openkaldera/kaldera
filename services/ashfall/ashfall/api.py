"""The HTTP API of contracts/openapi/ashfall.yaml: routes, the permission each needs, and the rules."""

from __future__ import annotations

from collections.abc import Callable
from dataclasses import replace
from datetime import datetime, timedelta, timezone
from typing import Any

from kaldera.service.http import ApiError, Request, Routes, json_object, parse_time
from kaldera.service.ids import new_id

from . import settings as cfg
from .prepare import NoWind, inputs, wind_for
from .settings import Invalid
from .sources import Source, SourceError, Volcano, rfc3339
from .store import Conflict, Run, Scenario, Settings, Store, Validation

READ = "ashfall.runs.read"
CREATE = "ashfall.runs.create"
SCENARIOS_UPDATE = "ashfall.scenarios.update"
SCENARIOS_APPROVE = "ashfall.scenarios.approve"
SETTINGS_UPDATE = "ashfall.settings.update"
BASE = "//ashfall.openkaldera.org/"


def iso(t: datetime | None) -> str | None:
    """RFC 3339 in UTC with Z."""
    return rfc3339(t) if t else None


def scenario_out(s: Scenario) -> dict[str, Any]:
    """The API form of a scenario."""
    return {
        "name": f"{BASE}scenarios/{s.id}",
        "id": s.id,
        "volcano": s.volcano,
        "version": s.version,
        "state": s.state,
        "title": s.title,
        "reason": s.reason,
        "eruption": s.eruption,
        "created_by": s.created_by,
        "created_at": iso(s.created_at),
        "updated_by": s.updated_by,
        "updated_at": iso(s.updated_at),
        "approved_by": s.approved_by,
        "approved_at": iso(s.approved_at),
    }


def run_out(r: Run) -> dict[str, Any]:
    """The API form of a run, without its grid."""
    i = r.inputs
    return {
        "name": f"{BASE}runs/{r.id}",
        "id": r.id,
        "kind": r.kind,
        "volcano": r.volcano,
        "start": iso(r.start_at),
        "window_h": i["window_h"],
        "status": r.status,
        "error": r.error,
        "note": r.note,
        "created_by": r.created_by,
        "created_at": iso(r.created_at),
        "finished_at": iso(r.finished_at),
        "seconds": r.seconds,
        "model_version": r.model_version,
        "scenario": (
            {"id": r.scenario_id, "version": r.scenario_version, "title": r.scenario_title} if r.scenario_id else None
        ),
        "vent": i["vent"],
        "eruption": i["eruption"],
        "members": i["members"],
        "levels": i["levels"],
        "ground": i["ground"]["source"],
        "wind": {k: v for k, v in i["wind"].items() if k != "hours"},
        "places": r.places or [],
    }


class Api(Routes):
    """Route table and handlers."""

    service = "ashfall"
    max_body = 256 << 10

    def __init__(
        self,
        store: Store,
        source: Source,
        wake: Callable[[], None] | None = None,
        now: Callable[[], datetime] | None = None,
    ) -> None:
        super().__init__()
        self.store, self.source = store, source
        self.wake = wake or (lambda: None)
        self.now = now or (lambda: datetime.now(timezone.utc))
        r = self.route
        r("GET", "/v1/volcanoes", READ, self.volcanoes)
        r("GET", "/v1/volcanoes/{id}", READ, self.volcano)
        r("PUT", "/v1/volcanoes/{id}/settings", SETTINGS_UPDATE, self.put_settings)
        r("PUT", "/v1/volcanoes/{id}/validation", SCENARIOS_APPROVE, self.put_validation)
        r("GET", "/v1/scenarios", READ, self.scenarios)
        r("POST", "/v1/scenarios", SCENARIOS_UPDATE, self.create_scenario)
        r("PUT", "/v1/scenarios/{id}", SCENARIOS_UPDATE, self.update_scenario)
        r("DELETE", "/v1/scenarios/{id}", SCENARIOS_UPDATE, self.archive_scenario)
        r("POST", "/v1/scenarios/{id}/approve", SCENARIOS_APPROVE, self.approve_scenario)
        r("GET", "/v1/outlook", READ, self.outlook)
        r("GET", "/v1/runs", READ, self.runs)
        r("POST", "/v1/runs", CREATE, self.create_run)
        r("GET", "/v1/runs/{id}", READ, self.run)
        r("GET", "/v1/runs/{id}/inputs", READ, self.run_inputs)

    # --- volcanoes -------------------------------------------------------------------------------

    def _volcanoes(self) -> dict[str, Volcano]:
        try:
            return self.source.volcanoes()
        except SourceError as e:
            raise ApiError(502, "the weather service did not answer") from e

    def _volcano(self, vid: Any) -> Volcano:  # noqa: ANN401
        if not isinstance(vid, str) or not vid:
            raise ApiError(400, "volcano is required", "field_required", "volcano")
        v = self._volcanoes().get(vid)
        if v is None:
            raise ApiError(404, "no such volcano, or it has no position in the registry")
        return v

    def _summit(self, v: Volcano) -> float:
        if v.elevation_m is None:
            raise ApiError(422, "the volcano has no summit height in the registry")
        return v.elevation_m

    def _volcano_out(self, v: Volcano) -> dict[str, Any]:
        s, ok = self.store.settings(v.id), self.store.validation(v.id)
        return {
            "id": v.id,
            "display_name": v.name,
            "lat": v.lat,
            "lon": v.lon,
            "elevation_m": v.elevation_m,
            "wind": v.wind,
            "settings": s.doc,
            "settings_version": s.version,
            "settings_updated_by": s.updated_by,
            "settings_updated_at": iso(s.updated_at),
            "validation": {"validated": ok.validated, "note": ok.note, "by": ok.by, "at": iso(ok.at)},
        }

    def volcanoes(self, _req: Request) -> Any:  # noqa: ANN401
        """Every volcano with a position: its settings, its wind and whether the model was validated for it."""
        got = self._volcanoes()
        return {"volcanoes": [self._volcano_out(got[k]) for k in sorted(got)]}

    def volcano(self, req: Request) -> Any:  # noqa: ANN401
        """One volcano."""
        return self._volcano_out(self._volcano(req.params["id"]))

    def put_settings(self, req: Request) -> Any:  # noqa: ANN401
        """Replace a volcano's settings."""
        v = self._volcano(req.params["id"])
        b = json_object(req.body)
        try:
            doc = cfg.volcano_doc(b.get("settings"))
        except Invalid as e:
            raise ApiError(400, str(e), "invalid_field", e.field) from e
        was = _version(b)
        try:
            self.store.put_settings(Settings(v.id, was + 1, doc, req.caller.actor, self.now()))
        except Conflict as e:
            raise ApiError(409, "someone else changed the settings; reload them", "edit_conflict") from e
        return self._volcano_out(v)

    def put_validation(self, req: Request) -> Any:  # noqa: ANN401
        """Say whether the model was validated for a volcano."""
        v = self._volcano(req.params["id"])
        b = json_object(req.body)
        if not isinstance(b.get("validated"), bool):
            raise ApiError(400, "validated must be true or false", "invalid_field", "validated")
        try:
            note = cfg.text(b.get("note"), "note", 2000)
        except Invalid as e:
            raise ApiError(400, str(e), "invalid_field", e.field) from e
        self.store.put_validation(Validation(v.id, b["validated"], note, req.caller.actor, self.now()))
        return self._volcano_out(v)

    # --- scenarios -------------------------------------------------------------------------------

    def _scenario(self, sid: str) -> Scenario:
        s = self.store.scenario(sid)
        if s is None:
            raise ApiError(404, "no such scenario")
        return s

    def _fields(self, b: dict[str, Any], v: Volcano) -> dict[str, Any]:
        try:
            return {
                "title": cfg.text(b.get("title"), "title", 80),
                "reason": cfg.text(b.get("reason"), "reason", 2000),
                "eruption": cfg.eruption(b.get("eruption"), self._summit(v)),
            }
        except Invalid as e:
            raise ApiError(400, str(e), "invalid_field", e.field) from e

    def _save(self, s: Scenario, was: int) -> dict[str, Any]:
        try:
            self.store.save_scenario(s, was)
        except Conflict as e:
            raise ApiError(409, "someone else changed the scenario; reload it", "edit_conflict") from e
        return scenario_out(s)

    def scenarios(self, req: Request) -> Any:  # noqa: ANN401
        """The scenarios of a volcano, or of all."""
        return {"scenarios": [scenario_out(s) for s in self.store.scenarios(req.q("volcano"))]}

    def create_scenario(self, req: Request) -> Any:  # noqa: ANN401
        """Prepare a scenario, as a draft."""
        b = json_object(req.body)
        v = self._volcano(b.get("volcano"))
        now, by = self.now(), req.caller.actor
        s = Scenario(
            id=new_id("as"),
            volcano=v.id,
            version=1,
            state="draft",
            **self._fields(b, v),
            created_by=by,
            created_at=now,
            updated_by=by,
            updated_at=now,
        )
        self.store.add_scenario(s)
        req.status = 201
        return scenario_out(s)

    def update_scenario(self, req: Request) -> Any:  # noqa: ANN401
        """Change a scenario, which makes it a draft again."""
        s = self._scenario(req.params["id"])
        b = json_object(req.body)
        was = _version(b)
        if s.state == "archived":
            raise ApiError(409, "the scenario is archived")
        fields = self._fields(b, self._volcano(s.volcano))
        return self._save(
            replace(
                s,
                **fields,
                version=was + 1,
                state="draft",
                updated_by=req.caller.actor,
                updated_at=self.now(),
                approved_by="",
                approved_at=None,
            ),
            was,
        )

    def approve_scenario(self, req: Request) -> Any:  # noqa: ANN401
        """Approve a draft that someone else wrote."""
        s = self._scenario(req.params["id"])
        was = _version(json_object(req.body))
        if s.state != "draft":
            raise ApiError(409, f"the scenario is {s.state}, not a draft")
        if s.updated_by == req.caller.actor:
            raise ApiError(409, "the person who last changed a scenario cannot approve it")
        now = self.now()
        out = self._save(
            replace(s, version=was + 1, state="approved", approved_by=req.caller.actor, approved_at=now), was
        )
        self.wake()
        return out

    def archive_scenario(self, req: Request) -> Any:  # noqa: ANN401
        """Take a scenario out of use; its runs stay."""
        s = self._scenario(req.params["id"])
        if s.state == "archived":
            req.unchanged = True
            return scenario_out(s)
        return self._save(
            replace(s, version=s.version + 1, state="archived", updated_by=req.caller.actor, updated_at=self.now()),
            s.version,
        )

    # --- runs ------------------------------------------------------------------------------------

    def outlook(self, req: Request) -> Any:  # noqa: ANN401
        """Every approved scenario over the coming days, from the newest finished runs."""
        v = self._volcano(req.q("volcano"))
        live = {s.id: s.version for s in self.store.scenarios(v.id) if s.state == "approved"}
        runs = self.store.outlook(v.id, self.now() - timedelta(hours=6))
        last = self.store.last_outlook(v.id)
        return {
            "runs": [run_out(r) for r in runs if live.get(r.scenario_id) == r.scenario_version],
            "updated_at": iso(last.created_at) if last else None,
        }

    def runs(self, req: Request) -> Any:  # noqa: ANN401
        """The runs, newest first, without grids."""
        kind = req.q("kind")
        if kind not in (None, "eruption", "outlook"):
            raise ApiError(400, "kind is eruption or outlook", "invalid_field", "kind")
        raw = req.q("limit") or "50"
        if not raw.isdigit() or not 1 <= int(raw) <= 200:
            raise ApiError(400, "limit is a whole number from 1 to 200", "invalid_field", "limit")
        return {"runs": [run_out(r) for r in self.store.runs(req.q("volcano"), kind, int(raw))]}

    def _run(self, rid: str) -> Run:
        r = self.store.run(rid)
        if r is None:
            raise ApiError(404, "no such run")
        return r

    def run(self, req: Request) -> Any:  # noqa: ANN401
        """One run with its grid."""
        r = self._run(req.params["id"])
        return {**run_out(r), "result": r.result}

    def run_inputs(self, req: Request) -> Any:  # noqa: ANN401
        """Everything the run depended on, to repeat or check it."""
        return self._run(req.params["id"]).inputs

    def create_run(self, req: Request) -> Any:  # noqa: ANN401
        """Queue a forecast of an eruption that a person describes."""
        b = json_object(req.body)
        v = self._volcano(b.get("volcano"))
        try:
            eruption = cfg.eruption(b.get("eruption"), self._summit(v))
            note = cfg.text(b.get("note") or "", "note", 500, required=False)
        except Invalid as e:
            raise ApiError(400, str(e), "invalid_field", e.field) from e
        start = parse_time(b.get("start"), "start", self.now())
        state = v.wind.get("state")
        if state not in ("ok", "stale"):
            raise ApiError(409, "there is no wind forecast for this volcano")
        if state == "stale" and b.get("confirm_old_wind") is not True:
            raise ApiError(
                409,
                f"the wind forecast is old, from {v.wind.get('fetched_at')}; confirm to use it",
                field="confirm_old_wind",
            )
        try:
            hours = wind_for(self.source, v.id, [eruption], start, start)
            doc = inputs(self.source, v, self.store.settings(v.id), eruption, start, 0, hours)
        except SourceError as e:
            raise ApiError(502, "the weather service did not answer") from e
        except NoWind as e:
            raise ApiError(409, f"{e}; choose a start nearer now or a shorter eruption", field="start") from e
        r = Run(new_id("ar"), "eruption", v.id, start, req.caller.actor, self.now(), note=note, inputs=doc)
        self.store.add_runs([r])
        self.wake()
        req.status = 202
        return run_out(r)


def _version(b: dict[str, Any]) -> int:
    v = b.get("version")
    if not isinstance(v, int) or isinstance(v, bool) or v < 0:
        raise ApiError(400, "version is the version this change is made to", "invalid_field", "version")
    return v
