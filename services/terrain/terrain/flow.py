"""Where a flow of a given volume goes, tried many times with its uncertain values changed.

Each variation follows the steepest way down from its start, fills cross-sections of the valley up to the area
A = a·V^(2/3) and stops when the ground it covers reaches B = b·V^(2/3) (Iverson et al. 1998 for lahars, Widiwijayanti
et al. 2009 for block-and-ash flows). The ash cloud above a pyroclastic flow is an energy line from the summit: it
reaches ground that the line, falling H over every L, still passes above (Malin and Sheridan 1982)."""

from __future__ import annotations

import base64
import heapq
import math
import time
from collections.abc import Callable
from dataclasses import dataclass
from typing import Any

import numpy as np
import numpy.typing as npt

from .geo import Array, Grid, Mask, near

VERSION = "flow-1"
IntArray = npt.NDArray[np.int64]
WIDEST = 60  # nodes a cross-section reaches to each side
THINNEST_M = 1.0  # mean depth under which a flow on level ground spreads no further
NEAR_M = 150.0  # a flow this close has reached a place, or runs in a river's channel
IN_CHANNEL_M = 500.0  # length in a channel that counts as having entered the valley
_AROUND = [(-1, -1), (-1, 0), (-1, 1), (0, -1), (0, 1), (1, -1), (1, 0), (1, 1)]


class RunError(Exception):
    """A run that cannot give an answer; the message is for people."""


@dataclass(frozen=True)
class Footprint:
    """What one variation covered: nodes, and how far along the path the flow was when it got there."""

    nodes: IntArray
    along: Array
    runout: float
    left: bool


def descend(z: Array, row: int, col: int, step: float, longest: float) -> tuple[list[tuple[int, int]], bool]:
    """Nodes of the steepest way down, out of every hollow over its lowest edge; whether it ran off the map."""
    h: list[list[float]] = z.tolist()
    rows, cols = z.shape
    path, seen, walked = [(row, col)], {(row, col)}, 0.0
    while walked < longest:
        r, c = path[-1]
        here, best, to = h[r][c], 0.0, None
        for dr, dc in _AROUND:
            y, x = r + dr, c + dc
            if not (0 <= y < rows and 0 <= x < cols) or h[y][x] != h[y][x]:
                return path, True
            fall = (here - h[y][x]) / (1.4142135623730951 if dr and dc else 1.0)
            if fall > best and (y, x) not in seen:
                best, to = fall, (y, x)
        way = [to] if to else _out_of_hollow(h, r, c, seen)
        if not way:
            return path, True
        for node in way:
            walked += step * math.hypot(node[0] - path[-1][0], node[1] - path[-1][1])
            path.append(node)
            seen.add(node)
    return path, False


def _out_of_hollow(h: list[list[float]], r: int, c: int, seen: set[tuple[int, int]]) -> list[tuple[int, int]]:
    """The way over the lowest edge to ground below the hollow's floor; empty when the map ends first."""
    rows, cols = len(h), len(h[0])
    floor = h[r][c]
    came: dict[tuple[int, int], tuple[int, int] | None] = {(r, c): None}
    queue = [(floor, 0, r, c)]
    n = 0
    while queue:
        level, _, y, x = heapq.heappop(queue)
        if h[y][x] < floor and (y, x) not in seen:
            way = [(y, x)]
            while (prev := came[way[-1]]) is not None and prev != (r, c):
                way.append(prev)
            return way[::-1]
        for dr, dc in _AROUND:
            v, w = y + dr, x + dc
            if (v, w) in came:
                continue
            if not (0 <= v < rows and 0 <= w < cols) or h[v][w] != h[v][w]:
                return []
            came[(v, w)] = (y, x)
            n += 1
            heapq.heappush(queue, (max(level, h[v][w]), n, v, w))
    return []


def fill(z: Array, step: float, path: list[tuple[int, int]], section: float, plan: float) -> tuple[IntArray, IntArray]:
    """Nodes under the flow and the path's node each was first reached from, until they cover plan square metres."""
    p = np.array(path, dtype=np.float64)
    k = 3
    ahead = p[np.minimum(np.arange(len(p)) + k, len(p) - 1)] - p[np.maximum(np.arange(len(p)) - k, 0)]
    heading = np.arctan2(ahead[:, 0], ahead[:, 1])
    reach = int(min(WIDEST, max(1, math.ceil(section / THINNEST_M / step / 2))))
    offs = np.concatenate([np.arange(0, reach + 1), -np.arange(1, reach + 1)])
    nodes, source = [], []
    for turn in (math.pi / 2, math.pi / 4, 3 * math.pi / 4):
        dr, dc = np.sin(heading + turn), np.cos(heading + turn)
        r = np.rint(p[:, :1] + np.outer(dr, offs)).astype(np.int64)
        c = np.rint(p[:, 1:] + np.outer(dc, offs)).astype(np.int64)
        ok = (r >= 0) & (c >= 0) & (r < z.shape[0]) & (c < z.shape[1])
        h = np.where(ok, z[np.clip(r, 0, z.shape[0] - 1), np.clip(c, 0, z.shape[1] - 1)], np.inf)
        h = np.where(np.isfinite(h), h, np.inf)
        barrier = np.concatenate(
            [
                np.maximum.accumulate(h[:, : reach + 1], axis=1),
                np.maximum.accumulate(np.concatenate([h[:, :1], h[:, reach + 1 :]], axis=1), axis=1)[:, 1:],
            ],
            axis=1,
        )
        level = _level(h, barrier, section / step)
        wet = barrier < level[:, None]
        wet[:, 0] = True
        i, j = np.nonzero(wet & ok)
        nodes.append(r[i, j] * z.shape[1] + c[i, j])
        source.append(i)
    node, src = np.concatenate(nodes), np.concatenate(source)
    order = np.argsort(src, kind="stable")
    node, src = node[order], src[order]
    unique, first = np.unique(node, return_index=True)
    at = src[first]
    order = np.argsort(at, kind="stable")
    keep = order[: max(1, math.ceil(plan / step**2))]
    last = at[keep[-1]]
    keep = order[at[order] <= last] if len(keep) < len(order) else order
    return unique[keep], at[keep]


def _level(h: Array, barrier: Array, area: float) -> Array:
    """The height of the flow's surface in every section, so that area (in metres times nodes) lies under it."""
    order = np.argsort(barrier, axis=1, kind="stable")
    b = np.take_along_axis(barrier, order, axis=1)
    ground = np.take_along_axis(np.where(np.isfinite(h), h, 0.0), order, axis=1)
    n = np.arange(1, h.shape[1] + 1)
    surface = (area + np.cumsum(ground, axis=1)) / n
    after = np.concatenate([b[:, 1:], np.full((len(b), 1), np.inf)], axis=1)
    holds = surface <= after
    return np.asarray(surface[np.arange(len(b)), np.argmax(holds, axis=1)], dtype=np.float64)


def one(g: Grid, z: Array, e: float, n: float, section: float, plan: float) -> Footprint:
    """One variation from a place in the local frame."""
    row, col = round((n - g.n0) / g.step), round((e - g.e0) / g.step)
    if not (0 <= row < g.rows and 0 <= col < g.cols) or not math.isfinite(z[row, col]):
        raise RunError("the flow starts outside the elevation map")
    longest = max(20 * g.step, plan / g.step)
    path, off = descend(z, row, col, g.step, longest)
    nodes, at = fill(z, g.step, path, section, plan)
    p = np.array(path, dtype=np.float64)
    walked = np.concatenate([[0.0], np.cumsum(np.hypot(*np.diff(p, axis=0).T))]) * g.step
    last = int(np.max(at))
    return Footprint(nodes, walked[at], float(walked[last]), off and last >= len(path) - 2)


def energy_line(g: Grid, top: float) -> Array:
    """The steepest H/L with which a cloud from the summit still reaches each node, over everything on the way."""
    far = math.hypot(max(abs(g.extent[0]), abs(g.extent[2])), max(abs(g.extent[1]), abs(g.extent[3])))
    r = np.arange(1, int(far / g.step) + 1) * g.step
    turns = 720
    angle = np.arange(turns + 1) * 2 * math.pi / turns
    h = g.at(np.outer(np.sin(angle), r), np.outer(np.cos(angle), r))
    ratio = np.where(np.isfinite(h), (top - h) / r, -np.inf)
    reach = np.minimum.accumulate(ratio, axis=1)
    reach = np.where(np.isfinite(reach), reach, -1.0)
    polar = Grid(0.0, 1.0, 1.0, reach.T)
    e, n = g.nodes()
    d = np.hypot(e, n) / g.step
    out = polar.at((np.degrees(np.arctan2(e, n)) % 360) * turns / 360, np.clip(d, 1, len(r)))
    return np.where(np.isfinite(g.z), out, -1.0)


def _noise(rng: np.random.Generator, g: Grid, size: float) -> Array:
    """Errors of an elevation map: neighbours are wrong together."""
    if size <= 0:
        return np.zeros(g.z.shape)
    rows, cols = g.rows // 4 + 3, g.cols // 4 + 3
    coarse = Grid(0.0, 0.0, 4.0, rng.normal(0.0, size, (rows, cols)))
    c, r = np.meshgrid(np.arange(g.cols, dtype=np.float64), np.arange(g.rows, dtype=np.float64))
    return coarse.at(c, r)


def _start(rng: np.random.Generator, doc: dict[str, Any]) -> tuple[float, float]:
    s = doc["flow"]["start"]
    if s["type"] == "river":
        e, n = s["at"]
        return e + rng.normal(0, 30), n + rng.normal(0, 30)
    a = math.radians(s["azimuth_deg"] + rng.uniform(-s["spread_deg"], s["spread_deg"]))
    return s["distance_m"] * math.sin(a), s["distance_m"] * math.cos(a)


def _bytes(percent: Array) -> str:
    return base64.b64encode(np.rint(percent).astype(np.uint8).tobytes()).decode()


def compute(doc: dict[str, Any], g: Grid, alive: Callable[[], None] = lambda: None) -> dict[str, Any]:
    """Every variation of a run, from its stored inputs alone: how many of a hundred reach each node, place and
    river."""
    began = time.monotonic()
    rng = np.random.default_rng(doc["seed"])
    flow, model, members = doc["flow"], doc["model"], doc["members"]
    e, n = g.nodes()
    near_m = max(NEAR_M, 1.5 * g.step)
    places = [np.flatnonzero(np.hypot(e - p["e"], n - p["n"]) <= near_m) for p in doc["places"]]
    channels = []
    for river in doc["rivers"]:
        d, along = near([(x[0], x[1]) for x in river["line"]], e, n)
        channels.append((d.ravel() <= near_m, along.ravel()))
    hits = np.zeros(g.z.size)
    reached: list[list[float]] = [[] for _ in places]
    entered: list[list[float]] = [[] for _ in channels]
    runouts, left = [], 0
    low, high = (math.log(v) for v in flow["volume_m3"])
    for i in range(members):
        if i % 5 == 0:
            alive()
        volume = math.exp(rng.uniform(low, high))
        a, b = (model[k] * math.exp(rng.normal(0, model["spread"])) for k in ("section", "planimetric"))
        z = g.z + _noise(rng, g, model["terrain_error_m"])
        f = one(g, z, *_start(rng, doc), a * volume ** (2 / 3), b * volume ** (2 / 3))
        hits[f.nodes] += 1
        runouts.append(f.runout)
        left += f.left
        arrival = np.full(g.z.size, np.inf)
        arrival[f.nodes] = f.along
        for j, where in enumerate(places):
            if where.size and np.isfinite(first := np.min(arrival[where])):
                reached[j].append(float(first))
        for j, (inside, along) in enumerate(channels):
            on = along[f.nodes][inside[f.nodes]]
            if on.size and np.ptp(on) >= IN_CHANNEL_M:
                entered[j].append(float(np.max(on)))
    chance = 100 * hits.reshape(g.z.shape) / members
    surge = np.zeros(g.z.shape)
    if flow["surge"]:
        lo, hi = flow["surge"]
        limit = energy_line(g, doc["top_m"])
        surge = 100 * np.clip((limit - lo) / (hi - lo) if hi > lo else (limit >= lo).astype(float), 0, 1)
    return {
        "result": {
            **_crop(g, chance, surge),
            "runout_m": _spread(runouts),
            "left_percent": round(100 * left / members),
        },
        "places": [
            {
                **{k: p[k] for k in ("id", "name", "lat", "lon", "kind", "population", "river", "distance_km")},
                "chance": round(100 * len(r) / members),
                "surge": (round(float(np.max(surge.ravel()[w]))) if w.size else 0) if flow["surge"] else None,
                "covered": bool(w.size),
                "arrival_min": _arrival(r, model["speed_ms"]),
            }
            for p, w, r in zip(doc["places"], places, reached, strict=True)
        ],
        "rivers": [
            {
                "id": r["id"],
                "name": r["name"],
                "chance": round(100 * len(far) / members),
                "furthest_km": [round(float(v) / 1000, 1) for v in np.percentile(far, [50, 90])] if far else None,
            }
            for r, far in zip(doc["rivers"], entered, strict=True)
        ],
        "seconds": round(time.monotonic() - began, 1),
    }


def _spread(v: list[float]) -> list[int]:
    return [round(float(x)) for x in np.percentile(v, [10, 50, 90])]


def _arrival(along: list[float], speed: list[float]) -> list[float] | None:
    """Minutes at the fastest and the slowest speed, over the middle way the variations took."""
    if not along:
        return None
    way = float(np.median(along))
    return [round(way / speed[1] / 60, 1), round(way / speed[0] / 60, 1)]


def _crop(g: Grid, chance: Array, surge: Array) -> dict[str, Any]:
    used: Mask = (chance > 0) | (surge > 0)
    r, c = np.nonzero(used)
    r0, r1, c0, c1 = int(np.min(r)), int(np.max(r)) + 1, int(np.min(c)), int(np.max(c)) + 1
    cut = np.s_[r0:r1, c0:c1]
    return {
        "e0_m": g.e0 + c0 * g.step,
        "n0_m": g.n0 + r0 * g.step,
        "step_m": g.step,
        "cols": c1 - c0,
        "rows": r1 - r0,
        "flow": _bytes(chance[cut]),
        "surge": _bytes(surge[cut]) if surge.any() else None,
    }
