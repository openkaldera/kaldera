"""Keeping an uploaded elevation map: the file as it came, and its heights in the volcano's own frame."""

from __future__ import annotations

import hashlib
import math
from datetime import datetime
from typing import Any

import numpy as np
from kaldera.service.ids import new_id

from . import tiff
from .objstore import Objects
from .prepare import corners
from .sources import Volcano
from .store import Conflict, Store, Survey

FARTHEST_M = 50_000


def keep(
    store: Store,
    objects: Objects,
    v: Volcano,
    kind: str,
    file_name: str,
    data: bytes,
    about: dict[str, Any],
    by: str,
    now: datetime,
) -> Survey:
    """Read, check and store a GeoTIFF. about holds title, surveyed_at, method, accuracy_m and note."""
    sha = hashlib.sha256(data).hexdigest()
    if any(x.sha256 == sha and x.kind == kind for x in store.surveys(v.id)):
        raise Conflict
    raster = tiff.read(data)
    g = tiff.to_grid(raster, v.lat, v.lon)
    west, south, east, north = g.extent
    away = math.hypot(max(west, -east, 0), max(south, -north, 0))
    known = np.isfinite(g.z)
    if away > FARTHEST_M:
        raise tiff.Unreadable(f"the map lies {away / 1000:.0f} km from {v.name}: check its position")
    if not known.any():
        raise tiff.Unreadable("the file holds no heights")
    s = Survey(
        id=new_id("el"),
        volcano=v.id,
        kind=kind,
        excluded="",
        file_name=file_name,
        file_bytes=len(data),
        sha256=sha,
        frame={
            "step_m": round(g.step, 3),
            "area": corners(g, v),
            "low_m": round(float(np.nanmin(g.z)), 1),
            "high_m": round(float(np.nanmax(g.z)), 1),
            "known": round(float(known.mean()), 4),
        },
        created_by=by,
        created_at=now,
        **about,
    )
    objects.put(s.file_key, data, "image/tiff")
    objects.put(s.grid_key, g.dump())
    store.add_survey(s)
    return s
