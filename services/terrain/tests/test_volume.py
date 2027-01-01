"""Dome volumes: a known dome is measured, a survey laid wrong is moved back, and the ± holds the truth."""

from __future__ import annotations

import math

import numpy as np
from synth import RING, V, dome

from terrain import tiff, volume
from terrain.geo import Grid

TRUE = math.pi * 80**2 * 20 / 2  # a paraboloid 20 m high and 80 m in radius


def grid(height: float, seed: int) -> Grid:
    return tiff.to_grid(tiff.read(dome(height, seed)), V.lat, V.lon)


def test_growth_is_measured_within_its_error() -> None:
    a, b = grid(10, 1), grid(30, 2)
    r = volume.compare(a, b, RING, 20, 5, 0.2)
    assert abs(r["volume_m3"] - TRUE) < max(r["plus_minus_m3"], 0.005 * TRUE)
    assert r["covered"] == 1
    assert 18 < r["highest_rise_m"] < 21
    back = volume.compare(b, a, RING, 20, 5, 0.2)
    assert abs(back["volume_m3"] + r["volume_m3"]) < 2 * r["plus_minus_m3"]


def test_a_survey_laid_wrong_is_moved_back() -> None:
    a, b = grid(10, 1), grid(30, 2)
    off = Grid(b.e0 + 2, b.n0 - 1, b.step, b.z + 0.7)
    r = volume.compare(a, off, RING, 20, 5, 0.2)
    assert abs(r["volume_m3"] - TRUE) < 0.01 * TRUE
    s = r["shift"]
    assert (round(s["east_m"]), round(s["north_m"]), round(s["up_m"], 1)) == (2, -1, 0.7)
    left = volume.difference(a, off, RING, 20, s)
    edge = left.z[np.isfinite(left.z)][:200]
    assert abs(float(np.median(edge))) < 0.1


def test_without_ground_around_it_the_stated_accuracy_counts() -> None:
    def cut(g: Grid) -> Grid:
        e, n = g.nodes()
        return Grid(g.e0, g.n0, g.step, np.where((np.abs(e) < 90) & (np.abs(n) < 90), g.z, np.nan))

    r = volume.compare(cut(grid(10, 1)), cut(grid(30, 2)), RING, 20, 5, 0.5)
    assert r["shift"] is None
    assert r["error_m"] == 0.5
    assert 0.7 < r["covered"] < 0.9
    assert r["plus_minus_m3"] > 30_000


def test_surveys_apart_have_no_volume() -> None:
    a = grid(10, 1)
    r = volume.compare(a, Grid(a.e0 + 5000, a.n0, a.step, a.z), RING, 20, 5, 0.5)
    assert r["volume_m3"] is None
    assert r["covered"] == 0
