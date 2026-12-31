"""What a run reads from the platform: the volcanoes and their forecast wind (weather), the ground (twin)."""

from __future__ import annotations

import json
import logging
import threading
import time
import urllib.error
import urllib.parse
import urllib.request
from dataclasses import dataclass
from datetime import datetime
from typing import Any, Protocol

from .geo import Terrain
from .wind import usable

LOG = logging.getLogger("ashfall.sources")
TERRAIN_HALF_KM, TERRAIN_COLS = 30, 121


class SourceError(Exception):
    """The platform did not answer."""


@dataclass(frozen=True)
class Volcano:
    """A volcano the registry places, and the state of its forecast wind."""

    id: str
    name: str
    lat: float
    lon: float
    elevation_m: float | None
    wind: dict[str, Any]


class Source(Protocol):
    """Where a run's inputs come from; a fake in tests."""

    def volcanoes(self) -> dict[str, Volcano]: ...  # noqa: D102
    def wind(self, volcano: str, start: datetime, end: datetime) -> dict[str, list[list[float]]]: ...  # noqa: D102
    def terrain(self, volcano: str) -> Terrain | None: ...  # noqa: D102


_WIND = ("state", "fetched_at", "until", "source", "model", "attribution", "attribution_url", "problem")


def rfc3339(t: datetime) -> str:
    """UTC, to the second."""
    from datetime import timezone

    return t.astimezone(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")


class Platform:
    """The weather and twin services, read with the service's own token."""

    def __init__(self, token: str, weather_url: str, twin_url: str = "") -> None:
        self.token, self.weather_url, self.twin_url = token, weather_url.rstrip("/"), twin_url.rstrip("/")
        self._lock = threading.Lock()
        self._volcanoes: tuple[float, dict[str, Volcano]] = (0.0, {})
        self._terrain: dict[str, tuple[float, Terrain | None]] = {}

    def _get(self, url: str) -> Any:  # noqa: ANN401
        req = urllib.request.Request(url, headers={"Authorization": f"Bearer {self.token}"})
        try:
            with urllib.request.urlopen(req, timeout=20) as r:
                return json.loads(r.read())
        except (OSError, ValueError) as e:
            raise SourceError(f"{urllib.parse.urlsplit(url).path}: {e}") from e

    def volcanoes(self) -> dict[str, Volcano]:
        """Every volcano with a position, read at most every 15 seconds."""
        with self._lock:
            at, kept = self._volcanoes
            if kept and time.monotonic() - at < 15:
                return kept
        doc = self._get(f"{self.weather_url}/v1/forecasts")
        out = {
            f["volcano"]: Volcano(
                f["volcano"],
                f["display_name"],
                float(f["lat"]),
                float(f["lon"]),
                f["elevation_m"],
                {k: f.get(k) for k in _WIND},
            )
            for f in doc["forecasts"]
        }
        with self._lock:
            self._volcanoes = (time.monotonic(), out)
        return out

    def wind(self, volcano: str, start: datetime, end: datetime) -> dict[str, list[list[float]]]:
        """The levels of each hour between the times: height, speed, direction the wind comes from."""
        q = urllib.parse.urlencode({"from": rfc3339(start), "to": rfc3339(end)})
        doc = self._get(f"{self.weather_url}/v1/forecasts/{urllib.parse.quote(volcano, safe='')}?{q}")
        out = {}
        for h in doc["hours"]:
            levels = usable([(lv["height_m"], lv["speed_ms"], lv["direction_deg"]) for lv in h["levels"]])
            if len(levels) >= 2:
                out[rfc3339(datetime.fromisoformat(h["at"].replace("Z", "+00:00")))] = levels
        return out

    def terrain(self, volcano: str) -> Terrain | None:
        """The twin's elevation tiles around the summit, kept for an hour; None without them."""
        if not self.twin_url:
            return None
        with self._lock:
            hit = self._terrain.get(volcano)
        if hit and time.monotonic() - hit[0] < 3600:
            return hit[1]
        vid = urllib.parse.quote(volcano, safe="")
        try:
            doc = self._get(f"{self.twin_url}/v1/volcanoes/{vid}/terrain?half_km={TERRAIN_HALF_KM}&cols={TERRAIN_COLS}")
        except SourceError as e:
            LOG.warning("no terrain, using level ground: %s", e)
            return None
        t = Terrain.of(doc.get("terrain"))
        with self._lock:
            self._terrain[volcano] = (time.monotonic(), t)
        return t
