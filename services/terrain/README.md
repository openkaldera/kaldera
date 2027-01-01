# terrain

Flow paths and dome growth over HTTP (contracts/openapi/terrain.yaml, port 8131). A scenario says how large a pyroclastic
flow or lahar is and where it starts; its run tries it many times over the elevation map and gives the chance that it
reaches each spot, place and river. Elevation surveys of a dome, such as a drone's, give its volume and rate of growth.
Guides: [docs/measurements/flow-paths.md](../../docs/measurements/flow-paths.md) and
[docs/measurements/dome-growth.md](../../docs/measurements/dome-growth.md).

```sh
app.py serve          # the API, the worker and the comparisons (default)
app.py migrate        # apply database migrations
app.py import --volcano v1 --kind dome --surveyed-at 2026-11-01T02:00:00Z --accuracy 0.1 dome.tif
                      # keep a survey without the console; see --help
app.py sample-tiles   # made-up elevation tiles for the demo
```

| Module | What it does |
|---|---|
| `flow.py` | One run, from its stored inputs alone: the way down, the ground covered, the ash cloud |
| `volume.py`, `growth.py` | The change between two surveys with its ±, and which surveys are compared |
| `tiff.py`, `geo.py` | GeoTIFF files in degrees or a UTM zone, the volcano's own frame and grids in it |
| `maps.py`, `objstore.py` | Keeping an uploaded map: its record in Postgres, its heights and file in the object store |
| `prepare.py`, `sources.py` | Reading and keeping every input before a run is computed |
| `worker.py`, `cli.py` | The queue, the comparisons, the command line and its environment |
| `settings.py`, `api.py` | What people set and its limits, the routes and rules |
| `store.py`, `migrate.py`, `migrations/` | Postgres (and an in-memory store for tests) |
| `samples.py` | The demo's made-up volcano |

Tests: `pytest tests`; those of the store need `TEST_POSTGRES_URL`.
