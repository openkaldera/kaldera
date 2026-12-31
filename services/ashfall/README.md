# ashfall

Ash fall forecasts over HTTP (contracts/openapi/ashfall.yaml, port 8130): the chance of each ash load on a grid and at
each place, from many Tephra2 runs over the weather service's forecast wind. People start one for an eruption; the leader
queues one per approved scenario and six hours when a new wind forecast arrives. Guide:
[docs/measurements/ashfall.md](../../docs/measurements/ashfall.md).

```sh
make tephra2      # once, from the repository's root: the model into bin/tephra2
app.py serve      # the API, the worker and the outlook (default)
app.py migrate    # apply database migrations
```

| Module | What it does |
|---|---|
| `wind.py` | The wind over the summit as Tephra2 reads it: where it blows to, resampled as a vector |
| `eruption.py` | Mass from height and duration, grain fall times, the variations of a run |
| `geo.py` | Metres east and north of the summit, and ground heights |
| `tephra2.py` | Running the program in its own folder and reading its output |
| `forecast.py` | One run, from its stored inputs alone |
| `prepare.py`, `sources.py` | Reading and keeping every input before a run is queued |
| `worker.py`, `cli.py` | The queue, the outlook (leader only), the command line and its environment |
| `settings.py`, `api.py` | What people set and its limits, the routes and rules |
| `store.py`, `migrate.py`, `migrations/` | Postgres (and an in-memory store for tests) |

Tests: `pytest tests`. Those that run the model need `make tephra2`; the store's need `TEST_POSTGRES_URL`.

Tephra2 is GPL-3.0 and runs as a separate, unmodified program built by `scripts/tools/build-tephra2.sh`.
