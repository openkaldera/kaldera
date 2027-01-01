"""Made-up ground: a cone with one straight valley to the south."""

from __future__ import annotations

import numpy as np

from terrain.geo import Grid


def cone(half: float = 6000, step: float = 40, top: float = 2000, slope: float = 0.25, depth: float = 60) -> Grid:
    side = int(2 * half / step) + 1
    axis = np.linspace(-half, half, side)
    e, n = np.meshgrid(axis, axis)
    z = top - slope * np.hypot(e, n)
    z -= np.where(n < 0, depth * np.exp(-((e / 120) ** 2)) * np.minimum(1, -n / 800), 0)
    return Grid(-half, -half, step, z)


def gully(g: Grid) -> list[tuple[float, float]]:
    """The valley's floor from near the top to the southern edge."""
    return [(0.0, -float(d)) for d in range(200, int(-g.n0), 200)]
