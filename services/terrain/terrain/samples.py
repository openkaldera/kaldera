"""Made-up ground for the demonstration: a cone with the sample rivers' valleys, and a dome that grows."""

from __future__ import annotations

import json
import logging
import math
from datetime import datetime, timedelta
from pathlib import Path
from typing import Any

import numpy as np
from kaldera.service.ids import new_id

from . import settings as cfg
from . import tiff
from .geo import Array, near, to_local
from .maps import keep
from .objstore import Objects
from .sources import Volcano
from .store import Run, Scenario, Settings, Store

LOG = logging.getLogger("terrain.samples")
TILE = 1201
NAME = "Made-up sample terrain"


def _channel(bearing: float, bend: float, km: int = 26) -> list[tuple[float, float]]:
    """A sample river as the lahar service draws it."""
    a = math.radians(bearing)
    line = [(600 * math.sin(a), 600 * math.cos(a))]
    for i in range(1, km + 1):
        a = math.radians(bearing + (bend - bearing) * min(1, i / 14) + math.sin(i * 1.7) * 6)
        line.append((line[-1][0] + 1000 * math.sin(a), line[-1][1] + 1000 * math.cos(a)))
    return line


def heights(e: Array, n: Array, top: float, valleys: list[list[float]]) -> Array:
    """The made-up volcano, metres above sea level."""
    r, a = np.hypot(e, n), np.arctan2(e, n)
    z = 80 + (top - 80) * np.exp(-r / 6500)
    z += np.minimum(1, r / 2500) * np.exp(-r / 9000) * (35 * np.sin(11 * a + 1) + 20 * np.sin(23 * a))
    for bearing, bend in valleys:
        d, _ = near(_channel(bearing, bend), e, n)
        z -= (25 + 110 * np.minimum(1, r / 2000) * np.exp(-r / 9000)) * np.exp(-((d / (170 + r / 90)) ** 2))
    ground: Array = np.maximum(z, 1)
    return ground


def tiles(out: Path, lat0: float, lon0: float, doc: dict[str, Any]) -> list[str]:
    """SRTM-style tiles that cover 30 km around the summit, and the name the twin gives them."""
    out.mkdir(parents=True, exist_ok=True)
    names = []
    reach_lat, reach_lon = 30_000 / 110_574, 30_000 / (111_320 * math.cos(math.radians(lat0)))
    for la in range(math.floor(lat0 - reach_lat), math.floor(lat0 + reach_lat) + 1):
        for lo in range(math.floor(lon0 - reach_lon), math.floor(lon0 + reach_lon) + 1):
            lon, lat = np.meshgrid(lo + np.arange(TILE) / (TILE - 1), la + 1 - np.arange(TILE) / (TILE - 1))
            e, n = to_local(lat, lon, lat0, lon0)
            z = heights(e, n, doc["top_m"], doc["valleys"])
            name = f"{'S' if la < 0 else 'N'}{abs(la):02d}{'W' if lo < 0 else 'E'}{abs(lo):03d}.hgt"
            (out / name).write_bytes(np.rint(z).astype(">i2").tobytes())
            names.append(name)
    (out / "name.txt").write_text(NAME + "\n")
    return names


def dome_survey(v: Volcano, doc: dict[str, Any], grown: float, seed: int) -> bytes:
    """One drone survey of the made-up dome as a GeoTIFF with one-metre cells, a little off in position and height."""
    rng = np.random.default_rng(seed)
    zone, south = int((v.lon + 180) // 6) + 1, v.lat < 0
    e0, n0 = (float(x) for x in tiff.to_utm(v.lat, v.lon, zone, south))
    half = 350
    axis = np.arange(-half, half) + 0.5
    x, y = np.meshgrid(axis, -axis)
    off = rng.normal(0, [0.6, 0.6, 0.3])
    e, n = x - off[0], y - off[1]
    r = np.hypot(e - 20, n + 15)
    z = heights(e, n, doc["top_m"], []) + 9 * np.sin(e / 47) * np.cos(n / 61) + 5 * np.sin((e + n) / 23)
    wide = 70 + 45 * grown ** (1 / 3)
    z += 55 * grown ** (1 / 3) * np.maximum(0, 1 - (r / wide) ** 2) * (1 + 0.08 * np.sin(e / 7) * np.sin(n / 9))
    z += off[2] + rng.normal(0, 0.08, z.shape)
    return tiff.write(z, e0 - half, n0 + half, 1.0, 1.0, (32700 if south else 32600) + zone)


def seed(store: Store, objects: Objects, volcanoes: dict[str, Volcano], path: Path, now: datetime) -> bool:
    """The sample settings, scenarios and dome surveys, when the store holds no scenario."""
    if store.scenarios():
        return False
    by = "sample"
    for vid, d in json.loads(path.read_text())["volcanoes"].items():
        v = volcanoes.get(vid)
        if v is None:
            continue
        if store.settings(vid).version == 0:
            store.put_settings(Settings(vid, 1, cfg.volcano_doc(d["settings"]), by, now))
        for i, s in enumerate(d["surveys"]):
            at = now - timedelta(days=s["days_ago"])
            about = {"title": s["title"], "surveyed_at": at, "method": "drone", "accuracy_m": 0.15, "note": d["note"]}
            keep(store, objects, v, "dome", f"dome-{at:%Y%m%d}.tif", dome_survey(v, d, s["grown"], i), about, by, now)
        for s in d["scenarios"]:
            ok = s.get("approved", True)
            sc = Scenario(new_id("fs"), vid, 1, "approved" if ok else "draft", s["title"], d["note"],
                          cfg.flow(s["flow"]),
                          by, now, by, now, by if ok else "", now if ok else None)  # fmt: skip
            store.add_scenario(sc)
            store.add_run(Run(new_id("fr"), vid, sc.id, 1, sc.flow, by, now))
    LOG.info("samples written", extra={"file": str(path)})
    return True
