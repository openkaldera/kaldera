"""A made-up platform: one volcano, its ground, one river with a place, and drone surveys of its dome."""

from __future__ import annotations

from datetime import datetime, timezone

import numpy as np
from shapes import cone, gully

from terrain import tiff
from terrain.geo import Grid, to_geo
from terrain.sources import Rivers, SourceError, Volcano

T0 = datetime(2026, 11, 1, tzinfo=timezone.utc)
V = Volcano("v1", "Demo volcano", 1.5, 100.2, 2000.0)
GROUND = cone()
RING = [(-100.0, -100.0), (100.0, -100.0), (100.0, 100.0), (-100.0, 100.0)]
OUTLINE = [[float(x) for x in reversed(to_geo(e, n, V.lat, V.lon))] for e, n in RING]


class FakePlatform:
    """The registry, twin and lahar services in memory; down makes them silent, tiles False leaves no ground."""

    def __init__(self) -> None:
        self.down = False
        self.tiles = True

    def volcanoes(self) -> dict[str, Volcano]:
        if self.down:
            raise SourceError("connection refused")
        return {V.id: V}

    def ground(self, _volcano: str, _half_km: float) -> tuple[Grid, str] | None:
        return (GROUND, "Sample tiles") if self.tiles else None

    def rivers(self, _volcano: str) -> Rivers:
        channel = [[float(x) for x in reversed(to_geo(e, n, V.lat, V.lon))] for e, n in gully(GROUND)]
        lat, lon = to_geo(0.0, -1500.0, V.lat, V.lon)
        bridge = {"id": "bridge", "name": "Bridge", "kind": "bridge", "lat": lat, "lon": lon, "population": None}
        return Rivers(
            [{"id": "south", "name": "South river", "channel": channel}],
            [{**bridge, "river": "South river", "distance_km": 1.3}],
        )


def dome(height: float, seed: int = 0, half: int = 250) -> bytes:
    """A one-metre survey in the volcano's UTM zone, with a round dome of that height and 80 m radius."""
    e0, n0 = (float(x) for x in tiff.to_utm(V.lat, V.lon, 47, False))
    axis = np.arange(-half, half) + 0.5
    e, n = np.meshgrid(axis, -axis)
    z = 1900 + 12 * np.sin(e / 31) * np.cos(n / 43) + 0.2 * e
    z += height * np.maximum(0, 1 - (np.hypot(e, n) / 80) ** 2)
    z += np.random.default_rng(seed).normal(0, 0.05, z.shape)
    return tiff.write(z, e0 - half, n0 + half, 1.0, 1.0, 32647)
