"""The wind over the volcano as Tephra2 reads it.

Weather data says where the wind comes FROM; Tephra2 wants where it blows TO. Tephra2 also interpolates direction as a
plain number, so 350 to 10 degrees would swing through south, and blends from zero below its first height. The profile
written here is therefore interpolated as a vector on close heights from the ground up, with directions that never jump
by more than half a turn."""

from __future__ import annotations

import itertools
import math
from collections.abc import Sequence
from datetime import datetime, timedelta, timezone

STEP_M = 250.0
Level = Sequence[float]  # height above sea level (m), speed (m/s), direction the wind comes from (degrees)


def at_height(levels: Sequence[Level], height_m: float) -> tuple[float, float]:
    """East and north components of where the wind goes, m/s; the lowest or highest level's beyond them."""

    def vector(lv: Level) -> tuple[float, float]:
        a = math.radians(lv[2])
        return -lv[1] * math.sin(a), -lv[1] * math.cos(a)

    if height_m <= levels[0][0]:
        return vector(levels[0])
    for lo, hi in itertools.pairwise(levels):
        if height_m <= hi[0]:
            f = (height_m - lo[0]) / (hi[0] - lo[0])
            (u0, v0), (u1, v1) = vector(lo), vector(hi)
            return u0 + (u1 - u0) * f, v0 + (v1 - v0) * f
    return vector(levels[-1])


def profile(levels: Sequence[Level], top_m: float) -> list[tuple[float, float, float]]:
    """(height, speed, direction it blows to) from 1 m up to past top_m, as Tephra2 reads it."""
    out: list[tuple[float, float, float]] = []
    last = 0.0
    for i in range(math.ceil(top_m / STEP_M) + 2):
        z = max(1.0, i * STEP_M)
        u, v = at_height(levels, z)
        toward = math.degrees(math.atan2(u, v)) if u or v else last
        if out:
            toward = last + (toward - last + 180) % 360 - 180
        out.append((z, math.hypot(u, v), toward))
        last = toward
    return out


def text(rows: Sequence[tuple[float, float, float]]) -> str:
    """The wind file."""
    return "".join(f"{z:.0f} {s:.3f} {d:.2f}\n" for z, s, d in rows)


def usable(levels: Sequence[Level]) -> list[list[float]]:
    """The levels above sea level in rising order."""
    out: list[list[float]] = []
    for lv in sorted(levels, key=lambda x: x[0]):
        if lv[0] > 0 and (not out or lv[0] > out[-1][0]):
            out.append([round(float(lv[0]), 1), round(float(lv[1]), 2), round(float(lv[2]), 1)])
    return out


def hour_key(t: datetime) -> str:
    """The forecast hour nearest a time."""
    t = (t.astimezone(timezone.utc) + timedelta(minutes=30)).replace(minute=0, second=0, microsecond=0)
    return t.strftime("%Y-%m-%dT%H:%M:%SZ")
