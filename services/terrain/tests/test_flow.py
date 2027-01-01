"""Flow paths on a cone with one valley: the area and section laws, the way down, the ash cloud and chances."""

from __future__ import annotations

import base64
import math
from copy import deepcopy
from typing import Any

import numpy as np
import pytest
from shapes import cone, gully

from terrain.flow import RunError, compute, descend, energy_line, fill, one
from terrain.geo import Grid
from terrain.settings import DEFAULTS

G = cone()


def doc(**flow: Any) -> dict[str, Any]:
    f = DEFAULTS["flow"]
    start = {"type": "sector", "azimuth_deg": 180.0, "spread_deg": 5.0, "distance_m": 300.0}
    south = {"name": "South", "lat": 0, "lon": 0, "kind": "place", "population": 9, "river": "", "distance_km": None}
    return {
        "flow": {"kind": "pyroclastic", "volume_m3": [1e6, 1e6], "start": start, "surge": None, **flow},
        "top_m": 2000.0,
        "seed": 1,
        "members": 20,
        "model": {**f["pyroclastic"], "spread": 0.0, "terrain_error_m": 0.0},
        "places": [
            {"id": "near", "e": 0.0, "n": -1000.0, **south},
            {"id": "north", "e": 0.0, "n": 1500.0, **south},
            {"id": "far", "e": 0.0, "n": -90000.0, **south},
        ],
        "rivers": [
            {"id": "south", "name": "South river", "line": gully(G)},
            {"id": "west", "name": "West river", "line": [(-200.0, 0.0), (-5000.0, 0.0)]},
        ],
    }


def test_the_way_down_follows_the_valley() -> None:
    row, col = round((-300 - G.n0) / G.step), round(-G.e0 / G.step)
    path, off = descend(G.z, row, col, G.step, 3000)
    assert not off
    assert all(abs(G.e0 + c * G.step) <= G.step for _, c in path)
    assert G.n0 + path[-1][0] * G.step == pytest.approx(-3300, abs=2 * G.step)


def test_a_flow_leaves_a_hollow_over_its_lowest_edge() -> None:
    z = 50.0 - np.arange(30) + 10 * np.abs(np.arange(9) - 4)[:, None]
    z[4, 10] = 33.0
    path, _ = descend(z, 4, 5, 1.0, 25)
    assert (4, 10) in path
    assert path[-1][1] > 20


@pytest.mark.parametrize("volume", [1e5, 1e6])
def test_the_ground_covered_follows_the_volume(volume: float) -> None:
    plan = 35 * volume ** (2 / 3)
    f = one(G, G.z, 0.0, -300.0, 0.05 * volume ** (2 / 3), plan)
    assert len(f.nodes) * G.step**2 == pytest.approx(plan, rel=0.25)
    assert not f.left
    assert f.runout > 0


def test_a_section_holds_its_area() -> None:
    z = np.broadcast_to(np.abs(np.arange(101) - 50.0), (41, 101)).copy()
    path = [(r, 50) for r in range(40, 0, -1)]
    nodes, _ = fill(z, 1.0, path, 100.0, 1e9)
    row = nodes[(nodes // 101) == 20] % 101
    # A V-shaped valley with walls of 45° and a section of 100 m² is filled 10 m deep.
    assert np.ptp(row) == pytest.approx(19, abs=2)


def test_the_ash_cloud_stops_where_the_line_meets_the_ground() -> None:
    limit = energy_line(G, 2000.0)
    e, n = G.nodes()
    north = (np.abs(e) < 1) & (n > 1000)
    assert limit[north] == pytest.approx(0.25, abs=0.01)
    wall = Grid(G.e0, G.n0, G.step, G.z + np.where((n > 2000) & (n < 2200), 400.0, 0.0))
    behind = energy_line(wall, 2000.0)[(np.abs(e) < 1) & (n > 2300) & (n < 2600)]
    assert np.max(behind) < 0.1


def test_a_run_gives_chances() -> None:
    out = compute(doc(surge=[0.2, 0.3]), G)
    near, north, far = out["places"]
    assert near["chance"] == 100
    assert near["arrival_min"][0] < near["arrival_min"][1]
    assert north["chance"] == 0
    assert north["arrival_min"] is None
    assert 40 <= north["surge"] <= 60
    assert not far["covered"]
    south, west = out["rivers"]
    assert south["chance"] == 100
    assert south["furthest_km"][0] > 1
    assert west == {"id": "west", "name": "West river", "chance": 0, "furthest_km": None}
    r = out["result"]
    flow = np.frombuffer(base64.b64decode(r["flow"]), dtype=np.uint8)
    assert flow.size == r["cols"] * r["rows"]
    assert np.max(flow) == 100


def test_the_same_inputs_give_the_same_answer() -> None:
    d = doc()
    d["model"] |= {"spread": 0.35, "terrain_error_m": 5.0}
    a, b = compute(deepcopy(d), G), compute(deepcopy(d), G)
    assert a["result"] == b["result"]
    low, middle, high = a["result"]["runout_m"]
    assert low < middle < high


def test_a_start_off_the_map_fails_in_words() -> None:
    start = {"type": "river", "at": [9e4, 0.0]}
    with pytest.raises(RunError, match="outside"):
        compute(doc(start=start), G)
    assert math.isfinite(np.max(G.z))
