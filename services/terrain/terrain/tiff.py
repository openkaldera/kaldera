"""Elevation maps as GeoTIFF: one band of heights on WGS 84, in degrees or in a UTM zone."""

from __future__ import annotations

import io
import math
import warnings
from dataclasses import dataclass
from typing import Any

import numpy as np

from .geo import Array, Grid, to_geo, to_local

MAX_PIXELS = 64_000_000
LONGEST = 1200  # nodes along the longer side of a kept grid
_A, _F, _K0 = 6378137.0, 1 / 298.257223563, 0.9996


class Unreadable(Exception):
    """A file that cannot be used; the message is for people."""


def _utm_terms() -> tuple[float, float, list[float], list[float]]:
    n = _F / (2 - _F)
    a = _A / (1 + n) * (1 + n**2 / 4 + n**4 / 64)
    alpha = [n / 2 - 2 * n**2 / 3 + 5 * n**3 / 16, 13 * n**2 / 48 - 3 * n**3 / 5, 61 * n**3 / 240]
    return n, a, alpha, [n / 2 - 2 * n**2 / 3 + 37 * n**3 / 96, n**2 / 48 + n**3 / 15, 17 * n**3 / 480]


def to_utm(lat: Any, lon: Any, zone: int, south: bool) -> tuple[Array, Array]:  # noqa: ANN401
    """Easting and northing in a UTM zone (Krüger's series, to a millimetre)."""
    n, a, alpha, _ = _utm_terms()
    phi, lam = np.radians(np.asarray(lat, dtype=np.float64)), np.radians(np.asarray(lon) - (zone * 6 - 183))
    c = 2 * math.sqrt(n) / (1 + n)
    t = np.sinh(np.arctanh(np.sin(phi)) - c * np.arctanh(c * np.sin(phi)))
    xi, eta = np.arctan2(t, np.cos(lam)), np.arctanh(np.sin(lam) / np.sqrt(1 + t**2))
    x = eta + sum(k * np.cos(2 * j * xi) * np.sinh(2 * j * eta) for j, k in enumerate(alpha, 1))
    y = xi + sum(k * np.sin(2 * j * xi) * np.cosh(2 * j * eta) for j, k in enumerate(alpha, 1))
    return 500_000 + _K0 * a * x, (10_000_000 if south else 0) + _K0 * a * y


@dataclass(frozen=True)
class Raster:
    """Heights from the north-west, NaN without data; x and y of the first pixel's centre in the file's system."""

    z: Array
    x0: float
    y0: float
    dx: float
    dy: float
    zone: int | None  # None for degrees
    south: bool


def _keys(raw: Any) -> dict[int, int]:  # noqa: ANN401
    if not raw or len(raw) < 4:
        return {}
    rows = (raw[4 + i * 4 : 8 + i * 4] for i in range(int(raw[3])))
    return {int(k): int(v) for k, loc, _, v in (r for r in rows if len(r) == 4) if loc == 0}


def read(data: bytes) -> Raster:
    """The heights of a GeoTIFF; Unreadable with what to change otherwise."""
    from PIL import Image, UnidentifiedImageError

    try:
        with warnings.catch_warnings():
            warnings.simplefilter("ignore", Image.DecompressionBombWarning)
            img = Image.open(io.BytesIO(data))
            if img.width * img.height > MAX_PIXELS:
                raise Unreadable("the map has more than 64 million cells: export it with larger cells")
            img.load()
    except (UnidentifiedImageError, Image.DecompressionBombError, OSError, ValueError, SyntaxError) as e:
        raise Unreadable("this is not a TIFF file that can be read") from e
    if img.mode not in ("F", "I", "I;16", "I;16S", "I;16B", "L"):
        raise Unreadable("the file must hold one band of heights, not a picture")
    tags: Any = getattr(img, "tag_v2", None) or {}
    scale, tie, keys = tags.get(33550), tags.get(33922), _keys(tags.get(34735))
    if not scale or not tie or len(tie) < 6:
        raise Unreadable("the file has no position: export it as a GeoTIFF without rotation")
    code = keys.get(3072) if keys.get(1024) == 1 else keys.get(2048, 4326)
    zone, south = None, False
    if code is not None and (32601 <= code <= 32660 or 32701 <= code <= 32760):
        zone, south = code % 100, code >= 32700
    elif code not in (4326, 4979):
        raise Unreadable("the map must be in WGS 84, in degrees (EPSG:4326) or in a UTM zone (EPSG:326xx or 327xx)")
    z = np.array(img, dtype=np.float64)
    try:
        void = float(str(tags.get(42113, "nan")).strip("\x00 "))
    except ValueError:
        void = math.nan
    z[~np.isfinite(z) | (z == void) | (z < -500) | (z > 9000)] = np.nan
    if not np.isfinite(z).any():
        raise Unreadable("the file holds no heights between -500 and 9000 m")
    half = 0.0 if keys.get(1025) == 2 else 0.5
    dx, dy = float(scale[0]), float(scale[1])
    if not (dx > 0 and dy > 0):
        raise Unreadable("the file's cell size is not a positive number")
    return Raster(
        z, float(tie[3]) + (half - float(tie[0])) * dx, float(tie[4]) - (half - float(tie[1])) * dy, dx, dy, zone, south
    )


def to_grid(r: Raster, lat0: float, lon0: float) -> Grid:
    """The heights on a square grid in the volcano's own frame, with at most LONGEST nodes a side."""
    rows, cols = r.z.shape
    if rows < 3 or cols < 3:
        raise Unreadable("the map is smaller than three cells")
    xs, ys = np.array([0, cols - 1]) * r.dx + r.x0, r.y0 - np.array([0, rows - 1]) * r.dy
    cx, cy = np.meshgrid(xs, ys)
    if r.zone is None:
        e, n = to_local(cy, cx, lat0, lon0)
        cell = math.sqrt(r.dx * r.dy * 110574.0 * 111320.0 * math.cos(math.radians(lat0)))
    else:
        corner_lat, corner_lon = _from_utm(cx, cy, r.zone, r.south)
        e, n = to_local(corner_lat, corner_lon, lat0, lon0)
        cell = math.sqrt(r.dx * r.dy)
    west, east, south, north = float(e.min()), float(e.max()), float(n.min()), float(n.max())
    step = max(cell, max(east - west, north - south) / (LONGEST - 1))
    f = max(1, int(step / cell + 1e-6))
    source = Grid(0.0, 0.0, 1.0, r.z[::-1])
    if f > 1:
        source = source.reduced(f)
    e0, n0 = math.ceil(west / step) * step, math.ceil(south / step) * step
    ge, gn = np.meshgrid(np.arange(e0, east + 1e-6, step), np.arange(n0, north + 1e-6, step))
    if ge.size == 0 or min(ge.shape) < 2:
        raise Unreadable("the map is smaller than three cells")
    lat, lon = to_geo(ge, gn, lat0, lon0)
    x, y = (lon, lat) if r.zone is None else to_utm(lat, lon, r.zone, r.south)
    return Grid(e0, n0, step, source.at((x - r.x0) / r.dx, rows - 1 - (r.y0 - y) / r.dy))


def _from_utm(x: Array, y: Array, zone: int, south: bool) -> tuple[Array, Array]:
    n, a, _, beta = _utm_terms()
    xi, eta = (y - (10_000_000 if south else 0)) / (_K0 * a), (x - 500_000) / (_K0 * a)
    xi1 = xi - sum(k * np.sin(2 * j * xi) * np.cosh(2 * j * eta) for j, k in enumerate(beta, 1))
    eta1 = eta - sum(k * np.cos(2 * j * xi) * np.sinh(2 * j * eta) for j, k in enumerate(beta, 1))
    chi = np.arcsin(np.sin(xi1) / np.cosh(eta1))
    lon = np.degrees(np.arctan2(np.sinh(eta1), np.cos(xi1))) + zone * 6 - 183
    c, phi = 2 * math.sqrt(n) / (1 + n), chi
    for _ in range(6):
        phi = np.arcsin(np.tanh(np.arctanh(np.sin(chi)) + c * np.arctanh(c * np.sin(phi))))
    return np.degrees(phi), lon


def write(z: Array, x0: float, y0: float, dx: float, dy: float, epsg: int = 4326) -> bytes:
    """A GeoTIFF of heights from the north-west corner, as survey software writes it (samples and tests)."""
    from PIL import Image, TiffImagePlugin

    projected = epsg != 4326
    ifd = TiffImagePlugin.ImageFileDirectory_v2()
    for tag, kind, v in (
        (33550, 12, (dx, dy, 0.0)),
        (33922, 12, (0.0, 0.0, 0.0, x0, y0, 0.0)),
        (34735, 3, (1, 1, 0, 3, 1024, 0, 1, 1 if projected else 2, 1025, 0, 1, 1, 3072 if projected else 2048, 0, 1,
                    epsg)),
        (42113, 2, "-9999"),
    ):  # fmt: skip
        ifd[tag] = v
        ifd.tagtype[tag] = kind
    buf = io.BytesIO()
    heights = np.where(np.isfinite(z), z, -9999).astype(np.float32)
    Image.fromarray(heights).save(buf, format="TIFF", tiffinfo=ifd, compression="tiff_adobe_deflate")
    return buf.getvalue()
