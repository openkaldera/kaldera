"""How much a dome grew between two elevation surveys, and how sure that is.

The ground around the dome has not moved, so the later survey is first shifted until both agree there (after Nuth and
Kääb 2011). What still differs on that ground measures the surveys' error, which the volume carries on (Rolstad et al.
2009)."""

from __future__ import annotations

import math
from typing import Any

import numpy as np

from .geo import Array, Grid, Mask, inside

NODES = 900  # along the longer side of a comparison
LEAST_STABLE = 200  # nodes of unmoved ground needed to align two surveys
SURE = 1.96  # standard deviations in the ± given to people


def _nmad(v: Array) -> float:
    return 1.4826 * float(np.median(np.abs(v - np.median(v))))


def _common(a: Grid, b: Grid, ring: list[tuple[float, float]], margin: float) -> tuple[Grid, Grid]:
    """Both surveys on the same nodes, over the dome and the ground around it that both cover."""
    xs, ys = [p[0] for p in ring], [p[1] for p in ring]
    around = max(margin * 2, max(max(xs) - min(xs), max(ys) - min(ys)) * 0.75)
    (aw, as_, ae, an), (bw, bs, be, bn) = a.extent, b.extent
    west, east = max(aw, bw, min(xs) - around), min(ae, be, max(xs) + around)
    south, north = max(as_, bs, min(ys) - around), min(an, bn, max(ys) + around)
    west, east = min(west, min(xs)), max(east, max(xs))
    south, north = min(south, min(ys)), max(north, max(ys))
    step = max(a.step, b.step, (east - west) / NODES, (north - south) / NODES)
    cols, rows = int((east - west) / step) + 1, int((north - south) / step) + 1
    return a.resampled(west, south, step, cols, rows), b.resampled(west, south, step, cols, rows)


def _align(a: Grid, b: Grid, stable: Mask) -> tuple[Grid, dict[str, float] | None]:
    """The later survey moved onto the earlier one, and how far off it lay; None when too little ground is left to
    compare."""
    shift = np.zeros(3)
    moved = b
    e, n = a.nodes()
    gn: Array = np.gradient(a.z, a.step, axis=0)
    ge: Array = np.gradient(a.z, a.step, axis=1)
    for _ in range(4):
        d = moved.z - a.z
        ok = stable & np.isfinite(d) & np.isfinite(ge) & np.isfinite(gn)
        if ok.sum() < LEAST_STABLE:
            return b, None
        v = d[ok]
        fine = np.abs(v - np.median(v)) <= 3 * max(_nmad(v), 0.01)
        m = np.column_stack([ge[ok][fine], gn[ok][fine], np.ones(int(fine.sum()))])
        flat = np.ptp(m[:, 0]) < 0.05 and np.ptp(m[:, 1]) < 0.05
        step = np.array([0, 0, np.median(v)]) if flat else np.linalg.lstsq(m, v[fine], rcond=None)[0]
        shift += step
        moved = Grid(a.e0, a.n0, a.step, b.at(e - shift[0], n - shift[1]) - shift[2])
        if np.abs(step[:2]).max() < a.step / 50 and abs(step[2]) < 0.005:
            break
    east, north, up = (float(x) for x in shift)
    return moved, {"east_m": round(-east, 2), "north_m": round(-north, 2), "up_m": round(up, 2)}


def compare(
    a: Grid, b: Grid, ring: list[tuple[float, float]], margin: float, alike_m: float, stated_m: float
) -> dict[str, Any]:
    """The change from survey a to survey b inside the ring. alike_m is how far apart two errors still resemble each
    other; stated_m the surveys' own accuracy, used when no unmoved ground was covered."""
    ga, gb = _common(a, b, ring, margin)
    e, n = ga.nodes()
    dome = inside(ring, e, n)
    wide = _grown(dome, margin / ga.step)
    gb, shift = _align(ga, gb, ~wide)
    d = gb.z - ga.z
    known = dome & np.isfinite(d)
    cell = ga.step**2
    covered = float(known.sum()) / max(1, int(dome.sum()))
    out: dict[str, Any] = {
        "covered": round(covered, 4),
        "shift": shift,
        "step_m": round(ga.step, 3),
        "volume_m3": None,
        "plus_minus_m3": None,
    }
    if not known.any():
        return {**out, "added_m3": None, "removed_m3": None, "error_m": None, "highest_rise_m": None}
    v = d[known]
    area, patch = float(known.sum()) * cell, math.pi * alike_m**2
    if shift is None:
        error = stated_m
        sigma = area * error
    else:
        rest = d[~wide & np.isfinite(d)]
        error = _nmad(rest)
        sigma = area * error * math.sqrt(min(1, patch / (5 * area)) + min(1, patch / (5 * rest.size * cell)))
    return {
        **out,
        "volume_m3": round(float(v.sum()) * cell),
        "plus_minus_m3": round(SURE * sigma),
        "added_m3": round(float(v[v > 0].sum()) * cell),
        "removed_m3": round(-float(v[v < 0].sum()) * cell),
        "error_m": round(error, 3),
        "highest_rise_m": round(float(np.percentile(v, 99.5)), 1),
    }


def difference(
    a: Grid, b: Grid, ring: list[tuple[float, float]], margin: float, shift: dict[str, float] | None
) -> Grid:
    """The height change at every node, with the shift compare found."""
    ga, gb = _common(a, b, ring, margin)
    s = shift or {"east_m": 0.0, "north_m": 0.0, "up_m": 0.0}
    e, n = ga.nodes()
    return Grid(ga.e0, ga.n0, ga.step, gb.at(e + s["east_m"], n + s["north_m"]) - s["up_m"] - ga.z)


def _grown(m: Mask, by: float) -> Mask:
    """The area widened by about that many nodes."""
    k = max(1, math.ceil(by))
    for axis in (0, 1):
        pad = [(k, k) if i == axis else (0, 0) for i in range(2)]
        total = np.cumsum(np.pad(m.astype(np.int64), pad), axis=axis)
        size = m.shape[axis]
        upper = np.take(total, np.arange(size) + 2 * k, axis=axis)
        lower = np.take(np.pad(total, [(1, 0) if i == axis else (0, 0) for i in range(2)]), np.arange(size), axis=axis)
        m = (upper - lower) > 0
    return m


def top(g: Grid, ring: list[tuple[float, float]]) -> float | None:
    """The height of the dome's highest part, a few stray nodes left out."""
    e, n = g.nodes()
    v = g.z[inside(ring, e, n) & np.isfinite(g.z)]
    return round(float(np.percentile(v, 99.9)), 1) if v.size else None
