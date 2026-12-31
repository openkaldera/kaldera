"""Making runs: every input is read and kept before the run is queued."""

from __future__ import annotations

import logging
import secrets
from collections.abc import Iterable
from datetime import datetime, timedelta, timezone
from typing import Any

import numpy as np
from kaldera.service.ids import new_id

from . import wind
from .forecast import SIDE, hours_needed
from .geo import grid, ground, to_local
from .settings import digest
from .sources import Source, SourceError, Volcano, rfc3339
from .store import Run, Scenario, Settings, Store
from .tephra2 import describe

LOG = logging.getLogger("ashfall.prepare")
SLOT_H = 6
KEEP = timedelta(days=7)
ACTOR = "service:ashfall"


class NoWind(Exception):
    """The forecast does not cover the run."""


def inputs(
    source: Source,
    v: Volcano,
    s: Settings,
    eruption: dict[str, Any],
    start: datetime,
    window_h: float,
    hours: dict[str, list[list[float]]],
) -> dict[str, Any]:
    """Everything the run depends on; NoWind when an hour is missing."""
    assert v.elevation_m is not None
    t, end = hours_needed(eruption, start, window_h)
    need = {}
    while t <= end + timedelta(minutes=30):
        k = wind.hour_key(min(t, end))
        if k not in hours:
            raise NoWind(f"the wind forecast has no hour {k}")
        need[k] = hours[k]
        t += timedelta(hours=1)
    terrain = source.terrain(v.id)
    e, n = grid(s.doc["half_km"], SIDE)
    places = []
    for p in s.doc["places"]:
        z = p["elevation_m"]
        if z is None:
            x, y = to_local(p["lat"], p["lon"], v.lat, v.lon)
            z = float(ground(terrain, np.array([x]), np.array([y]))[0])
        places.append({**p, "elevation_m": max(0.0, z)})
    return {
        "vent": {"lat": v.lat, "lon": v.lon, "elevation_m": v.elevation_m},
        "eruption": eruption,
        "start": rfc3339(start),
        "window_h": window_h,
        "seed": secrets.randbelow(2**31),
        "members": s.doc["members"],
        "levels": s.doc["levels"],
        "half_km": s.doc["half_km"],
        "side": SIDE,
        "model": describe(s.doc["model"]),
        "settings_version": s.version,
        "places": places,
        "ground": {
            "source": "tiles" if terrain else "none",
            "elevation_m": [int(z) for z in ground(terrain, e, n)],
        },
        "wind": {**v.wind, "hours": need},
    }


def wind_for(
    source: Source, volcano: str, eruptions: Iterable[dict[str, Any]], start: datetime, last: datetime
) -> dict[str, list[list[float]]]:
    """The wind hours the eruptions can ask for when they start between start and last."""
    longest = max(e["duration_h"][1] for e in eruptions)
    return source.wind(volcano, start - timedelta(hours=1), last + timedelta(hours=longest + 1))


class Outlook:
    """Queues every approved scenario over the coming days on each new wind forecast."""

    def __init__(self, store: Store, source: Source) -> None:
        self.store, self.source = store, source

    def refresh(self, now: datetime) -> int:
        """Look at every volcano; how many runs were queued."""
        by: dict[str, list[Scenario]] = {}
        for sc in self.store.scenarios():
            if sc.state == "approved":
                by.setdefault(sc.volcano, []).append(sc)
        if not by:
            return 0
        volcanoes = self.source.volcanoes()
        queued = 0
        for vid, scenarios in by.items():
            v = volcanoes.get(vid)
            if v is None or v.elevation_m is None:
                continue
            try:
                queued += self._volcano(v, scenarios, now)
            except (SourceError, NoWind) as e:
                LOG.warning("no outlook for %s: %s", vid, e)
        return queued

    def _volcano(self, v: Volcano, scenarios: list[Scenario], now: datetime) -> int:
        s = self.store.settings(v.id)
        o = s.doc["outlook"]
        if not o["enabled"] or v.wind.get("state") != "ok":
            return 0
        sign = digest([(x.id, x.version) for x in scenarios], s.version, v.lat, v.lon, v.elevation_m)
        last = self.store.last_outlook(v.id)
        if last and last.signature == sign:
            same_wind = last.inputs.get("wind", {}).get("fetched_at") == v.wind.get("fetched_at")
            if same_wind or now - last.created_at < timedelta(hours=o["every_h"]):
                return 0
        first = now.astimezone(timezone.utc).replace(minute=0, second=0, microsecond=0)
        first -= timedelta(hours=first.hour % SLOT_H)
        slots = [first + timedelta(hours=SLOT_H * i) for i in range(o["days"] * 24 // SLOT_H)]
        hours = wind_for(
            self.source, v.id, [x.eruption for x in scenarios], slots[0], slots[-1] + timedelta(hours=SLOT_H)
        )
        batch, runs = new_id("ab"), []
        for at in slots:
            for x in scenarios:
                try:
                    doc = inputs(self.source, v, s, x.eruption, at, SLOT_H, hours)
                except NoWind as e:
                    LOG.info("outlook of %s for %s left out: %s", x.id, rfc3339(at), e)
                    continue
                runs.append(
                    Run(
                        new_id("ar"),
                        "outlook",
                        v.id,
                        at,
                        ACTOR,
                        now,
                        scenario_id=x.id,
                        scenario_version=x.version,
                        scenario_title=x.title,
                        batch=batch,
                        signature=sign,
                        inputs=doc,
                    )
                )
        if not runs:
            raise NoWind("the wind forecast covers none of the coming days")
        self.store.drop_outlook(v.id, now - KEEP)
        self.store.add_runs(runs)
        return len(runs)
