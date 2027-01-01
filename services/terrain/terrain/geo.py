"""The local frame (metres east and north of the summit, the twin's equirectangular frame) and grids of heights."""

from __future__ import annotations

import io
import itertools
import math
import warnings
from dataclasses import dataclass
from typing import Any

import numpy as np
import numpy.typing as npt

Array = npt.NDArray[np.float64]
Mask = npt.NDArray[np.bool_]
M_PER_DEG_LAT, M_PER_DEG_LON_EQ = 110574.0, 111320.0


def to_local(lat: Any, lon: Any, lat0: float, lon0: float) -> tuple[Any, Any]:  # noqa: ANN401
    """Metres east and north of the summit, for numbers or arrays."""
    dlon = (lon - lon0 + 180) % 360 - 180
    return dlon * M_PER_DEG_LON_EQ * math.cos(math.radians(lat0)), (lat - lat0) * M_PER_DEG_LAT


def to_geo(e: Any, n: Any, lat0: float, lon0: float) -> tuple[Any, Any]:  # noqa: ANN401
    """Latitude and longitude of a place in the local frame."""
    return lat0 + n / M_PER_DEG_LAT, lon0 + e / (M_PER_DEG_LON_EQ * math.cos(math.radians(lat0)))


@dataclass(frozen=True)
class Grid:
    """Values at the nodes of a square grid, row by row from the south-west; NaN where unknown."""

    e0: float
    n0: float
    step: float
    z: Array

    @property
    def rows(self) -> int:
        """Rows, south to north."""
        return int(self.z.shape[0])

    @property
    def cols(self) -> int:
        """Columns, west to east."""
        return int(self.z.shape[1])

    @property
    def extent(self) -> tuple[float, float, float, float]:
        """West, south, east, north of the outer nodes."""
        return self.e0, self.n0, self.e0 + (self.cols - 1) * self.step, self.n0 + (self.rows - 1) * self.step

    @staticmethod
    def of(t: dict[str, Any] | None) -> Grid | None:
        """The twin's Terrain, or None without heights."""
        if not t or not t.get("cols"):
            return None
        cols, rows = int(t["cols"]), int(t.get("rows") or t["cols"])
        h = np.array([np.nan if v is None else float(v) for v in t.get("elevation_m") or []], dtype=np.float64)
        if cols < 2 or rows < 2 or h.size != cols * rows or not np.isfinite(h).any():
            return None
        return Grid(float(t["e0_m"]), float(t["n0_m"]), float(t["step_m"]), h.reshape(rows, cols))

    def at(self, e: Any, n: Any) -> Array:  # noqa: ANN401
        """Bilinear values; NaN outside or beside an unknown node that counts."""
        e, n = np.asarray(e, dtype=np.float64), np.asarray(n, dtype=np.float64)
        x, y = (e - self.e0) / self.step, (n - self.n0) / self.step
        inside = (x >= -1e-9) & (y >= -1e-9) & (x <= self.cols - 1 + 1e-9) & (y <= self.rows - 1 + 1e-9)
        x, y = np.clip(x, 0, self.cols - 1.000001), np.clip(y, 0, self.rows - 1.000001)
        x0, y0 = np.floor(x).astype(int), np.floor(y).astype(int)
        fx, fy, h = x - x0, y - y0, self.z
        corners = (
            (h[y0, x0], (1 - fx) * (1 - fy)),
            (h[y0, x0 + 1], fx * (1 - fy)),
            (h[y0 + 1, x0], (1 - fx) * fy),
            (h[y0 + 1, x0 + 1], fx * fy),
        )
        v = sum((np.where(w > 1e-6, c, 0) * w for c, w in corners), np.zeros(np.shape(x)))
        return np.where(inside, v, np.nan)

    def nodes(self) -> tuple[Array, Array]:
        """East and north of every node."""
        e, n = np.meshgrid(self.e0 + np.arange(self.cols) * self.step, self.n0 + np.arange(self.rows) * self.step)
        return e, n

    def resampled(self, e0: float, n0: float, step: float, cols: int, rows: int) -> Grid:
        """The grid on other nodes. Where those are coarser, each holds the mean of what lies around it."""
        src = self
        f = int(step / self.step + 1e-6)
        if f >= 2:
            src = self.reduced(f)
        e, n = np.meshgrid(e0 + np.arange(cols) * step, n0 + np.arange(rows) * step)
        return Grid(e0, n0, step, src.at(e, n))

    def reduced(self, f: int) -> Grid:
        """Means of f × f nodes."""
        rows, cols = self.rows // f, self.cols // f
        if f < 2 or rows < 2 or cols < 2:
            return self
        blocks = self.z[: rows * f, : cols * f].reshape(rows, f, cols, f)
        with warnings.catch_warnings():
            warnings.simplefilter("ignore", RuntimeWarning)
            z = np.nanmean(blocks, axis=(1, 3))
        off = (f - 1) / 2 * self.step
        return Grid(self.e0 + off, self.n0 + off, self.step * f, z)

    def dump(self) -> bytes:
        """The grid as compressed bytes."""
        buf = io.BytesIO()
        np.savez_compressed(buf, frame=np.array([self.e0, self.n0, self.step]), z=self.z.astype(np.float32))
        return buf.getvalue()

    @staticmethod
    def load(data: bytes) -> Grid:
        """What dump wrote."""
        with np.load(io.BytesIO(data), allow_pickle=False) as f:
            e0, n0, step = (float(x) for x in f["frame"])
            return Grid(e0, n0, step, f["z"].astype(np.float64))


def inside(ring: list[tuple[float, float]], e: Array, n: Array) -> Mask:
    """Whether points lie within a closed ring of east and north (even-odd)."""
    out = np.zeros(np.shape(e), dtype=bool)
    for (x1, y1), (x2, y2) in zip(ring, ring[1:] + ring[:1], strict=True):
        if y1 == y2:
            continue
        crosses = (y1 > n) != (y2 > n)
        out ^= crosses & (e < (x2 - x1) * (n - y1) / (y2 - y1) + x1)
    return out


def near(line: list[tuple[float, float]], e: Array, n: Array) -> tuple[Array, Array]:
    """Each point's distance from a line, and how far along the line the nearest place is."""
    best, along, walked = np.full(np.shape(e), np.inf), np.zeros(np.shape(e)), 0.0
    for (x1, y1), (x2, y2) in itertools.pairwise(line):
        dx, dy = x2 - x1, y2 - y1
        length = math.hypot(dx, dy)
        if length == 0:
            continue
        f = np.clip(((e - x1) * dx + (n - y1) * dy) / length**2, 0, 1)
        d = np.hypot(e - (x1 + f * dx), n - (y1 + f * dy))
        closer = d < best
        best, along = np.where(closer, d, best), np.where(closer, walked + f * length, along)
        walked += length
    return best, along
