"""Every endpoint and rule through HTTP, the outlook and the worker."""

from __future__ import annotations

import threading
from datetime import timedelta
from typing import Any

import pytest
from conftest import Served
from kaldera.service.testing import said
from synth import ERUPTION, PLACES, T0
from test_science import built, program

from ashfall.prepare import Outlook
from ashfall.sources import rfc3339
from ashfall.worker import Worker

V, A, R = "viewer@example.org", "analyst@example.org", "reviewer@example.org"
SCENARIO = {"volcano": "v1", "title": "Medium", "reason": "Like 1990", "eruption": ERUPTION}


def scenario(s: Served, approve: bool = True) -> dict[str, Any]:
    code, sc = s.client.call("POST", "/v1/scenarios", A, SCENARIO)
    assert code == 201 and sc["state"] == "draft" and sc["eruption"]["grain"] == {"median_phi": 1, "sigma_phi": 2}
    if approve:
        code, sc = s.client.call("POST", f"/v1/scenarios/{sc['id']}/approve", R, {"version": sc["version"]})
        assert code == 200 and sc["approved_by"] == R
    return dict(sc)


def test_authorization(served: Served) -> None:
    c = served.client
    assert c.call("GET", "/v1/volcanoes", who=None)[0] == 401
    assert c.call("GET", "/v1/volcanoes", who="nobody@example.org")[0] == 403
    assert c.call("POST", "/v1/runs", V, {"volcano": "v1", "eruption": ERUPTION})[0] == 403
    assert c.call("POST", "/v1/scenarios", V, SCENARIO)[0] == 403
    assert c.call("PUT", "/v1/volcanoes/v1/settings", A, {"version": 0, "settings": {}})[0] == 403
    assert c.call("PUT", "/v1/volcanoes/v1/validation", A, {"validated": True, "note": "x"})[0] == 403


def test_settings_and_validation(served: Served) -> None:
    c = served.client
    v = c.call("GET", "/v1/volcanoes/v1")[1]
    assert v["settings"]["levels"] == [1, 10, 100] and v["settings_version"] == 0 and not v["validation"]["validated"]
    code, v = c.call("PUT", "/v1/volcanoes/v1/settings", R, {"version": 0, "settings": {"places": PLACES}})
    assert code == 200 and v["settings_version"] == 1 and len(v["settings"]["places"]) == 2 and v["settings"]["members"]
    assert c.call("PUT", "/v1/volcanoes/v1/settings", R, {"version": 0, "settings": {}})[1]["code"] == "edit_conflict"
    for bad, field in (
        ({"levels": [10, 1]}, "levels"),
        ({"members": 5}, "members"),
        ({"model": {"alpha": "x"}}, "model.alpha"),
        ({"places": [PLACES[0], PLACES[0]]}, "places[1].id"),
        ({"extra": 1}, "settings"),
    ):
        code, e = c.call("PUT", "/v1/volcanoes/v1/settings", R, {"version": 1, "settings": bad})
        assert (code, e["field"]) == (400, field)
    code, v = c.call("PUT", "/v1/volcanoes/v1/validation", R, {"validated": True, "note": "Against two deposits"})
    assert code == 200 and v["validation"]["validated"] and v["validation"]["by"] == R
    assert c.call("GET", "/v1/volcanoes/none")[0] == 404
    served.platform.down = True
    assert c.call("GET", "/v1/volcanoes")[0] == 502


def test_scenarios_need_a_second_person(served: Served) -> None:
    c = served.client
    code, own = c.call("POST", "/v1/scenarios", R, SCENARIO)
    refused = said(c.call("POST", f"/v1/scenarios/{own['id']}/approve", R, {"version": 1}))
    assert refused == (409, "the person who last changed a scenario cannot approve it")
    sc = scenario(served)
    path = f"/v1/scenarios/{sc['id']}"
    assert c.call("PUT", path, A, {**SCENARIO, "version": 1})[1]["code"] == "edit_conflict"
    code, sc = c.call("PUT", path, A, {**SCENARIO, "title": "Bigger", "version": 2})
    assert code == 200 and sc["state"] == "draft" and sc["approved_by"] == "" and sc["version"] == 3
    low = {**SCENARIO, "eruption": {**ERUPTION, "column_m": [2000, 9000]}}
    assert c.call("POST", "/v1/scenarios", A, low)[1]["field"] == "eruption.column_m"
    assert c.call("POST", "/v1/scenarios", A, {**SCENARIO, "reason": " "})[1]["field"] == "reason"
    assert c.call("POST", "/v1/scenarios", A, {**SCENARIO, "volcano": "low"})[0] == 422
    assert c.call("DELETE", path, A)[1]["state"] == "archived"
    assert c.call("PUT", path, A, {**SCENARIO, "version": 4})[0] == 409
    assert len(c.call("GET", "/v1/scenarios?volcano=v1")[1]["scenarios"]) == 2


def test_old_or_missing_wind_blocks_a_run(served: Served) -> None:
    c, body = served.client, {"volcano": "v1", "eruption": ERUPTION}
    served.platform.wind_state = {"state": "stale", "fetched_at": "2026-10-30T00:00:00Z"}
    code, e = c.call("POST", "/v1/runs", A, body)
    assert (code, e["field"]) == (409, "confirm_old_wind")
    code, r = c.call("POST", "/v1/runs", A, {**body, "confirm_old_wind": True})
    assert code == 202 and r["wind"]["state"] == "stale" and "hours" not in r["wind"]
    served.platform.wind_state = {"state": "none"}
    assert c.call("POST", "/v1/runs", A, {**body, "confirm_old_wind": True})[0] == 409
    served.platform.wind_state = {"state": "ok"}
    late = {**body, "start": rfc3339(T0 + timedelta(days=9))}
    assert c.call("POST", "/v1/runs", A, late)[1]["field"] == "start"


@built
def test_a_run_from_request_to_result(served: Served) -> None:
    c = served.client
    small = {"places": PLACES, "members": 10}
    c.call("PUT", "/v1/volcanoes/v1/settings", R, {"version": 0, "settings": small})
    code, r = c.call("POST", "/v1/runs", A, {"volcano": "v1", "eruption": ERUPTION, "note": "Seen from the post"})
    assert code == 202 and r["status"] == "queued" and r["places"] == []
    assert Worker(served.store, program(), 2).drain(threading.Event()) == 1
    code, r = c.call("GET", f"/v1/runs/{r['id']}")
    assert code == 200 and r["status"] == "done" and r["model_version"].startswith("Tephra2")
    assert r["created_by"] == A and r["result"]["mass_kg"]["estimated"] and r["places"][0]["chance"][0] > 90
    assert c.call("GET", "/v1/runs?volcano=v1&kind=eruption")[1]["runs"][0]["id"] == r["id"]
    i = c.call("GET", f"/v1/runs/{r['id']}/inputs")[1]
    assert i["seed"] >= 0 and i["wind"]["hours"] and len(i["ground"]["elevation_m"]) == 65 * 65
    assert c.call("GET", "/v1/runs/none")[0] == 404
    assert c.call("GET", "/v1/runs?limit=0")[0] == 400


def test_the_outlook_follows_the_wind_and_the_scenarios(served: Served) -> None:
    c, o = served.client, Outlook(served.store, served.platform)
    assert o.refresh(T0) == 0
    sc = scenario(served)
    assert o.refresh(T0) == 12
    assert o.refresh(T0 + timedelta(hours=1)) == 0
    served.platform.wind_state = {**served.platform.wind_state, "fetched_at": rfc3339(T0 + timedelta(hours=3))}
    assert o.refresh(T0 + timedelta(hours=3)) == 0, "not more often than every six hours"
    assert o.refresh(T0 + timedelta(hours=7)) == 12
    queued = c.call("GET", "/v1/runs?kind=outlook&limit=200")[1]["runs"]
    assert len(queued) == 12, "the older queue is replaced"
    assert {r["start"][11:13] for r in queued} == {"00", "06", "12", "18"} and queued[0]["window_h"] == 6
    served.platform.wind_state = {"state": "stale", "fetched_at": "x"}
    assert o.refresh(T0 + timedelta(hours=20)) == 0
    served.platform.wind_state = {"state": "ok", "fetched_at": "y"}
    r = served.store.claim_run()
    assert r is not None
    r.status, r.places = "done", []
    served.store.finish(r)
    got = c.call("GET", "/v1/outlook?volcano=v1")[1]
    assert [x["scenario"]["id"] for x in got["runs"]] == [sc["id"]] and got["updated_at"]
    c.call("DELETE", f"/v1/scenarios/{sc['id']}", A)
    assert c.call("GET", "/v1/outlook?volcano=v1")[1]["runs"] == []


def test_an_eruption_goes_before_the_outlook(served: Served) -> None:
    scenario(served)
    Outlook(served.store, served.platform).refresh(T0)
    code, r = served.client.call("POST", "/v1/runs", A, {"volcano": "v1", "eruption": ERUPTION})
    first = served.store.claim_run()
    assert code == 202 and first is not None and first.id == r["id"]


@pytest.mark.parametrize("days,want", [(1, 4), (5, 20)])
def test_outlook_days_and_switch(served: Served, days: int, want: int) -> None:
    scenario(served)
    served.platform.covers = (T0 - timedelta(days=1), T0 + timedelta(days=9))
    doc = {"outlook": {"enabled": True, "days": days, "every_h": 6}}
    served.client.call("PUT", "/v1/volcanoes/v1/settings", R, {"version": 0, "settings": doc})
    assert Outlook(served.store, served.platform).refresh(T0) == want
    off = {"outlook": {"enabled": False}}
    served.client.call("PUT", "/v1/volcanoes/v1/settings", R, {"version": 1, "settings": off})
    assert Outlook(served.store, served.platform).refresh(T0 + timedelta(days=1)) == 0
