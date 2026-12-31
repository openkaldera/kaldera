"""Wind, eruption values and Tephra2 itself."""

from __future__ import annotations

import itertools
import math
import os
from dataclasses import replace
from datetime import timedelta
from pathlib import Path
from typing import Any

import numpy as np
import pytest
from synth import ERUPTION, PLACES, T0, FakePlatform

from ashfall import eruption, prepare, settings, tephra2, wind
from ashfall.forecast import RunError, compute
from ashfall.geo import Terrain, ground, to_local
from ashfall.store import Settings

TOOLS = Path(__file__).resolve().parents[3] / "bin" / "tephra2"
built = pytest.mark.skipif(not (TOOLS / "tephra2").exists(), reason="Tephra2 not built (make tephra2)")


def program() -> tephra2.Program:
    os.environ["ASHFALL_TOOLS"] = str(TOOLS)
    return tephra2.Program.find()


def run_inputs(from_deg: float = 90.0, er: dict[str, Any] = ERUPTION, **doc: Any) -> dict[str, Any]:
    src = FakePlatform(from_deg)
    v = src.volcanoes()["v1"]
    s = Settings("v1", 1, settings.volcano_doc({"members": 10, "half_km": 40, "places": PLACES, **doc}))
    e = settings.eruption(er, 2900)
    return prepare.inputs(src, v, s, e, T0, 0, prepare.wind_for(src, "v1", [e], T0, T0))


def test_wind_is_written_as_where_it_blows_to() -> None:
    rows = wind.profile([[100, 10, 90], [20000, 10, 90]], 10000)
    assert rows[0][0] == 1 and rows[-1][0] >= 10000
    assert all(abs(d % 360 - 270) < 0.01 and abs(s - 10) < 1e-9 for _, s, d in rows)


def test_wind_through_north_does_not_swing_through_south() -> None:
    rows = wind.profile([[100, 10, 170], [10000, 10, 190]], 10000)
    steps = [abs(b[2] - a[2]) for a, b in itertools.pairwise(rows)]
    assert max(steps) < 5
    assert all(math.cos(math.radians(d)) > 0.9 for _, _, d in rows)


def test_opposite_winds_cancel_between_levels() -> None:
    u, v = wind.at_height([[0.1, 10, 90], [1000, 10, 270]], 500)
    assert math.hypot(u, v) < 0.01


def test_levels_are_cleaned() -> None:
    assert wind.usable([(500, 5, 10), (-20, 1, 1), (100, 2, 20), (100, 3, 30)]) == [[100, 2, 20], [500, 5, 10]]


def test_mass_follows_the_published_relation() -> None:
    # Mastin et al. (2009): H = 2.00 V^0.241, so 2 km is 1 m³/s of dense rock.
    assert eruption.mass_rate_kg_s(2000) == pytest.approx(2500)
    assert eruption.mass_rate_kg_s(2000 * 10**0.241) == pytest.approx(25000)
    assert eruption.estimate_mass_kg(2000, 2) == pytest.approx(2500 * 7200)


def test_members_repeat_and_cover_the_ranges() -> None:
    e = settings.eruption(ERUPTION, 2900)
    a = eruption.members(e, 2900, 6, 0.3, 30, 7)
    assert a == eruption.members(e, 2900, 6, 0.3, 30, 7) != eruption.members(e, 2900, 6, 0.3, 30, 8)
    assert min(m.column_m for m in a) < 9200 and max(m.column_m for m in a) > 11800
    assert all(1 <= m.duration_h <= 2 and 0 <= m.offset_h <= 6 for m in a)
    long = replace(a[0], duration_h=8.0, offset_h=1.0)
    assert [round(t, 2) for t, _ in long.segments()] == [2.33, 5.0, 7.67] and sum(s for _, s in long.segments()) == 1


def test_coarse_grains_fall_faster() -> None:
    t = [eruption.fall_time_s(p, 10000, 0, 2600, 1000) for p in (-3, 0, 3, 6)]
    assert t == sorted(t) and 300 < t[0] < 1500 and t[-1] > 86400


def test_ground_beyond_the_tiles_is_their_border() -> None:
    t = Terrain.of({"cols": 3, "rows": 3, "e0_m": -1000, "n0_m": -1000, "step_m": 1000,
                    "elevation_m": [100, 100, 100, 100, 900, 100, 100, 100, None]})  # fmt: skip
    z = ground(t, np.array([0.0, 500.0, 50_000.0]), np.array([0.0, 0.0, 0.0]))
    assert list(z) == [900, 500, 100] and list(ground(None, z, z)) == [0, 0, 0]
    assert to_local(-7.5, -179.9, -7.5, 179.9)[0] == pytest.approx(0.2 * 111320 * math.cos(math.radians(7.5)))


def test_coarse_phi() -> None:
    p = [0.0] * tephra2.SIZES
    assert tephra2.coarse_phi(p) is None
    p[4], p[10] = 3.0, 97.0
    assert tephra2.coarse_phi(p) == tephra2.size_phi(10)


@built
def test_the_erupted_mass_lands_downwind() -> None:
    e, n = (g.ravel() for g in np.meshgrid(np.arange(-300e3, 60e3, 3000.0), np.arange(-90e3, 90e3, 3000.0)))
    model = settings.DEFAULTS["model"]
    conf = tephra2.config(2900, 11000, 1e10, {"median_phi": 0.0, "sigma_phi": 1.0}, model)
    w = wind.text(wind.profile([[100, 10, 90], [20000, 10, 90]], 11000))
    load, sizes = tephra2.run(program(), conf, tephra2.points(e, n, np.zeros(e.size)), w, e.size, 1)
    assert load.sum() * 9e6 == pytest.approx(1e10, rel=0.03)
    assert (e * load).sum() / load.sum() < -5000 and abs((n * load).sum() / load.sum()) < 500
    assert len(sizes) == 1 and len(sizes[0]) == tephra2.SIZES


@built
def test_a_run_puts_the_ash_on_the_right_side_and_repeats_exactly() -> None:
    i = run_inputs(from_deg=90)
    a, b = (compute(program(), i, 2, lambda: None) for _ in range(2))
    assert (a.result, a.places) == (b.result, b.places)
    west, east = a.places
    assert west["direction_deg"] == 270 and west["chance"][0] > 90 > 10 > east["chance"][0]
    assert west["chance"] == sorted(west["chance"], reverse=True)
    assert west["load_p10"] <= west["load_p50"] <= west["load_p90"] and 5 < west["arrival_min"] < 120
    assert len(a.result["chance"]) == 3 and len(a.result["chance"][0]) == 65 * 65
    other = compute(program(), {**run_inputs(from_deg=270)}, 2, lambda: None).places
    assert other[1]["chance"][0] > other[0]["chance"][0]


@built
def test_a_missing_hour_or_a_broken_program_fails_the_run(tmp_path: Path) -> None:
    i = run_inputs()
    with pytest.raises(RunError, match="no wind"):
        compute(program(), {**i, "wind": {"hours": {}}}, 1, lambda: None)
    bad = tmp_path / "tephra2"
    bad.write_text("#!/bin/sh\necho broken >&2\nexit 3\n")
    bad.chmod(0o755)
    with pytest.raises(RunError, match="stopped with 3"):
        compute(tephra2.Program(bad, "x"), i, 1, lambda: None)


def test_wind_must_cover_the_whole_eruption() -> None:
    src = FakePlatform()
    src.covers = (T0 - timedelta(hours=1), T0 + timedelta(hours=1))
    e = settings.eruption({**ERUPTION, "duration_h": [1, 6]}, 2900)
    with pytest.raises(prepare.NoWind):
        prepare.inputs(
            src, src.volcanoes()["v1"], Settings("v1"), e, T0, 0, src.wind("v1", T0, T0 + timedelta(hours=9))
        )
