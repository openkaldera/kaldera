"""Three made-up drone surveys of a dome for scripts/e2e/terrain.sh: no dome, then 20 m, then 50 m high."""

import json
import math
import sys
from pathlib import Path

import numpy as np
from terrain import tiff
from terrain.geo import to_geo

RADIUS, HALF = 60, 250
out, lat, lon = Path(sys.argv[1]), float(sys.argv[2]), float(sys.argv[3])
zone, south = int((lon + 180) // 6) + 1, lat < 0
e0, n0 = (float(x) for x in tiff.to_utm(lat, lon, zone, south))
axis = np.arange(-HALF, HALF) + 0.5
e, n = np.meshgrid(axis, -axis)
for i, height in enumerate((0, 20, 50), 1):
    z = 1900 + 12 * np.sin(e / 31) * np.cos(n / 43) + 0.2 * e + height * np.maximum(0, 1 - (np.hypot(e, n) / RADIUS) ** 2)
    z += np.random.default_rng(i).normal(0, 0.05, z.shape)
    (out / f"dome{i}.tif").write_bytes(tiff.write(z, e0 - HALF, n0 + HALF, 1.0, 1.0, (32700 if south else 32600) + zone))
ring = [(-80, -80), (80, -80), (80, 80), (-80, 80)]
(out / "ring.json").write_text(json.dumps([[float(x) for x in reversed(to_geo(a, b, lat, lon))] for a, b in ring]))
(out / "volume").write_text(str(round(math.pi * RADIUS**2 * 50 / 2)))
