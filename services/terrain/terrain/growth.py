"""A dome's growth: which surveys are compared, and the rates between them."""

from __future__ import annotations

import itertools
import logging
import math
from typing import Any

from . import volume
from .geo import Grid
from .objstore import Objects
from .prepare import ring_of
from .settings import digest
from .sources import Volcano
from .store import Comparison, Settings, Store, Survey

LOG = logging.getLogger("terrain.growth")
ENOUGH = 0.8  # share of the dome both surveys must cover for a rate
VERSION = 1


def signature(s: Settings, v: Volcano) -> str:
    """What a comparison depends on besides its two surveys."""
    d = s.doc["dome"]
    return digest(VERSION, d["outline"], d["margin_m"], d["alike_m"], v.lat, v.lon)


def used(surveys: list[Survey]) -> list[Survey]:
    """The dome's surveys in use, oldest first."""
    return [s for s in surveys if s.kind == "dome" and not s.excluded]


def reference(s: Settings, dome: list[Survey]) -> Survey | None:
    """The survey every volume is counted from: the one chosen, else the oldest."""
    chosen = s.doc["dome"]["reference"]
    return next((x for x in dome if x.id == chosen), dome[0] if dome else None)


def wanted(s: Settings, surveys: list[Survey]) -> list[tuple[Survey, Survey]]:
    """The pairs to compare: each survey with the reference and with the one before it."""
    dome = used(surveys)
    ref = reference(s, dome)
    if ref is None or not s.doc["dome"]["outline"]:
        return []
    pairs = [(ref, x) for x in dome if x.id != ref.id] + list(itertools.pairwise(dome))
    return list({(a.id, b.id): (a, b) for a, b in pairs}.values())


def refresh(store: Store, objects: Objects, v: Volcano) -> int:
    """Compute the comparisons that are missing or were made with other settings; how many."""
    s, surveys = store.settings(v.id), store.surveys(v.id)
    pairs = wanted(s, surveys)
    if not pairs:
        return 0
    mark = signature(s, v)
    kept = {(c.earlier, c.later): c for c in store.comparisons(v.id)}
    grids: dict[str, Grid] = {}

    def grid(x: Survey) -> Grid:
        if x.id not in grids:
            if len(grids) > 2:
                grids.pop(next(iter(grids)))
            grids[x.id] = Grid.load(objects.get(x.grid_key))
        return grids[x.id]

    ring, d, n = ring_of(s.doc["dome"]["outline"], v), s.doc["dome"], 0
    for a, b in pairs:
        stated = math.hypot(a.accuracy_m, b.accuracy_m)
        sign = digest(mark, stated)
        old = kept.get((a.id, b.id))
        if old and old.signature == sign:
            continue
        r = volume.compare(grid(a), grid(b), ring, d["margin_m"], d["alike_m"], stated)
        r["top_m"] = [volume.top(grid(a), ring), volume.top(grid(b), ring)]
        store.put_comparison(Comparison(a.id, b.id, sign, r))
        n += 1
    return n


def series(s: Settings, surveys: list[Survey], kept: list[Comparison], v: Volcano) -> dict[str, Any]:
    """The dome's volume at every survey, and its growth since the one before."""
    dome = used(surveys)
    ref = reference(s, dome)
    mark = signature(s, v)
    by = {(c.earlier, c.later): c for c in kept}

    def of(a: Survey, b: Survey) -> dict[str, Any] | None:
        c = by.get((a.id, b.id))
        return c.result if c and c.signature == digest(mark, math.hypot(a.accuracy_m, b.accuracy_m)) else None

    points = []
    missing = 0
    for i, x in enumerate(dome):
        since = of(ref, x) if ref and ref.id != x.id else None
        before = dome[i - 1] if i else None
        step = of(before, x) if before else None
        missing += (ref is not None and ref.id != x.id and since is None) or (before is not None and step is None)
        points.append(
            {
                "survey": x.id,
                "at": x.surveyed_at,
                "since_reference": since,
                "before": before.id if before else None,
                "since_before": step,
                "rate": _rate(step, before, x),
            }
        )
    outline = bool(s.doc["dome"]["outline"])
    return {
        "outline": outline,
        "reference": ref.id if ref else None,
        "pending": missing if outline else 0,
        "surveys": points,
    }


def _rate(step: dict[str, Any] | None, a: Survey | None, b: Survey) -> dict[str, float] | None:
    """Cubic metres a day between two surveys at least an hour apart that cover enough of the dome."""
    if step is None or a is None or step["volume_m3"] is None or step["covered"] < ENOUGH:
        return None
    days = (b.surveyed_at - a.surveyed_at).total_seconds() / 86400
    if days < 1 / 24:
        return None
    return {
        "days": round(days, 2),
        "m3_per_day": round(step["volume_m3"] / days, 1),
        "plus_minus": round(step["plus_minus_m3"] / days, 1),
    }
