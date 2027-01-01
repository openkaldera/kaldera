"""The API served over HTTP: elevation maps, dome growth, scenarios, who may do what, and what is refused."""

from __future__ import annotations

import base64
from datetime import timedelta
from typing import Any
from urllib.parse import urlencode

import numpy as np
import pytest
from conftest import Served
from synth import GROUND, OUTLINE, T0, V, dome

from terrain import tiff
from terrain.geo import to_geo

FLOW = {
    "kind": "pyroclastic",
    "volume_m3": [5e5, 2e6],
    "start": {"type": "sector", "azimuth_deg": 180, "spread_deg": 10, "distance_m": 300},
    "surge": [0.2, 0.3],
}
DRAFT = {"volcano": "v1", "title": "Collapse to the south", "reason": "The dome leans south", "flow": FLOW}


def upload(s: Served, data: bytes, days: float = 0, who: str = "analyst", **q: Any) -> tuple[int, Any]:
    at = (T0 - timedelta(days=days)).strftime("%Y-%m-%dT%H:%M:%SZ")
    about = {"volcano": "v1", "kind": "dome", "surveyed_at": at, "accuracy_m": 0.1, "file_name": "a.tif", **q}
    return s.call("POST", f"/v1/surveys?{urlencode(about)}", who, data)


def settings(s: Served, doc: dict[str, Any], version: int = 0) -> tuple[int, Any]:
    return s.call("PUT", "/v1/volcanoes/v1/settings", body={"version": version, "settings": doc})


def test_who_may_do_what(served: Served) -> None:
    for who, method, path, want in (
        (None, "GET", "/v1/volcanoes", 401),
        ("nobody", "GET", "/v1/volcanoes", 403),
        ("viewer", "GET", "/v1/volcanoes", 200),
        ("viewer", "POST", "/v1/scenarios", 403),
        ("analyst", "PUT", "/v1/volcanoes/v1/settings", 403),
        ("analyst", "DELETE", "/v1/surveys/x", 403),
        ("reviewer", "DELETE", "/v1/surveys/x", 404),
        ("viewer", "GET", "/v1/volcanoes/other", 404),
        ("viewer", "GET", "/v1/runs/x", 404),
    ):
        assert served.call(method, path, who, {} if method in ("POST", "PUT") else None)[0] == want, (who, path)
    served.platform.down = True
    assert served.call("GET", "/v1/volcanoes", "viewer")[0] == 502


def test_a_domes_growth(served: Served) -> None:
    ids = []
    for days, height in ((20, 10), (10, 20), (0, 30)):
        status, s = upload(served, dome(height, days), days)
        assert status == 201, s
        ids.append(s["id"])
    path = "/v1/volcanoes/v1/growth"
    assert served.call("GET", path)[1]["outline"] is False
    assert settings(served, {"dome": {"outline": OUTLINE, "margin_m": 20}})[0] == 200
    assert served.call("GET", path)[1]["pending"] == 2
    served.work()
    g = served.call("GET", path)[1]
    assert g["pending"] == 0
    assert g["reference"] == ids[0]
    first, second, third = g["surveys"]
    assert first["since_reference"] is None
    assert third["since_reference"]["volume_m3"] == pytest.approx(201_000, rel=0.02)
    assert second["rate"]["m3_per_day"] == pytest.approx(10_050, rel=0.03)
    assert third["before"] == ids[1]

    change = served.call("GET", f"/v1/surveys/{ids[2]}/map?against={ids[0]}")[1]
    values = np.frombuffer(base64.b64decode(change["values"]), dtype="<u2")
    assert values.size == change["cols"] * change["rows"]
    assert 18 < change["high"] < 22
    (lat, lon), (lat2, lon2) = to_geo(-200, 0, V.lat, V.lon), to_geo(200, 0, V.lat, V.lon)
    q = urlencode({"from": f"{lon},{lat}", "to": f"{lon2},{lat2}", "against": ids[0]})
    line = served.call("GET", f"/v1/surveys/{ids[2]}/profile?{q}")[1]
    assert line["distance_m"][-1] == pytest.approx(400, abs=1)
    assert max(a - b for a, b in zip(line["elevation_m"], line["against_m"], strict=True)) == pytest.approx(20, abs=0.5)

    # Taking one out of use, with a reason, leaves the others counted.
    assert served.call("PATCH", f"/v1/surveys/{ids[1]}", "analyst", {"excluded": "Fog over the dome"})[0] == 200
    served.work()
    g = served.call("GET", path)[1]
    assert [p["survey"] for p in g["surveys"]] == [ids[0], ids[2]]
    assert g["surveys"][1]["rate"]["days"] == 20

    doc = served.call("GET", "/v1/volcanoes/v1")[1]["settings"]
    doc["dome"]["reference"] = ids[2]
    assert settings(served, doc, 1)[0] == 200
    assert served.call("DELETE", f"/v1/surveys/{ids[2]}")[0] == 409
    assert served.call("DELETE", f"/v1/surveys/{ids[0]}")[0] == 204
    assert not [k for k in served.objects.data if ids[0] in k]


def test_what_an_upload_refuses(served: Served) -> None:
    good = dome(10)
    far = tiff.write(np.ones((9, 9)), 10.0, 50.0, 0.001, 0.001)
    cases: list[tuple[bytes, dict[str, Any], int, str | None]] = [
        (b"nothing", {}, 400, None),
        (far, {}, 400, None),
        (good, {"kind": "map"}, 400, "kind"),
        (good, {"accuracy_m": "good"}, 400, "accuracy_m"),
        (good, {"surveyed_at": "2030-01-01T00:00:00Z"}, 400, "surveyed_at"),
        (good, {"surveyed_at": ""}, 400, "surveyed_at"),
        (good, {"method": "kite"}, 400, "method"),
        (good, {"volcano": "other"}, 404, None),
    ]
    for data, q, want, field in cases:
        status, out = upload(served, data, **q)
        assert (status, out.get("field")) == (want, field), q
    assert upload(served, good)[0] == 201
    assert upload(served, good)[0] == 409
    assert upload(served, b"x", who="viewer")[0] == 403


def test_a_scenario_from_draft_to_approved(served: Served) -> None:
    assert settings(served, {"flow": {"half_km": 6, "members": 10}})[0] == 200
    status, s = served.call("POST", "/v1/scenarios", "analyst", DRAFT)
    assert status == 201
    assert (s["state"], s["version"], s["run"]["status"]) == ("draft", 1, "queued")
    at = f"/v1/scenarios/{s['id']}"
    assert served.call("POST", f"{at}/approve", body={"version": 1})[0] == 409
    served.work()
    run = served.call("GET", f"/v1/runs/{s['run']['id']}", "viewer")[1]
    assert run["status"] == "done", run
    assert run["summary"]["ground"]["source"] == "tiles"
    assert [p["id"] for p in run["summary"]["places"]] == ["bridge"]
    assert run["summary"]["places"][0]["chance"] > 50
    assert run["result"]["cols"] > 1
    assert served.call("GET", f"/v1/runs/{run['id']}/inputs", "viewer")[1]["members"] == 10
    assert served.call("POST", f"{at}/approve", "analyst", {"version": 1})[0] == 403
    status, ok = served.call("POST", f"{at}/approve", body={"version": 1})
    assert (status, ok["state"], ok["approved_by"]) == (200, "approved", "reviewer@example.org")

    change = {"version": 1, "title": "Larger", "reason": "It grew", "flow": {**FLOW, "volume_m3": [1e6, 3e6]}}
    status, n = served.call("PUT", at, body=change)
    assert (status, n["state"], n["version"], n["approved_by"]) == (200, "draft", 2, "")
    assert served.call("PUT", at, body=change)[0] == 409
    served.work()
    status, out = served.call("POST", f"{at}/approve", body={"version": 2})
    assert (status, "last changed" in out["detail"]) == (409, True)
    assert served.call("POST", f"{at}/run", "analyst", {"version": 2})[1]["version"] == 3
    assert served.call("DELETE", at, "analyst")[1]["state"] == "archived"
    assert served.call("POST", f"{at}/run", "analyst", {"version": 3})[0] == 409
    assert len(served.call("GET", "/v1/scenarios?volcano=v1", "viewer")[1]["scenarios"]) == 1


def test_a_flow_that_starts_in_a_river_and_the_uploaded_ground(served: Served) -> None:
    e, n = GROUND.nodes()
    lat, lon = to_geo(e, n, V.lat, V.lon)
    dx, dy = float(lon[0, 1] - lon[0, 0]), float(lat[1, 0] - lat[0, 0])
    data = tiff.write(GROUND.z[::-1], float(lon.min()) - dx / 2, float(lat.max()) + dy / 2, dx, dy)
    status, own = upload(served, data, kind="ground", title="Our map", accuracy_m=2)
    assert status == 201, own
    settings(served, {"flow": {"half_km": 5, "members": 10}})
    served.platform.tiles = False
    start = {"type": "river", "river": "south", "distance_km": 0.5}
    flow = {"kind": "lahar", "volume_m3": [1e5, 2e5], "start": start}
    s = served.call("POST", "/v1/scenarios", "analyst", {**DRAFT, "flow": flow})[1]
    gone = served.call(
        "POST", "/v1/scenarios", "analyst", {**DRAFT, "flow": {**flow, "start": {**start, "river": "x"}}}
    )[1]
    served.work()
    run = served.call("GET", f"/v1/runs/{s['run']['id']}")[1]
    assert run["status"] == "done", run
    assert run["summary"]["ground"]["title"] == "Our map"
    assert run["summary"]["start"]["name"] == "South river"
    assert run["summary"]["rivers"][0]["chance"] == 100
    assert run["result"]["surge"] is None
    failed = served.call("GET", f"/v1/runs/{gone['run']['id']}")[1]
    assert failed["status"] == "failed"
    assert "no longer" in failed["error"]
    served.call("PATCH", f"/v1/surveys/{own['id']}", "analyst", {"excluded": "Old"})
    served.call("POST", f"/v1/scenarios/{s['id']}/run", "analyst", {"version": 1})
    served.work()
    latest = {x["id"]: x["run"] for x in served.call("GET", "/v1/scenarios")[1]["scenarios"]}
    assert "upload one" in latest[s["id"]]["error"]


def test_a_run_waits_for_the_platform(served: Served) -> None:
    s = served.call("POST", "/v1/scenarios", "analyst", DRAFT)[1]
    served.platform.down = True
    r = served.store.claim_run()
    assert r is not None
    assert served.worker.execute(r).status == "queued"
    served.platform.down = False
    assert served.call("GET", f"/v1/runs/{s['run']['id']}")[1]["status"] == "queued"


def test_validation_and_refused_settings(served: Served) -> None:
    assert served.call("GET", "/v1/volcanoes/v1")[1]["validation"]["validated"] is False
    body = {"validated": True, "note": "Matched the last three flows"}
    assert served.call("PUT", "/v1/volcanoes/v1/validation", "analyst", body)[0] == 403
    assert served.call("PUT", "/v1/volcanoes/v1/validation", body=body)[1]["validation"]["by"] == "reviewer@example.org"
    bad: list[tuple[dict[str, Any], str]] = [
        ({"flow": {"members": 5}}, "flow.members"),
        ({"flow": {"lahar": {"speed_ms": [5, 1]}}}, "flow.lahar.speed_ms"),
        ({"dome": {"outline": [[1, 2]]}}, "dome.outline"),
        ({"dome": {"reference": "el-x"}}, "dome.reference"),
        ({"places": [{"id": "A", "name": "a", "lat": 1, "lon": 1}]}, "places[0].id"),
        ({"colour": 1}, "settings"),
    ]
    for doc, field in bad:
        status, out = settings(served, doc)
        assert (status, out.get("field")) == (400, field)
    assert settings(served, {})[0] == 200
    assert settings(served, {})[0] == 409
