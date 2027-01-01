"""The HTTP API of contracts/openapi/terrain.yaml: routes, the permission each needs, and the rules."""

from __future__ import annotations

import base64
import math
from collections.abc import Callable
from dataclasses import replace
from datetime import datetime, timedelta, timezone
from typing import Any

import numpy as np
from kaldera.service.http import ApiError, Request, Routes, json_object, parse_time
from kaldera.service.ids import new_id

from . import growth, tiff, volume
from . import settings as cfg
from .geo import Grid, to_local
from .maps import keep
from .objstore import ObjectError, Objects
from .prepare import corners, ground_map, ring_of
from .settings import Invalid
from .sources import Source, SourceError, Volcano
from .store import Conflict, Run, Scenario, Settings, Store, Survey, Validation

READ = "terrain.runs.read"
SCENARIOS_UPDATE = "terrain.scenarios.update"
SCENARIOS_APPROVE = "terrain.scenarios.approve"
SURVEYS_UPDATE = "terrain.surveys.update"
SURVEYS_DELETE = "terrain.surveys.delete"
SETTINGS_UPDATE = "terrain.settings.update"
BASE = "//terrain.openkaldera.org/"
SHOWN = 400  # nodes along the longer side of a map sent to the console


def iso(t: datetime | None) -> str | None:
    """RFC 3339 in UTC with Z."""
    return t.astimezone(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ") if t else None


def survey_out(s: Survey) -> dict[str, Any]:
    """The API form of an elevation map."""
    return {
        "name": f"{BASE}surveys/{s.id}",
        **{k: getattr(s, k) for k in ("id", "volcano", "kind", "title", "method", "accuracy_m", "note", "excluded")},
        "surveyed_at": iso(s.surveyed_at),
        "file_name": s.file_name,
        "file_bytes": s.file_bytes,
        **{k: s.frame[k] for k in ("step_m", "area", "low_m", "high_m", "known")},
        "created_by": s.created_by,
        "created_at": iso(s.created_at),
    }


def run_out(r: Run) -> dict[str, Any]:
    """The API form of a run, without its map."""
    return {
        "name": f"{BASE}runs/{r.id}",
        "id": r.id,
        "volcano": r.volcano,
        "scenario": r.scenario_id,
        "scenario_version": r.scenario_version,
        "flow": r.flow,
        "status": r.status,
        "error": r.error,
        "created_by": r.created_by,
        "created_at": iso(r.created_at),
        "finished_at": iso(r.finished_at),
        "seconds": r.seconds,
        "model_version": r.model_version,
        "summary": r.summary,
    }


def scenario_out(s: Scenario, run: Run | None) -> dict[str, Any]:
    """The API form of a scenario with the newest run of its present version."""
    return {
        "name": f"{BASE}scenarios/{s.id}",
        "id": s.id,
        "volcano": s.volcano,
        "version": s.version,
        "state": s.state,
        "title": s.title,
        "reason": s.reason,
        "flow": s.flow,
        "created_by": s.created_by,
        "created_at": iso(s.created_at),
        "updated_by": s.updated_by,
        "updated_at": iso(s.updated_at),
        "approved_by": s.approved_by,
        "approved_at": iso(s.approved_at),
        "run": run_out(run) if run else None,
    }


class Api(Routes):
    """Route table and handlers."""

    service = "terrain"
    max_body = 512 << 10

    def __init__(
        self,
        store: Store,
        objects: Objects,
        source: Source,
        wake: Callable[[], None] | None = None,
        now: Callable[[], datetime] | None = None,
    ) -> None:
        super().__init__()
        self.store, self.objects, self.source = store, objects, source
        self.wake = wake or (lambda: None)
        self.now = now or (lambda: datetime.now(timezone.utc))
        r = self.route
        r("GET", "/v1/volcanoes", READ, self.volcanoes)
        r("GET", "/v1/volcanoes/{id}", READ, self.volcano)
        r("GET", "/v1/volcanoes/{id}/growth", READ, self.growth)
        r("PUT", "/v1/volcanoes/{id}/settings", SETTINGS_UPDATE, self.put_settings)
        r("PUT", "/v1/volcanoes/{id}/validation", SCENARIOS_APPROVE, self.put_validation)
        r("GET", "/v1/surveys", READ, self.surveys)
        r("POST", "/v1/surveys", SURVEYS_UPDATE, self.upload, raw=True)
        r("PATCH", "/v1/surveys/{id}", SURVEYS_UPDATE, self.update_survey)
        r("DELETE", "/v1/surveys/{id}", SURVEYS_DELETE, self.delete_survey)
        r("GET", "/v1/surveys/{id}/map", READ, self.survey_map)
        r("GET", "/v1/surveys/{id}/profile", READ, self.survey_profile)
        r("GET", "/v1/scenarios", READ, self.scenarios)
        r("POST", "/v1/scenarios", SCENARIOS_UPDATE, self.create_scenario)
        r("PUT", "/v1/scenarios/{id}", SCENARIOS_UPDATE, self.update_scenario)
        r("DELETE", "/v1/scenarios/{id}", SCENARIOS_UPDATE, self.archive_scenario)
        r("POST", "/v1/scenarios/{id}/run", SCENARIOS_UPDATE, self.run_scenario)
        r("POST", "/v1/scenarios/{id}/approve", SCENARIOS_APPROVE, self.approve_scenario)
        r("GET", "/v1/runs/{id}", READ, self.run)
        r("GET", "/v1/runs/{id}/inputs", READ, self.run_inputs)

    # --- volcanoes -------------------------------------------------------------------------------

    def _volcanoes(self) -> dict[str, Volcano]:
        try:
            return self.source.volcanoes()
        except SourceError as e:
            raise ApiError(502, "the registry did not answer") from e

    def _volcano(self, vid: Any) -> Volcano:  # noqa: ANN401
        if not isinstance(vid, str) or not vid:
            raise ApiError(400, "volcano is required", "field_required", "volcano")
        v = self._volcanoes().get(vid)
        if v is None:
            raise ApiError(404, "no such volcano, or it has no position in the registry")
        return v

    def _volcano_out(self, v: Volcano) -> dict[str, Any]:
        s, ok, own = self.store.settings(v.id), self.store.validation(v.id), ground_map(self.store.surveys(v.id))
        return {
            "id": v.id,
            "display_name": v.name,
            "lat": v.lat,
            "lon": v.lon,
            "elevation_m": v.elevation_m,
            "ground_map": own.id if own else None,
            "settings": s.doc,
            "settings_version": s.version,
            "flow_settings": cfg.flow_settings(s.doc),
            "settings_updated_by": s.updated_by,
            "settings_updated_at": iso(s.updated_at),
            "validation": {"validated": ok.validated, "note": ok.note, "by": ok.by, "at": iso(ok.at)},
        }

    def volcanoes(self, _req: Request) -> Any:  # noqa: ANN401
        """Every volcano with a position, its settings and whether the flow model was validated for it."""
        got = self._volcanoes()
        return {"volcanoes": [self._volcano_out(got[k]) for k in sorted(got)]}

    def volcano(self, req: Request) -> Any:  # noqa: ANN401
        """One volcano."""
        return self._volcano_out(self._volcano(req.params["id"]))

    def put_settings(self, req: Request) -> Any:  # noqa: ANN401
        """Replace a volcano's settings."""
        v = self._volcano(req.params["id"])
        b = json_object(req.body)
        was = _version(b)
        try:
            doc = cfg.volcano_doc(b.get("settings"))
        except Invalid as e:
            raise ApiError(400, str(e), "invalid_field", e.field) from e
        ref = doc["dome"]["reference"]
        if ref and ref not in {s.id for s in self.store.surveys(v.id) if s.kind == "dome"}:
            raise ApiError(
                400, "dome.reference is not a dome survey of this volcano", "invalid_field", "dome.reference"
            )
        try:
            self.store.put_settings(Settings(v.id, was + 1, doc, req.caller.actor, self.now()))
        except Conflict as e:
            raise ApiError(409, "someone else changed the settings; reload them", "edit_conflict") from e
        self.wake()
        return self._volcano_out(v)

    def put_validation(self, req: Request) -> Any:  # noqa: ANN401
        """Say whether the flow model was validated for a volcano."""
        v = self._volcano(req.params["id"])
        b = json_object(req.body)
        if not isinstance(b.get("validated"), bool):
            raise ApiError(400, "validated must be true or false", "invalid_field", "validated")
        note = self._checked(lambda: cfg.text(b.get("note"), "note", 2000))
        self.store.put_validation(Validation(v.id, b["validated"], note, req.caller.actor, self.now()))
        return self._volcano_out(v)

    @staticmethod
    def _checked(fn: Callable[[], Any]) -> Any:  # noqa: ANN401
        try:
            return fn()
        except Invalid as e:
            raise ApiError(400, str(e), "invalid_field", e.field) from e

    # --- elevation maps --------------------------------------------------------------------------

    def _survey(self, sid: str) -> Survey:
        s = self.store.survey(sid)
        if s is None:
            raise ApiError(404, "no such elevation map")
        return s

    def surveys(self, req: Request) -> Any:  # noqa: ANN401
        """The elevation maps of a volcano, or of all, oldest first."""
        return {"surveys": [survey_out(s) for s in self.store.surveys(req.q("volcano"))]}

    def upload(self, req: Request) -> Any:  # noqa: ANN401
        """Keep a GeoTIFF as an elevation map."""
        v = self._volcano(req.q("volcano"))
        if req.q("kind") not in ("ground", "dome"):
            raise ApiError(400, "kind is ground or dome", "invalid_field", "kind")
        name = (req.q("file_name") or "map.tif")[:200]
        about = self._about(
            {
                "title": req.q("title") or name,
                "method": req.q("method") or "drone",
                "note": req.q("note") or "",
                "accuracy_m": _float(req.q("accuracy_m"), "accuracy_m"),
                "surveyed_at": req.q("surveyed_at"),
            }
        )
        if "surveyed_at" not in about:
            raise ApiError(400, "surveyed_at is required", "field_required", "surveyed_at")
        if not req.raw:
            raise ApiError(400, "the body is the GeoTIFF file", "invalid_body")
        try:
            s = keep(
                self.store, self.objects, v, str(req.q("kind")), name, req.raw, about, req.caller.actor, self.now()
            )
        except tiff.Unreadable as e:
            raise ApiError(400, str(e), "invalid_body") from e
        except ObjectError as e:
            raise ApiError(502, "the object store did not answer") from e
        except Conflict as e:
            raise ApiError(409, "this file was uploaded before") from e
        self.wake()
        req.status = 201
        return survey_out(s)

    def _about(self, b: dict[str, Any]) -> dict[str, Any]:
        out: dict[str, Any] = {}

        def read() -> None:
            if "title" in b:
                out["title"] = cfg.text(b["title"], "title", 120)
            if "note" in b:
                out["note"] = cfg.text(b["note"], "note", 2000, required=False)
            if "excluded" in b:
                out["excluded"] = cfg.text(b["excluded"], "excluded", 500, required=False)
            if "accuracy_m" in b:
                out["accuracy_m"] = cfg.number(b["accuracy_m"], "accuracy_m", 0.01, 100)
            if "method" in b:
                if b["method"] not in cfg.METHODS:
                    raise Invalid("method", f"is one of {', '.join(cfg.METHODS)}")
                out["method"] = b["method"]

        self._checked(read)
        if b.get("surveyed_at"):
            if not isinstance(b["surveyed_at"], str):
                raise ApiError(400, "surveyed_at must be an RFC 3339 time", "invalid_field", "surveyed_at")
            at = parse_time(b["surveyed_at"], "surveyed_at", self.now())
            if at > self.now() + timedelta(hours=1):
                raise ApiError(400, "surveyed_at is in the future", "invalid_field", "surveyed_at")
            out["surveyed_at"] = at
        return out

    def update_survey(self, req: Request) -> Any:  # noqa: ANN401
        """Change what is said about a map, or take it out of use with a reason."""
        s = self._survey(req.params["id"])
        changed = replace(s, **self._about(json_object(req.body)))
        if changed == s:
            req.unchanged = True
            return survey_out(s)
        self.store.save_survey(changed)
        self.wake()
        return survey_out(changed)

    def delete_survey(self, req: Request) -> Any:  # noqa: ANN401
        """Remove a map and its file for good."""
        s = self._survey(req.params["id"])
        if self.store.settings(s.volcano).doc["dome"]["reference"] == s.id:
            raise ApiError(409, "the volumes are counted from this survey; choose another reference first")
        self.store.drop_survey(s.id)
        for key in (s.grid_key, s.file_key):
            try:
                self.objects.delete(key)
            except ObjectError as e:
                raise ApiError(502, "the map is gone, but its file could not be removed from the object store") from e
        self.wake()
        req.status = 204

    def _grid(self, s: Survey) -> Grid:
        try:
            return Grid.load(self.objects.get(s.grid_key))
        except ObjectError as e:
            raise ApiError(502, "the object store did not answer") from e

    def _pair(self, req: Request) -> tuple[Survey, Survey | None, Volcano]:
        s = self._survey(req.params["id"])
        other = self._survey(str(req.q("against"))) if req.q("against") else None
        if other and (other.volcano != s.volcano or other.kind != s.kind):
            raise ApiError(400, "the two maps are not of the same volcano and kind", "invalid_field", "against")
        return s, other, self._volcano(s.volcano)

    def survey_map(self, req: Request) -> Any:  # noqa: ANN401
        """Heights, or with against= the change since another survey around the dome, for drawing."""
        s, other, v = self._pair(req)
        g, shift = self._grid(s), None
        if other:
            doc = self.store.settings(v.id).doc["dome"]
            if not doc["outline"]:
                raise ApiError(409, "the dome has no outline yet")
            ring = ring_of(doc["outline"], v)
            stated = math.hypot(s.accuracy_m, other.accuracy_m)
            base = self._grid(other)
            shift = volume.compare(base, g, ring, doc["margin_m"], doc["alike_m"], stated)["shift"]
            g = volume.difference(base, g, ring, doc["margin_m"], shift)
        f = max(1, math.ceil(max(g.rows, g.cols) / SHOWN))
        g = g.reduced(f)
        if not np.isfinite(g.z).any():
            raise ApiError(409, "the two surveys do not cover the dome together")
        return {"area": corners(g, v), **_packed(g), "shift": shift}

    def survey_profile(self, req: Request) -> Any:  # noqa: ANN401
        """Heights along a line, for one survey or two."""
        s, other, v = self._pair(req)
        a, b = (_point(req.q(k), k) for k in ("from", "to"))
        (x1, y1), (x2, y2) = (to_local(lat, lon, v.lat, v.lon) for lon, lat in (a, b))
        length = math.hypot(x2 - x1, y2 - y1)
        if not 1 <= length <= 100_000:
            raise ApiError(400, "the line must be between 1 m and 100 km long", "invalid_field", "to")
        t = np.linspace(0, 1, 300)
        e, n = x1 + (x2 - x1) * t, y1 + (y2 - y1) * t

        def heights(x: Survey) -> list[float | None]:
            return [round(float(h), 2) if np.isfinite(h) else None for h in self._grid(x).at(e, n)]

        return {
            "distance_m": [round(float(d), 1) for d in t * length],
            "elevation_m": heights(s),
            "against_m": heights(other) if other else None,
        }

    def growth(self, req: Request) -> Any:  # noqa: ANN401
        """The dome's volume at every survey and its rate of growth."""
        v = self._volcano(req.params["id"])
        out = growth.series(self.store.settings(v.id), self.store.surveys(v.id), self.store.comparisons(v.id), v)
        return {**out, "surveys": [{**p, "at": iso(p["at"])} for p in out["surveys"]]}

    # --- scenarios -------------------------------------------------------------------------------

    def _scenario(self, sid: str) -> Scenario:
        s = self.store.scenario(sid)
        if s is None:
            raise ApiError(404, "no such scenario")
        return s

    def _out(self, s: Scenario) -> dict[str, Any]:
        return scenario_out(s, self.store.latest(s.volcano).get((s.id, s.version)))

    def _fields(self, b: dict[str, Any]) -> dict[str, Any]:
        return dict(
            self._checked(
                lambda: {
                    "title": cfg.text(b.get("title"), "title", 80),
                    "reason": cfg.text(b.get("reason"), "reason", 2000),
                    "flow": cfg.flow(b.get("flow")),
                }
            )
        )

    def _save(self, s: Scenario, was: int) -> None:
        try:
            self.store.save_scenario(s, was)
        except Conflict as e:
            raise ApiError(409, "someone else changed the scenario; reload it", "edit_conflict") from e

    def _queue(self, s: Scenario, by: str) -> None:
        self.store.add_run(Run(new_id("fr"), s.volcano, s.id, s.version, s.flow, by, self.now()))
        self.wake()

    def scenarios(self, req: Request) -> Any:  # noqa: ANN401
        """The scenarios of a volcano, or of all, each with the newest run of its present version."""
        runs = self.store.latest(req.q("volcano"))
        got = self.store.scenarios(req.q("volcano"))
        return {"scenarios": [scenario_out(s, runs.get((s.id, s.version))) for s in got]}

    def create_scenario(self, req: Request) -> Any:  # noqa: ANN401
        """Prepare a scenario, as a draft, and compute it."""
        b = json_object(req.body)
        v = self._volcano(b.get("volcano"))
        now, by = self.now(), req.caller.actor
        s = Scenario(new_id("fs"), v.id, 1, "draft", **self._fields(b), created_by=by, created_at=now, updated_by=by,
                     updated_at=now)  # fmt: skip
        self.store.add_scenario(s)
        self._queue(s, by)
        req.status = 201
        return self._out(s)

    def _redraft(self, s: Scenario, was: int, by: str, fields: dict[str, Any]) -> dict[str, Any]:
        if s.state == "archived":
            raise ApiError(409, "the scenario is archived")
        n = replace(s, **fields, version=was + 1, state="draft", updated_by=by, updated_at=self.now(), approved_by="",
                    approved_at=None)  # fmt: skip
        self._save(n, was)
        self._queue(n, by)
        return self._out(n)

    def update_scenario(self, req: Request) -> Any:  # noqa: ANN401
        """Change a scenario, which makes it a draft again, and compute it."""
        s = self._scenario(req.params["id"])
        b = json_object(req.body)
        return self._redraft(s, _version(b), req.caller.actor, self._fields(b))

    def run_scenario(self, req: Request) -> Any:  # noqa: ANN401
        """Compute it again with the present settings and elevation map; an approved one becomes a draft."""
        s = self._scenario(req.params["id"])
        was = _version(json_object(req.body))
        req.status = 202
        return self._redraft(s, was, req.caller.actor, {})

    def approve_scenario(self, req: Request) -> Any:  # noqa: ANN401
        """Approve a draft that someone else wrote, once its result is there to be seen."""
        s = self._scenario(req.params["id"])
        was = _version(json_object(req.body))
        if s.state != "draft":
            raise ApiError(409, f"the scenario is {s.state}, not a draft")
        if s.updated_by == req.caller.actor:
            raise ApiError(409, "the person who last changed a scenario cannot approve it")
        run = self.store.latest(s.volcano).get((s.id, s.version))
        if run is None or run.status != "done":
            raise ApiError(409, "the scenario has no result to approve yet")
        n = replace(s, state="approved", approved_by=req.caller.actor, approved_at=self.now())
        self._save(n, was)
        return self._out(n)

    def archive_scenario(self, req: Request) -> Any:  # noqa: ANN401
        """Take a scenario out of use; its runs stay."""
        s = self._scenario(req.params["id"])
        if s.state == "archived":
            req.unchanged = True
            return self._out(s)
        n = replace(s, state="archived", updated_by=req.caller.actor, updated_at=self.now())
        self._save(n, s.version)
        return self._out(n)

    # --- runs ------------------------------------------------------------------------------------

    def _run(self, rid: str) -> Run:
        r = self.store.run(rid)
        if r is None:
            raise ApiError(404, "no such run")
        return r

    def run(self, req: Request) -> Any:  # noqa: ANN401
        """One run with its map."""
        r = self._run(req.params["id"])
        return {**run_out(r), "result": r.result}

    def run_inputs(self, req: Request) -> Any:  # noqa: ANN401
        """Everything the run depended on, to repeat or check it."""
        r = self._run(req.params["id"])
        if r.inputs is None:
            raise ApiError(409, "the run has not read its inputs yet")
        return r.inputs


def _packed(g: Grid) -> dict[str, Any]:
    """Values as 16-bit numbers between the lowest and the highest, 0 for none, from the south-west."""
    low, high = float(np.nanmin(g.z)), float(np.nanmax(g.z))
    span = max(high - low, 1e-6)
    v = np.where(np.isfinite(g.z), 1 + np.rint((g.z - low) / span * 65534), 0).astype("<u2")
    return {
        "cols": g.cols,
        "rows": g.rows,
        "step_m": round(g.step, 3),
        "low": round(low, 3),
        "high": round(low + span, 3),
        "values": base64.b64encode(v.tobytes()).decode(),
    }


def _float(v: str | None, field: str) -> float:
    try:
        return float(v or "")
    except ValueError as e:
        raise ApiError(400, f"{field} must be a number", "invalid_field", field) from e


def _point(v: str | None, field: str) -> tuple[float, float]:
    try:
        lon, lat = (float(x) for x in (v or "").split(","))
    except ValueError as e:
        raise ApiError(
            400, f"{field} is a longitude and a latitude with a comma between", "invalid_field", field
        ) from e
    if not (-180 <= lon <= 180 and -90 <= lat <= 90):
        raise ApiError(400, f"{field} is outside the world", "invalid_field", field)
    return lon, lat


def _version(b: dict[str, Any]) -> int:
    v = b.get("version")
    if not isinstance(v, int) or isinstance(v, bool) or v < 0:
        raise ApiError(400, "version is the version this change is made to", "invalid_field", "version")
    return v
