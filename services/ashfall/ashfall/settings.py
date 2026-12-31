"""What people set: a volcano's document (load levels, area, model values, places) and a scenario's eruption values."""

from __future__ import annotations

import copy
import hashlib
import json
import math
import re
from typing import Any

DEFAULTS: dict[str, Any] = {
    "levels": [1.0, 10.0, 100.0],
    "half_km": 80.0,
    "members": 30,
    "outlook": {"enabled": True, "days": 3, "every_h": 6},
    "model": {
        "diffusion_m2s": 1000.0,
        "fall_time_s": 3600.0,
        "eddy_m2s": 0.04,
        "lithic_kgm3": 2600.0,
        "pumice_kgm3": 1000.0,
        "alpha": 3.0,
        "beta": 2.0,
        "mass_spread": 0.3,
    },
    "places": [],
}
_MODEL = {
    "diffusion_m2s": (1, 100_000),
    "fall_time_s": (1, 1_000_000),
    "eddy_m2s": (0.001, 10),
    "lithic_kgm3": (500, 4000),
    "pumice_kgm3": (200, 4000),
    "alpha": (0.1, 20),
    "beta": (0.1, 20),
    "mass_spread": (0, 1),
}
MAX_PLACES = 500
MAX_COLUMN_M = 45_000
_ID = re.compile(r"^[a-z0-9][a-z0-9-]{0,63}$")


class Invalid(Exception):
    """A value that cannot be used; field names it."""

    def __init__(self, field: str, message: str) -> None:
        super().__init__(f"{field} {message}")
        self.field = field


def _number(v: Any, field: str, lo: float, hi: float) -> float:  # noqa: ANN401
    if isinstance(v, bool) or not isinstance(v, (int, float)) or not math.isfinite(v):
        raise Invalid(field, "must be a number")
    if not lo <= v <= hi:
        raise Invalid(field, f"must be between {lo:g} and {hi:g}")
    return float(v)


def _whole(v: Any, field: str, lo: int, hi: int) -> int:  # noqa: ANN401
    n = _number(v, field, lo, hi)
    if n != int(n):
        raise Invalid(field, "must be a whole number")
    return int(n)


def _range(v: Any, field: str, lo: float, hi: float) -> list[float]:  # noqa: ANN401
    if not isinstance(v, list) or len(v) != 2:
        raise Invalid(field, "is a lowest and a highest value")
    a, b = (_number(x, field, lo, hi) for x in v)
    if a > b:
        raise Invalid(field, "has its lowest value above its highest")
    return [a, b]


def text(v: Any, field: str, longest: int, required: bool = True) -> str:  # noqa: ANN401
    """Trimmed text of at most longest characters."""
    if not isinstance(v, str) or len(v.strip()) > longest:
        raise Invalid(field, f"must be text of at most {longest} characters")
    if required and not v.strip():
        raise Invalid(field, "is required")
    return v.strip()


def _object(v: Any, field: str, keys: set[str]) -> dict[str, Any]:  # noqa: ANN401
    if not isinstance(v, dict):
        raise Invalid(field, "must be an object")
    unknown = set(v) - keys
    if unknown:
        raise Invalid(field, f"has unknown fields: {', '.join(sorted(unknown))}")
    return v


def volcano_doc(v: Any) -> dict[str, Any]:  # noqa: ANN401
    """A volcano's document, whole, with defaults where a value is left out."""
    v = _object(v, "settings", set(DEFAULTS))
    out = copy.deepcopy(DEFAULTS)
    if "levels" in v:
        raw = v["levels"]
        if not isinstance(raw, list) or not 1 <= len(raw) <= 4:
            raise Invalid("levels", "is a list of one to four loads")
        out["levels"] = [_number(x, "levels", 0.01, 10_000) for x in raw]
        if any(b <= a for a, b in zip(out["levels"], out["levels"][1:], strict=False)):
            raise Invalid("levels", "must rise from one to the next")
    if "half_km" in v:
        out["half_km"] = _number(v["half_km"], "half_km", 20, 150)
    if "members" in v:
        out["members"] = _whole(v["members"], "members", 10, 100)
    if "outlook" in v:
        o = _object(v["outlook"], "outlook", {"enabled", "days", "every_h"})
        if not isinstance(o.get("enabled", True), bool):
            raise Invalid("outlook.enabled", "must be true or false")
        out["outlook"] = {
            "enabled": o.get("enabled", True),
            "days": _whole(o.get("days", 3), "outlook.days", 1, 5),
            "every_h": _whole(o.get("every_h", 6), "outlook.every_h", 1, 24),
        }
    if "model" in v:
        m = _object(v["model"], "model", set(_MODEL))
        for k, x in m.items():
            out["model"][k] = _number(x, f"model.{k}", *_MODEL[k])
    if "places" in v:
        out["places"] = places(v["places"])
    return out


def places(v: Any) -> list[dict[str, Any]]:  # noqa: ANN401
    """The places a forecast is given for."""
    if not isinstance(v, list) or len(v) > MAX_PLACES:
        raise Invalid("places", f"is a list of at most {MAX_PLACES} places")
    out: list[dict[str, Any]] = []
    for i, raw in enumerate(v):
        at = f"places[{i}]"
        p = _object(raw, at, {"id", "name", "lat", "lon", "elevation_m"})
        pid = p.get("id")
        if not isinstance(pid, str) or not _ID.match(pid):
            raise Invalid(f"{at}.id", "must be lower-case letters, digits and hyphens")
        if any(x["id"] == pid for x in out):
            raise Invalid(f"{at}.id", "is used twice")
        z = p.get("elevation_m")
        out.append(
            {
                "id": pid,
                "name": text(p.get("name"), f"{at}.name", 80),
                "lat": _number(p.get("lat"), f"{at}.lat", -90, 90),
                "lon": _number(p.get("lon"), f"{at}.lon", -180, 180),
                "elevation_m": None if z is None else _number(z, f"{at}.elevation_m", -430, 9000),
            }
        )
    return out


def eruption(v: Any, vent_m: float) -> dict[str, Any]:  # noqa: ANN401
    """The eruption values of a scenario or a run."""
    v = _object(v, "eruption", {"column_m", "duration_h", "mass_kg", "grain"})
    column = _range(v.get("column_m"), "eruption.column_m", 0, MAX_COLUMN_M)
    if column[0] < vent_m + 200:
        raise Invalid("eruption.column_m", f"must be at least 200 m above the summit ({vent_m:.0f} m)")
    g = _object(v.get("grain") or {}, "eruption.grain", {"median_phi", "sigma_phi"})
    mass = v.get("mass_kg")
    return {
        "column_m": column,
        "duration_h": _range(v.get("duration_h"), "eruption.duration_h", 0.05, 48),
        "mass_kg": None if mass is None else _range(mass, "eruption.mass_kg", 1e5, 1e15),
        "grain": {
            "median_phi": _number(g.get("median_phi", 1.0), "eruption.grain.median_phi", -4, 7),
            "sigma_phi": _number(g.get("sigma_phi", 2.0), "eruption.grain.sigma_phi", 0.3, 4),
        },
    }


def digest(*parts: Any) -> str:  # noqa: ANN401
    """A short stable hash of JSON-able parts."""
    return hashlib.sha256(json.dumps(parts, sort_keys=True, default=str).encode()).hexdigest()[:16]
