"""What is thrown up: the erupted mass from the column's height and duration, how long grains take to fall, and the
variations a run tries."""

from __future__ import annotations

import math
import random
from dataclasses import dataclass
from typing import Any

DENSE_ROCK_KG_M3 = 2500.0
AIR_DENSITY, AIR_VISCOSITY, GRAVITY = 1.293, 1.8325e-5, 9.81
SEGMENT_H = 3.0
MAX_SEGMENTS = 4


def mass_rate_kg_s(column_above_vent_m: float) -> float:
    """Mastin et al. (2009): height in km = 2.00 (volume rate in m³/s of dense rock)^0.241."""
    return float((max(column_above_vent_m, 1.0) / 1000 / 2.0) ** (1 / 0.241) * DENSE_ROCK_KG_M3)


def estimate_mass_kg(column_above_vent_m: float, duration_h: float) -> float:
    """The mass erupted at that height for that long."""
    return mass_rate_kg_s(column_above_vent_m) * duration_h * 3600


def grain_density(phi: float, lithic: float, pumice: float) -> float:
    """Tephra2's: pumice up to phi -1, lithic from phi 7, linear between."""
    f = min(1.0, max(0.0, (phi + 1) / 8))
    return pumice + (lithic - pumice) * f


def fall_time_s(phi: float, top_m: float, ground_m: float, lithic: float, pumice: float) -> float:
    """How long a grain of that size falls from top_m to the ground: Tephra2's settling speeds, layer by layer."""
    d, rho = 0.001 * 2.0**-phi, grain_density(phi, lithic, pumice)
    total, z = 0.0, top_m
    while z > ground_m:
        dz = min(250.0, z - ground_m)
        air = AIR_DENSITY * math.exp(-z / 8200)
        v = rho * GRAVITY * d * d / (18 * AIR_VISCOSITY)
        if d * air * v / AIR_VISCOSITY >= 6:
            v = d * (4 * GRAVITY**2 * rho**2 / (225 * AIR_VISCOSITY * air)) ** (1 / 3)
            if d * air * v / AIR_VISCOSITY >= 500:
                v = math.sqrt(3.1 * rho * GRAVITY * d / air)
        total += dz / v
        z -= dz
    return total


@dataclass(frozen=True)
class Member:
    """One variation: the column's top above sea level, how long it lasts, its mass, and when it starts after the
    run's start."""

    column_m: float
    duration_h: float
    mass_kg: float
    offset_h: float

    def segments(self) -> list[tuple[float, float]]:
        """(hours after the run's start, share of the mass): a long eruption meets the wind of several hours."""
        n = min(MAX_SEGMENTS, max(1, math.ceil(self.duration_h / SEGMENT_H)))
        return [(self.offset_h + self.duration_h * (i + 0.5) / n, 1 / n) for i in range(n)]


def _spread(r: random.Random, n: int) -> list[float]:
    """n values over 0 to 1, one in each n-th of it, in random order."""
    v = [(i + r.random()) / n for i in range(n)]
    keys = [r.random() for _ in v]
    return [x for _, x in sorted(zip(keys, v, strict=True))]


def _normal(p: float) -> float:
    from statistics import NormalDist

    return NormalDist().inv_cdf(min(max(p, 1e-6), 1 - 1e-6))


def members(eruption: dict[str, Any], vent_m: float, window_h: float, spread: float, n: int, seed: int) -> list[Member]:
    """The run's variations; the same seed gives the same ones."""
    r = random.Random(seed)
    h, d, m, o = (_spread(r, n) for _ in range(4))
    (h0, h1), (d0, d1) = eruption["column_m"], eruption["duration_h"]
    mass = eruption.get("mass_kg")
    out = []
    for i in range(n):
        column = h0 + (h1 - h0) * h[i]
        duration = d0 * (d1 / d0) ** d[i]
        if mass:
            kg = mass[0] * (mass[1] / mass[0]) ** m[i]
        else:
            kg = estimate_mass_kg(column - vent_m, duration) * 10 ** (spread * _normal(m[i]))
        out.append(Member(column, duration, kg, window_h * o[i]))
    return out
