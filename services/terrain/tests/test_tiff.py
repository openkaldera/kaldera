"""Elevation files: the UTM projection, both coordinate systems, and what is refused."""

from __future__ import annotations

import io

import numpy as np
import pytest
from synth import V

from terrain import tiff
from terrain.geo import Array, to_geo


def test_utm_of_a_known_place() -> None:
    e, n = tiff.to_utm(43.642567, -79.387139, 17, False)
    assert (float(e), float(n)) == pytest.approx((630084, 4833438), abs=1)
    lat, lon = tiff._from_utm(np.array(e), np.array(n), 17, False)
    assert float(lat) == pytest.approx(43.642567, abs=1e-7)
    assert float(lon) == pytest.approx(-79.387139, abs=1e-7)


def slope(e: Array, n: Array) -> Array:
    z: Array = 1000 + 0.1 * e - 0.2 * n
    return z


@pytest.mark.parametrize("utm", [True, False])
def test_heights_land_where_they_belong(utm: bool) -> None:
    lat0, lon0 = V.lat, V.lon
    if utm:
        east, north = (float(x) for x in tiff.to_utm(lat0, lon0, 47, False))
        x, y = np.meshgrid(np.arange(-400, 400, 2.0) + 1, -(np.arange(-300, 300, 2.0) + 1))
        lat, lon = tiff._from_utm(x + east, y + north, 47, False)
        data = (east - 400, north + 300, 2.0, 2.0, 32647)
    else:
        d = 2e-5
        lon, lat = np.meshgrid(lon0 + (np.arange(-200, 200) + 0.5) * d, lat0 - (np.arange(-150, 150) + 0.5) * d)
        data = (lon0 - 200 * d, lat0 + 150 * d, d, d, 4326)
    e, n = (lon - lon0) * 111320 * np.cos(np.radians(lat0)), (lat - lat0) * 110574
    z = slope(e, n)
    z[:5] = np.nan
    g = tiff.to_grid(tiff.read(tiff.write(z, *data)), lat0, lon0)
    ge, gn = g.nodes()
    ok = np.isfinite(g.z)
    assert ok.mean() > 0.9
    assert not ok.all()
    assert np.abs(g.z - slope(ge, gn))[ok].max() < 0.01
    assert to_geo(0, 0, lat0, lon0) == (lat0, lon0)


def test_what_is_refused() -> None:
    from PIL import Image

    def picture(mode: str) -> bytes:
        b = io.BytesIO()
        Image.new(mode, (8, 8)).save(b, format="TIFF")
        return b.getvalue()

    z = np.ones((8, 8))
    for data, why in (
        (b"not a file", "not a TIFF"),
        (picture("RGB"), "one band"),
        (picture("F"), "no position"),
        (tiff.write(z, 0, 0, 1, 1, 3857), "WGS 84"),
        (tiff.write(z * np.nan, 0, 0, 1, 1), "no heights"),
    ):
        with pytest.raises(tiff.Unreadable, match=why):
            tiff.read(data)
