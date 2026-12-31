"""A made-up platform: one volcano, a wind that blows the same way all day, and level ground."""

from __future__ import annotations

from datetime import datetime, timedelta, timezone
from typing import Any

from ashfall.geo import Terrain
from ashfall.sources import SourceError, Volcano, rfc3339

T0 = datetime(2026, 11, 1, 3, 20, tzinfo=timezone.utc)
ERUPTION: dict[str, Any] = {"column_m": [9000, 12000], "duration_h": [1, 2]}
PLACES = [
    {"id": "west", "name": "West", "lat": -7.5, "lon": 100.31, "elevation_m": 500},
    {"id": "east", "name": "East", "lat": -7.5, "lon": 100.49, "elevation_m": 500},
]


class FakePlatform:
    """The weather service with an easterly wind (it comes from from_deg), covering hours from T0's day on."""

    def __init__(self, from_deg: float = 90.0) -> None:
        self.from_deg = from_deg
        self.wind_state: dict[str, Any] = {"state": "ok", "fetched_at": rfc3339(T0), "source": "simulated"}
        self.covers = (T0 - timedelta(days=1), T0 + timedelta(days=4))
        self.down = False

    def volcanoes(self) -> dict[str, Volcano]:
        if self.down:
            raise SourceError("down")
        w = {"until": None, "model": "", "attribution": "", "attribution_url": "", "problem": "", **self.wind_state}
        return {"v1": Volcano("v1", "Volcano 1", -7.5, 100.4, 2900.0, w), "low": Volcano("low", "L", 0, 0, None, w)}

    def wind(self, volcano: str, start: datetime, end: datetime) -> dict[str, list[list[float]]]:
        if self.down:
            raise SourceError("down")
        out = {}
        t = start.replace(minute=0, second=0, microsecond=0)
        while t <= end:
            if self.covers[0] <= t <= self.covers[1]:
                out[rfc3339(t)] = [[z, 5 + z / 1000, self.from_deg] for z in (100.0, 3000.0, 8000.0, 16000.0, 30000.0)]
            t += timedelta(hours=1)
        return out

    def terrain(self, volcano: str) -> Terrain | None:
        return None
