"""What the service reads from the platform: volcanoes (registry), ground heights (twin), rivers and places (lahar)."""

from __future__ import annotations

import json
import logging
import threading
import time
import urllib.error
import urllib.parse
import urllib.request
from dataclasses import dataclass
from typing import Any, Protocol

from .geo import Grid

LOG = logging.getLogger("terrain.sources")
TILE_COLS = 601


class SourceError(Exception):
    """The platform did not answer."""


@dataclass(frozen=True)
class Volcano:
    """A volcano the registry places."""

    id: str
    name: str
    lat: float
    lon: float
    elevation_m: float | None


@dataclass(frozen=True)
class Rivers:
    """River channels (longitude, latitude from the summit down) and the places along them."""

    rivers: list[dict[str, Any]]
    places: list[dict[str, Any]]


class Source(Protocol):
    """Where the service's facts come from; a fake in tests."""

    def volcanoes(self) -> dict[str, Volcano]: ...  # noqa: D102
    def ground(self, volcano: str, half_km: float) -> tuple[Grid, str] | None: ...  # noqa: D102
    def rivers(self, volcano: str) -> Rivers: ...  # noqa: D102


class Platform:
    """The registry, twin and lahar services, read with the service's own token."""

    def __init__(self, token: str, registry_url: str, twin_url: str = "", lahar_url: str = "") -> None:
        self.token = token
        self.registry_url, self.twin_url, self.lahar_url = (u.rstrip("/") for u in (registry_url, twin_url, lahar_url))
        self._lock = threading.Lock()
        self._volcanoes: tuple[float, dict[str, Volcano]] = (0.0, {})

    def _get(self, url: str) -> Any:  # noqa: ANN401
        req = urllib.request.Request(url, headers={"Authorization": f"Bearer {self.token}"})
        try:
            with urllib.request.urlopen(req, timeout=30) as r:
                return json.loads(r.read())
        except (OSError, ValueError) as e:
            raise SourceError(f"{urllib.parse.urlsplit(url).path}: {e}") from e

    def volcanoes(self) -> dict[str, Volcano]:
        """Every volcano with a position, read at most every 15 seconds."""
        with self._lock:
            at, kept = self._volcanoes
            if kept and time.monotonic() - at < 15:
                return kept
        out = {}
        for v in self._get(f"{self.registry_url}/v1/network").get("volcanoes") or []:
            p = v.get("placement") or {}
            if p.get("lat") is not None and p.get("lon") is not None:
                out[v["id"]] = Volcano(
                    v["id"], v["display_name"], float(p["lat"]), float(p["lon"]), p.get("elevation_m")
                )
        with self._lock:
            self._volcanoes = (time.monotonic(), out)
        return out

    def ground(self, volcano: str, half_km: float) -> tuple[Grid, str] | None:
        """The twin's elevation tiles around the summit and what they are; None without any."""
        if not self.twin_url:
            return None
        vid = urllib.parse.quote(volcano, safe="")
        doc = self._get(f"{self.twin_url}/v1/volcanoes/{vid}/terrain?half_km={half_km:g}&cols={TILE_COLS}")
        g = Grid.of(doc.get("terrain"))
        return None if g is None else (g, doc.get("name") or "")

    def rivers(self, volcano: str) -> Rivers:
        """The lahar service's rivers and places; none without the service."""
        if not self.lahar_url:
            return Rivers([], [])
        q = urllib.parse.urlencode({"volcano": volcano})
        rivers = self._get(f"{self.lahar_url}/v1/rivers?{q}")["rivers"]
        names = {r["id"]: r["display_name"] for r in rivers}
        points = self._get(f"{self.lahar_url}/v1/points")["points"]
        return Rivers(
            [{"id": r["id"], "name": r["display_name"], "channel": r["channel"]} for r in rivers],
            [
                {
                    "id": p["id"],
                    "name": p["display_name"],
                    "kind": p["kind"],
                    "lat": p["lat"],
                    "lon": p["lon"],
                    "population": p["population"],
                    "river": names[p["river_id"]],
                    "distance_km": p["distance_km"],
                }
                for p in points
                if p["river_id"] in names
            ],
        )
