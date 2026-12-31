"""The local frame (metres east and north of the summit, the twin's equirectangular frame) and ground heights."""

from __future__ import annotations

import math
from dataclasses import dataclass
from typing import Any

import numpy as np
import numpy.typing as npt

Array = npt.NDArray[np.float64]
M_PER_DEG_LAT, M_PER_DEG_LON_EQ = 110574.0, 111320.0


def to_local(lat: float, lon: float, lat0: float, lon0: float) -> tuple[float, float]:
    """Metres east and north of the summit."""
    dlon = (lon - lon0 + 180) % 360 - 180
    return dlon * M_PER_DEG_LON_EQ * math.cos(math.radians(lat0)), (lat - lat0) * M_PER_DEG_LAT


def bearing(e: float, n: float) -> float:
    """Degrees clockwise from north."""
    return math.degrees(math.atan2(e, n)) % 360


@dataclass(frozen=True)
class Terrain:
    """Heights on a square grid, row by row from the south-west corner; NaN where unknown."""

    e0: float
    n0: float
    step: float
    cols: int
    rows: int
    height: Array

    @staticmethod
    def of(t: dict[str, Any] | None) -> Terrain | None:
        """The twin's Terrain, or None without heights."""
        if not t or not t.get("cols"):
            return None
        cols, rows = int(t["cols"]), int(t.get("rows") or t["cols"])
        h = np.array([np.nan if v is None else float(v) for v in t.get("elevation_m") or []], dtype=np.float64)
        if cols < 2 or rows < 2 or h.size != cols * rows or not np.isfinite(h).any():
            return None
        return Terrain(float(t["e0_m"]), float(t["n0_m"]), float(t["step_m"]), cols, rows, h.reshape(rows, cols))

    def at(self, e: Array, n: Array) -> Array:
        """Bilinear heights; NaN outside or where a corner that counts is unknown."""
        x, y = (e - self.e0) / self.step, (n - self.n0) / self.step
        inside = (x >= 0) & (y >= 0) & (x <= self.cols - 1) & (y <= self.rows - 1)
        x, y = np.clip(x, 0, self.cols - 1.000001), np.clip(y, 0, self.rows - 1.000001)
        x0, y0 = np.floor(x).astype(int), np.floor(y).astype(int)
        fx, fy, h = x - x0, y - y0, self.height
        corners = (
            (h[y0, x0], (1 - fx) * (1 - fy)),
            (h[y0, x0 + 1], fx * (1 - fy)),
            (h[y0 + 1, x0], (1 - fx) * fy),
            (h[y0 + 1, x0 + 1], fx * fy),
        )
        z = sum((np.where(w > 0, v, 0) * w for v, w in corners), np.zeros(np.shape(x)))
        return np.where(inside, z, np.nan)

    def around(self) -> float:
        """The middle height of the grid's border: the ground assumed beyond it."""
        h = self.height
        edge = np.concatenate([h[0], h[-1], h[:, 0], h[:, -1]])
        known = edge[np.isfinite(edge)]
        return float(np.median(known if known.size else h[np.isfinite(h)]))


def grid(half_km: float, side: int) -> tuple[Array, Array]:
    """East and north of the nodes, row by row from the south-west corner."""
    axis = np.linspace(-half_km * 1000, half_km * 1000, side)
    e, n = np.meshgrid(axis, axis)
    return e.ravel(), n.ravel()


def ground(terrain: Terrain | None, e: Array, n: Array) -> Array:
    """Whole metres above sea level at the points: the terrain where it is known, its border's middle height beyond,
    sea level without one."""
    if terrain is None:
        return np.zeros(e.size)
    z = terrain.at(e, n)
    return np.asarray(np.round(np.maximum(np.where(np.isfinite(z), z, terrain.around()), 0)), dtype=np.float64)
