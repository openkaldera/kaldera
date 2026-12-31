"""One run: from its inputs alone, the chance of each load on a grid and at each place. The inputs hold everything the
result depends on (wind, ground, values, seed), so a run can be repeated exactly."""

from __future__ import annotations

import math
import time
from collections.abc import Callable
from concurrent.futures import ThreadPoolExecutor
from dataclasses import dataclass
from datetime import datetime, timedelta
from typing import Any

import numpy as np

from . import tephra2, wind
from .eruption import Member, fall_time_s, members
from .geo import Array, bearing, grid, to_local

SIDE = 65


class RunError(Exception):
    """The run has no answer; the message says why."""


@dataclass(frozen=True)
class Outcome:
    """What a run produced."""

    result: dict[str, Any]
    places: list[dict[str, Any]]
    version: str
    seconds: float


def hours_needed(eruption: dict[str, Any], start: datetime, window_h: float) -> tuple[datetime, datetime]:
    """The first and last time whose wind a run can ask for."""
    return start, start + timedelta(hours=window_h + float(eruption["duration_h"][1]))


def _three(v: float) -> float:
    return float(f"{v:.3g}")


def compute(program: tephra2.Program, inputs: dict[str, Any], workers: int, touch: Callable[[], None]) -> Outcome:
    """Run every variation and count how often each load is passed."""
    t0 = time.monotonic()
    vent, model, places = inputs["vent"], inputs["model"], inputs["places"]
    start = datetime.fromisoformat(inputs["start"].replace("Z", "+00:00"))
    hours: dict[str, list[list[float]]] = inputs["wind"]["hours"]
    side, half_km = int(inputs["side"]), float(inputs["half_km"])
    e, n = grid(half_km, side)
    local = [to_local(p["lat"], p["lon"], vent["lat"], vent["lon"]) for p in places]
    all_e = np.concatenate([e, [x for x, _ in local]])
    all_n = np.concatenate([n, [y for _, y in local]])
    all_z = np.concatenate([np.asarray(inputs["ground"]["elevation_m"], float), [p["elevation_m"] for p in places]])
    pts = tephra2.points(all_e, all_n, all_z)
    team = members(
        inputs["eruption"],
        vent["elevation_m"],
        inputs["window_h"],
        model["mass_spread"],
        inputs["members"],
        inputs["seed"],
    )

    def levels(at: datetime) -> list[list[float]]:
        got = hours.get(wind.hour_key(at))
        if not got:
            raise RunError(f"no wind for {wind.hour_key(at)}")
        return got

    def one(m: Member) -> tuple[Array, list[float]]:
        load = np.zeros(all_e.size)
        first = [math.inf] * len(places)
        for after, share in m.segments():
            conf = tephra2.config(
                vent["elevation_m"], m.column_m, m.mass_kg * share, inputs["eruption"]["grain"], model
            )
            w = wind.text(wind.profile(levels(start + timedelta(hours=after)), m.column_m))
            got, sizes = tephra2.run(program, conf, pts, w, all_e.size, len(places))
            load += got
            begins = (after - m.offset_h - m.duration_h * share / 2) * 60
            for i, s in enumerate(sizes):
                phi = tephra2.coarse_phi(s) if got[e.size + i] >= trace else None
                if phi is not None:
                    fall = fall_time_s(phi, m.column_m, all_z[e.size + i], model["lithic_kgm3"], model["pumice_kgm3"])
                    first[i] = min(first[i], begins + fall / 60)
        touch()
        return load, first

    limits = [float(x) for x in inputs["levels"]]
    trace = limits[0] / 10
    try:
        with ThreadPoolExecutor(max(1, workers)) as pool:
            done = list(pool.map(one, team))
    except tephra2.ToolError as err:
        raise RunError(str(err)) from err
    loads = np.stack([d[0] for d in done])
    chance = np.stack([(loads >= x).mean(axis=0) for x in limits]) * 100
    p10, p50, p90 = np.percentile(loads, [10, 50, 90], axis=0)
    out = []
    for i, p in enumerate(places):
        k = e.size + i
        arrivals = sorted(d[1][i] for d in done if math.isfinite(d[1][i]))
        x, y = local[i]
        out.append(
            {
                **p,
                "distance_km": round(math.hypot(x, y) / 1000, 1),
                "direction_deg": round(bearing(x, y)),
                "chance": [round(float(c[k])) for c in chance],
                "load_p10": _three(p10[k]),
                "load_p50": _three(p50[k]),
                "load_p90": _three(p90[k]),
                "arrival_min": round(arrivals[len(arrivals) // 2]) if len(arrivals) * 10 >= len(team) else None,
            }
        )
    mass = sorted(m.mass_kg for m in team)
    result = {
        "half_km": half_km,
        "side": side,
        "chance": [[round(float(v)) for v in c[: e.size]] for c in chance],
        "load_p50": [_three(v) for v in p50[: e.size]],
        "mass_kg": {
            "estimated": not inputs["eruption"].get("mass_kg"),
            "low": _three(mass[len(mass) // 10]),
            "middle": _three(mass[len(mass) // 2]),
            "high": _three(mass[-1 - len(mass) // 10]),
        },
    }
    return Outcome(result, out, program.version, round(time.monotonic() - t0, 1))
