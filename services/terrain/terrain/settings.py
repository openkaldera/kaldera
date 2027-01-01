"""What people set: a volcano's document (the flow model, the dome's outline, places) and a scenario's flow."""

from __future__ import annotations

import copy
import hashlib
import json
import math
import re
from typing import Any

DEFAULTS: dict[str, Any] = {
    "flow": {
        "half_km": 12.0,
        "members": 50,
        "terrain_error_m": 5.0,
        "spread": 0.35,
        "pyroclastic": {"section": 0.05, "planimetric": 35.0, "speed_ms": [10.0, 40.0]},
        "lahar": {"section": 0.05, "planimetric": 200.0, "speed_ms": [3.0, 12.0]},
    },
    "dome": {"outline": [], "margin_m": 30.0, "alike_m": 20.0, "reference": ""},
    "places": [],
}
KINDS = ("pyroclastic", "lahar")
METHODS = ("drone", "lidar", "aircraft", "satellite", "ground", "other")
MAX_PLACES, MAX_OUTLINE = 500, 200
_ID = re.compile(r"^[a-z0-9][a-z0-9-]{0,63}$")


class Invalid(Exception):
    """A value that cannot be used; field names it."""

    def __init__(self, field: str, message: str) -> None:
        super().__init__(f"{field} {message}")
        self.field = field


def number(v: Any, field: str, lo: float, hi: float) -> float:  # noqa: ANN401
    """A finite number between lo and hi."""
    if isinstance(v, bool) or not isinstance(v, (int, float)) or not math.isfinite(v):
        raise Invalid(field, "must be a number")
    if not lo <= v <= hi:
        raise Invalid(field, f"must be between {lo:g} and {hi:g}")
    return float(v)


def _whole(v: Any, field: str, lo: int, hi: int) -> int:  # noqa: ANN401
    n = number(v, field, lo, hi)
    if n != int(n):
        raise Invalid(field, "must be a whole number")
    return int(n)


def _range(v: Any, field: str, lo: float, hi: float) -> list[float]:  # noqa: ANN401
    if not isinstance(v, list) or len(v) != 2:
        raise Invalid(field, "is a lowest and a highest value")
    a, b = (number(x, field, lo, hi) for x in v)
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
    f = _object(v.get("flow") or {}, "flow", set(DEFAULTS["flow"]))
    for k, lo, hi in (("half_km", 2.0, 30.0), ("terrain_error_m", 0.0, 50.0), ("spread", 0.0, 1.0)):
        if k in f:
            out["flow"][k] = number(f[k], f"flow.{k}", lo, hi)
    if "members" in f:
        out["flow"]["members"] = _whole(f["members"], "flow.members", 10, 200)
    for kind in KINDS:
        m = _object(f.get(kind) or {}, f"flow.{kind}", {"section", "planimetric", "speed_ms"})
        for k, lo, hi in (("section", 0.005, 1.0), ("planimetric", 1.0, 1000.0)):
            if k in m:
                out["flow"][kind][k] = number(m[k], f"flow.{kind}.{k}", lo, hi)
        if "speed_ms" in m:
            out["flow"][kind]["speed_ms"] = _range(m["speed_ms"], f"flow.{kind}.speed_ms", 0.5, 200)
    d = _object(v.get("dome") or {}, "dome", set(DEFAULTS["dome"]))
    for k, lo, hi in (("margin_m", 0, 500), ("alike_m", 1, 500)):
        if k in d:
            out["dome"][k] = number(d[k], f"dome.{k}", lo, hi)
    if "outline" in d:
        out["dome"]["outline"] = _outline(d["outline"])
    if "reference" in d:
        out["dome"]["reference"] = text(d["reference"], "dome.reference", 64, required=False)
    if "places" in v:
        out["places"] = places(v["places"])
    return out


def _outline(v: Any) -> list[list[float]]:  # noqa: ANN401
    at = "dome.outline"
    if not isinstance(v, list) or len(v) > MAX_OUTLINE or 0 < len(v) < 3:
        raise Invalid(at, f"is a list of 3 to {MAX_OUTLINE} corners, or empty")
    out = []
    for p in v:
        if not isinstance(p, list) or len(p) != 2:
            raise Invalid(at, "has a corner that is not a longitude and a latitude")
        out.append([number(p[0], at, -180, 180), number(p[1], at, -90, 90)])
    return out


def places(v: Any) -> list[dict[str, Any]]:  # noqa: ANN401
    """The places a run answers for, besides those of the lahar service."""
    if not isinstance(v, list) or len(v) > MAX_PLACES:
        raise Invalid("places", f"is a list of at most {MAX_PLACES} places")
    out: list[dict[str, Any]] = []
    for i, raw in enumerate(v):
        at = f"places[{i}]"
        p = _object(raw, at, {"id", "name", "lat", "lon", "population"})
        pid = p.get("id")
        if not isinstance(pid, str) or not _ID.match(pid):
            raise Invalid(f"{at}.id", "must be lower-case letters, digits and hyphens")
        if any(x["id"] == pid for x in out):
            raise Invalid(f"{at}.id", "is used twice")
        people = p.get("population")
        out.append(
            {
                "id": pid,
                "name": text(p.get("name"), f"{at}.name", 80),
                "lat": number(p.get("lat"), f"{at}.lat", -90, 90),
                "lon": number(p.get("lon"), f"{at}.lon", -180, 180),
                "population": None if people is None else _whole(people, f"{at}.population", 0, 100_000_000),
            }
        )
    return out


def flow(v: Any) -> dict[str, Any]:  # noqa: ANN401
    """The flow of a scenario."""
    v = _object(v, "flow", {"kind", "volume_m3", "start", "surge"})
    kind = v.get("kind")
    if kind not in KINDS:
        raise Invalid("flow.kind", "is pyroclastic or lahar")
    s = _object(
        v.get("start"), "flow.start", {"type", "azimuth_deg", "spread_deg", "distance_m", "river", "distance_km"}
    )
    start: dict[str, Any]
    if s.get("type") == "sector":
        start = {
            "type": "sector",
            "azimuth_deg": number(s.get("azimuth_deg"), "flow.start.azimuth_deg", 0, 360) % 360,
            "spread_deg": number(s.get("spread_deg"), "flow.start.spread_deg", 0, 180),
            "distance_m": number(s.get("distance_m"), "flow.start.distance_m", 0, 20_000),
        }
    elif s.get("type") == "river":
        start = {
            "type": "river",
            "river": text(s.get("river"), "flow.start.river", 64),
            "distance_km": number(s.get("distance_km"), "flow.start.distance_km", 0, 30),
        }
    else:
        raise Invalid("flow.start.type", "is sector or river")
    surge = v.get("surge")
    if surge is not None and kind != "pyroclastic":
        raise Invalid("flow.surge", "belongs to pyroclastic flows")
    return {
        "kind": kind,
        "volume_m3": _range(v.get("volume_m3"), "flow.volume_m3", 1e3, 1e10),
        "start": start,
        "surge": None if surge is None else _range(surge, "flow.surge", 0.05, 1.5),
    }


def digest(*parts: Any) -> str:  # noqa: ANN401
    """A short stable hash of JSON-able parts."""
    return hashlib.sha256(json.dumps(parts, sort_keys=True, default=str).encode()).hexdigest()[:16]


def flow_settings(doc: dict[str, Any]) -> str:
    """A mark of the settings a run depends on: it stays when only the dome's change."""
    return digest(doc["flow"], doc["places"])
