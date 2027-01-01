"""Reading and keeping everything a run depends on, so it can be repeated from its inputs alone."""

from __future__ import annotations

import hashlib
import itertools
import math
import secrets
from typing import Any

import numpy as np

from .flow import RunError
from .geo import Grid, to_geo, to_local
from .objstore import Objects
from .settings import flow_settings
from .sources import Rivers, Source, Volcano
from .store import Run, Settings, Store, Survey

NODES = 900  # along a side of the ground a flow runs over
SUMMIT_M = 500.0  # around the summit's position, where the top is looked for


def ground_map(surveys: list[Survey]) -> Survey | None:
    """The uploaded map in use: the newest that nobody took out."""
    return max((s for s in surveys if s.kind == "ground" and not s.excluded), key=lambda s: s.surveyed_at, default=None)


def _ground(store: Store, objects: Objects, source: Source, v: Volcano, half_km: float) -> tuple[Grid, dict[str, Any]]:
    own = ground_map(store.surveys(v.id))
    if own is not None:
        g = Grid.load(objects.get(own.grid_key))
        half = half_km * 1000
        step = max(g.step, 2 * half / NODES)
        side = int(2 * half / step) + 1
        return g.resampled(-half, -half, step, side, side), {"source": "map", "id": own.id, "title": own.title}
    got = source.ground(v.id, half_km)
    if got is None:
        raise RunError("there is no elevation map for this volcano: upload one under Elevation maps")
    return got[0], {"source": "tiles", "id": "", "title": got[1]}


def _along(channel: list[list[float]], km: float, v: Volcano) -> tuple[float, float]:
    """The place on a channel at a distance from its upper end, in the local frame."""
    line = [to_local(lat, lon, v.lat, v.lon) for lon, lat in channel]
    left = km * 1000
    for (x1, y1), (x2, y2) in itertools.pairwise(line):
        d = math.hypot(x2 - x1, y2 - y1)
        if left <= d and d > 0:
            return x1 + (x2 - x1) * left / d, y1 + (y2 - y1) * left / d
        left -= d
    raise RunError("the river's channel is shorter than the start's distance")


def _flow(r: Run, rivers: Rivers, v: Volcano, g: Grid) -> dict[str, Any]:
    start = dict(r.flow["start"])
    if start["type"] == "river":
        river = next((x for x in rivers.rivers if x["id"] == start["river"]), None)
        if river is None:
            raise RunError("the river this flow starts in is no longer in Lahar & rain")
        e, n = _along(river["channel"], start["distance_km"], v)
        ge, gn = g.nodes()
        here = np.where((np.hypot(ge - e, gn - n) <= max(150, 1.5 * g.step)) & np.isfinite(g.z), g.z, np.inf)
        k = int(np.argmin(here))
        if not np.isfinite(here.ravel()[k]):
            raise RunError("the flow starts outside the elevation map")
        start["at"] = [float(ge.ravel()[k]), float(gn.ravel()[k])]
        start["name"] = river["name"]
    return {**r.flow, "start": start}


def prepare(store: Store, objects: Objects, source: Source, r: Run) -> tuple[dict[str, Any], Grid]:
    """A run's inputs, and the ground they name."""
    v = source.volcanoes().get(r.volcano)
    if v is None:
        raise RunError("the volcano is no longer in the registry, or has no position there")
    s: Settings = store.settings(v.id)
    f = s.doc["flow"]
    g, about = _ground(store, objects, source, v, f["half_km"])
    rivers = source.rivers(v.id)
    near_top = np.hypot(*g.nodes()) <= max(SUMMIT_M, g.step)
    top = g.z[near_top & np.isfinite(g.z)]
    if not top.size:
        raise RunError("the elevation map does not cover the summit")
    data = g.dump()
    key = f"ground/{hashlib.sha256(g.z.tobytes()).hexdigest()[:24]}.npz"
    objects.put(key, data)
    places = [{**p, "kind": "place", "river": "", "distance_km": None} for p in s.doc["places"]] + rivers.places
    return {
        "summit": {"lat": v.lat, "lon": v.lon},
        "top_m": float(np.max(top)),
        "flow": _flow(r, rivers, v, g),
        "seed": secrets.randbelow(2**31),
        "members": f["members"],
        "model": {**f[r.flow["kind"]], "spread": f["spread"], "terrain_error_m": f["terrain_error_m"]},
        "flow_settings": flow_settings(s.doc),
        "ground": {**about, "key": key, "step_m": round(g.step, 2), "half_km": f["half_km"]},
        "places": [dict(zip(("e", "n"), to_local(p["lat"], p["lon"], v.lat, v.lon), strict=True), **p) for p in places],
        "rivers": [
            {"id": x["id"], "name": x["name"], "line": [to_local(lat, lon, v.lat, v.lon) for lon, lat in x["channel"]]}
            for x in rivers.rivers
        ],
    }, g


def ring_of(outline: list[list[float]], v: Volcano) -> list[tuple[float, float]]:
    """The dome's outline in the local frame."""
    return [to_local(lat, lon, v.lat, v.lon) for lon, lat in outline]


def corners(g: Grid, v: Volcano) -> dict[str, float]:
    """The area a grid covers, in degrees."""
    w, s, e, n = g.extent
    (south, west), (north, east) = to_geo(w, s, v.lat, v.lon), to_geo(e, n, v.lat, v.lon)
    return {k: round(float(x), 7) for k, x in (("west", west), ("south", south), ("east", east), ("north", north))}
