"""Running Tephra2 (GPL-3) as a separate program: its files, its output and what can go wrong."""

from __future__ import annotations

import math
import os
import shutil
import subprocess
import tempfile
from collections.abc import Sequence
from dataclasses import dataclass
from pathlib import Path
from typing import Any

import numpy as np

from .geo import Array

COLUMN_STEPS = 50
COARSEST_PHI, FINEST_PHI = -5.0, 8.0
SIZES = 26
TIMEOUT_S = 180.0


class ToolError(Exception):
    """Tephra2 is missing or did not finish."""


@dataclass(frozen=True)
class Program:
    """The built program and its version."""

    path: Path
    version: str

    @staticmethod
    def find() -> Program:
        """In $ASHFALL_TOOLS (scripts/tools/build-tephra2.sh), else on PATH."""
        base = os.environ.get("ASHFALL_TOOLS", "")
        p = Path(base) / "tephra2" if base else Path(shutil.which("tephra2") or "")
        if not p.is_file() or not os.access(p, os.X_OK):
            raise ToolError("Tephra2 not found (set ASHFALL_TOOLS to the directory build-tephra2.sh made)")
        stamp = p.parent / "VERSION"
        return Program(p.resolve(), stamp.read_text().strip() if stamp.is_file() else "Tephra2")


def config(vent_m: float, column_m: float, mass_kg: float, grain: dict[str, float], model: dict[str, float]) -> str:
    """The configuration file; the vent is the origin of the points."""
    rows = {
        "VENT_EASTING": "0",
        "VENT_NORTHING": "0",
        "VENT_ELEVATION": f"{max(vent_m, 1):.0f}",
        "PLUME_HEIGHT": f"{column_m:.0f}",
        "PLUME_MODEL": "2",
        "ALPHA": f"{model['alpha']:g}",
        "BETA": f"{model['beta']:g}",
        "ERUPTION_MASS": f"{mass_kg:.6e}",
        "MAX_GRAINSIZE": f"{COARSEST_PHI:g}",
        "MIN_GRAINSIZE": f"{FINEST_PHI:g}",
        "MEDIAN_GRAINSIZE": f"{grain['median_phi']:g}",
        "STD_GRAINSIZE": f"{grain['sigma_phi']:g}",
        "EDDY_CONST": f"{model['eddy_m2s']:g}",
        "DIFFUSION_COEFFICIENT": f"{model['diffusion_m2s']:g}",
        "FALL_TIME_THRESHOLD": f"{model['fall_time_s']:g}",
        "LITHIC_DENSITY": f"{model['lithic_kgm3']:g}",
        "PUMICE_DENSITY": f"{model['pumice_kgm3']:g}",
        "COL_STEPS": str(COLUMN_STEPS),
        "PART_STEPS": str(SIZES),
    }
    return "".join(f"{k} {v}\n" for k, v in rows.items())


def points(e: Array, n: Array, z: Array) -> str:
    """The points file."""
    return "".join(f"{a:.0f} {b:.0f} {c:.0f}\n" for a, b, c in zip(e, n, z, strict=True))


def run(program: Program, conf: str, pts: str, wind: str, count: int, sized: int) -> tuple[Array, list[list[float]]]:
    """The load (kg/m²) at every point, and the percentage per grain size at the last sized points. Each run has its own
    directory, since the program writes files with fixed names."""
    with tempfile.TemporaryDirectory(prefix="ashfall-") as d:
        for name, body in (("conf", conf), ("points", pts), ("wind", wind)):
            Path(d, name).write_text(body)
        try:
            p = subprocess.run(
                [str(program.path), "conf", "points", "wind"],
                cwd=d,
                capture_output=True,
                text=True,
                timeout=TIMEOUT_S,
                check=False,
            )
        except (OSError, subprocess.TimeoutExpired) as e:
            raise ToolError(f"Tephra2 did not finish: {type(e).__name__}") from e
    lines = [ln for ln in p.stdout.splitlines() if ln and not ln.startswith("#")]
    if p.returncode != 0 or len(lines) != count:
        last = (p.stderr.strip().splitlines() or [""])[-1][:200]
        raise ToolError(f"Tephra2 stopped with {p.returncode} after {len(lines)} of {count} points: {last}")
    load = np.array([_number(ln.split(None, 4)[3]) for ln in lines], dtype=np.float64)
    sizes = [[_number(x) for x in ln.split()[4 : 4 + SIZES]] for ln in lines[count - sized :]] if sized else []
    return load, sizes


def _number(s: str) -> float:
    v = float(s)
    return v if math.isfinite(v) and v > 0 else 0.0


def size_phi(i: int) -> float:
    """The coarse edge of a grain size class, which is the size the program computes it for."""
    return COARSEST_PHI + (FINEST_PHI - COARSEST_PHI) / SIZES * i


def coarse_phi(percent: Sequence[float], share: float = 5.0) -> float | None:
    """The size that the coarsest share of a deposit (percent) reaches down to; None without a deposit."""
    total, seen = sum(percent), 0.0
    if total <= 0:
        return None
    for i, p in enumerate(percent):
        seen += p
        if seen >= share * total / 100:
            return size_phi(i)
    return None


def describe(model: dict[str, Any]) -> dict[str, Any]:
    """The fixed numerical settings, kept with each run."""
    return {**model, "column_steps": COLUMN_STEPS, "grain_sizes": SIZES}
