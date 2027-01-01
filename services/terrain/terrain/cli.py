"""Command line: serve (the API and the worker), migrate, import an elevation map from a shell, or make the
demonstration's terrain.

Environment:
  TERRAIN_ADDR           listen address (default :8131)
  TERRAIN_DATABASE_URL   Postgres; TERRAIN_STORE=memory keeps everything in memory instead (tests, trials)
  TERRAIN_MIGRATE        auto (migrate at start, development) or check (refuse to start while pending)
  TERRAIN_OBJECTS=memory keeps maps in memory (trials); otherwise S3_ENDPOINT, S3_BUCKET (default terrain),
                         S3_ACCESS_KEY, S3_SECRET_KEY or S3_SECRET_KEY_FILE, S3_REGION, S3_TLS, S3_CA_FILE
  TERRAIN_MAX_UPLOAD_MB  largest elevation map (512)
  TERRAIN_IAM_URL        IAM, which decides every caller's permissions (default http://localhost:8091)
  TERRAIN_REGISTRY_URL   the registry: volcanoes (default http://localhost:8082)
  TERRAIN_TWIN_URL       the twin, for the ground's heights where no map was uploaded
  TERRAIN_LAHAR_URL      the lahar service, for rivers and the places along them
  TERRAIN_SEED           sample settings, scenarios and surveys written when the store holds none (refused in
                         production)
  KALDERA_TOKEN          the service's own token (service:terrain, viewer of the platform)
  LEADER_LEASE, POD_NAME leader election among replicas (kaldera.lease): only the leader compares surveys; every
                         replica works the queue
  SHUTDOWN_DRAIN_DELAY   seconds unready before stopping (default 5); LOG_FORMAT=text, LOG_LEVEL
  KALDERA_ENV=production refuses development credentials
"""

from __future__ import annotations

import argparse
import json
import logging
import os
import signal
import threading
import time
from datetime import datetime, timezone
from pathlib import Path

from kaldera.service.authz import Authorizer
from kaldera.service.http import Readiness, serve
from kaldera.service.process import env, refuse_dev_credentials, refuse_start, setup_logging

from .objstore import MemoryObjects, ObjectError, Objects, S3Objects
from .sources import Platform, SourceError
from .store import Conflict, MemoryStore, PgStore, Store

LOG = logging.getLogger("terrain")


def open_store() -> Store:
    """Postgres (migrated or checked), or memory when asked."""
    if env("TERRAIN_STORE") == "memory":
        return MemoryStore()
    url = env("TERRAIN_DATABASE_URL")
    if not url:
        refuse_start("terrain", "TERRAIN_DATABASE_URL is required (or TERRAIN_STORE=memory)")
    from .migrate import MIGRATIONS

    MIGRATIONS.prepare(url, auto=env("TERRAIN_MIGRATE", "auto") == "auto")
    return PgStore(url)


def open_objects() -> Objects:
    """The object store for elevation maps."""
    if env("TERRAIN_OBJECTS") == "memory":
        return MemoryObjects()
    try:
        return S3Objects.from_env("terrain")
    except (ObjectError, OSError) as e:
        refuse_start("terrain", str(e))


def _platform() -> Platform:
    if not env("KALDERA_TOKEN"):
        refuse_start("terrain", "KALDERA_TOKEN is required")
    return Platform(
        env("KALDERA_TOKEN"),
        env("TERRAIN_REGISTRY_URL", "http://localhost:8082"),
        env("TERRAIN_TWIN_URL"),
        env("TERRAIN_LAHAR_URL"),
    )


def cmd_serve(_: argparse.Namespace) -> None:
    """Serve until SIGTERM."""
    from kaldera.lease import from_env

    from .api import Api
    from .worker import Worker

    refuse_dev_credentials("terrain")
    sample = env("TERRAIN_SEED")
    if sample and env("KALDERA_ENV") == "production":
        refuse_start("terrain", "TERRAIN_SEED is refused in production")
    source, store, objects = _platform(), open_store(), open_objects()
    work, maps = threading.Event(), threading.Event()

    def wake() -> None:
        work.set()
        maps.set()

    api = Api(store, objects, source, wake=wake)
    authz = Authorizer(env("TERRAIN_IAM_URL", "http://localhost:8091"))

    def db_ok() -> bool:
        store.ping()
        return True

    ready = Readiness({"database": db_ok, "iam": authz.ready, "objects": objects.ready})
    addr = env("TERRAIN_ADDR", ":8131")
    srv = serve(addr, api, authz, ready, int(float(env("TERRAIN_MAX_UPLOAD_MB", "512")) * (1 << 20)))
    LOG.info("listening", extra={"addr": addr})
    leader = from_env().start()
    stop = threading.Event()
    worker = Worker(store, objects, source)

    def working() -> None:
        while not stop.is_set():
            try:
                worker.drain(stop)
            except Exception:
                LOG.exception("worker failed")
            work.wait(10)
            work.clear()

    def comparing() -> None:
        seeded = not sample
        while not stop.is_set():
            try:
                if not seeded:
                    from .samples import seed

                    seed(store, objects, source.volcanoes(), Path(sample), datetime.now(timezone.utc))
                    seeded = True
                    work.set()
                if leader.is_leader():
                    worker.compare(stop)
            except (SourceError, ObjectError) as e:
                LOG.warning("surveys not compared: %s", e)
            except Exception:
                LOG.exception("comparing surveys failed")
            maps.wait(10 if seeded else 3)
            maps.clear()

    threading.Thread(target=working, name="worker", daemon=True).start()
    threading.Thread(target=comparing, name="surveys", daemon=True).start()
    done = threading.Event()

    def on_signal(signum: int, _frame: object) -> None:
        LOG.info("stopping", extra={"signal": signum})
        ready.stopping = True
        stop.set()
        wake()
        done.set()

    signal.signal(signal.SIGTERM, on_signal)
    signal.signal(signal.SIGINT, on_signal)
    done.wait()
    time.sleep(float(env("SHUTDOWN_DRAIN_DELAY", "5")))
    srv.shutdown()
    LOG.info("stopped")


def cmd_migrate(_: argparse.Namespace) -> None:
    """Apply pending migrations."""
    os.environ["TERRAIN_MIGRATE"] = "auto"
    open_store()


def cmd_import(a: argparse.Namespace) -> None:
    """Keep a GeoTIFF as an elevation map, printing its id."""
    from .maps import keep
    from .tiff import Unreadable

    path, now = Path(a.file), datetime.now(timezone.utc)
    at = datetime.fromisoformat(a.surveyed_at.replace("Z", "+00:00"))
    about = {
        "title": a.title or path.name,
        "surveyed_at": at if at.tzinfo else at.replace(tzinfo=timezone.utc),
        "method": a.method,
        "accuracy_m": a.accuracy,
        "note": a.note,
    }
    v = _platform().volcanoes().get(a.volcano)
    if v is None:
        raise SystemExit(f"terrain: no volcano {a.volcano} with a position in the registry")
    try:
        s = keep(open_store(), open_objects(), v, a.kind, path.name, path.read_bytes(), about, "cli", now)
    except Unreadable as e:
        raise SystemExit(f"terrain: {path.name}: {e}") from e
    except Conflict as e:
        raise SystemExit(f"terrain: {path.name}: uploaded before") from e
    print(json.dumps({"id": s.id, "step_m": s.frame["step_m"]}))


def cmd_sample_tiles(a: argparse.Namespace) -> None:
    """Write made-up elevation tiles around a summit for the twin (TWIN_DEM_DIR)."""
    from .samples import tiles

    doc = json.loads(Path(a.sample).read_text())["volcanoes"][a.volcano]
    print(json.dumps({"tiles": tiles(Path(a.out), a.lat, a.lon, doc)}))


def main() -> None:
    """Parse the command and run it."""
    from .settings import METHODS

    setup_logging("terrain")
    p = argparse.ArgumentParser(prog="terrain")
    sub = p.add_subparsers(dest="cmd")
    sub.add_parser("serve")
    sub.add_parser("migrate")
    i = sub.add_parser("import")
    i.add_argument("file")
    i.add_argument("--volcano", required=True)
    i.add_argument("--kind", choices=("ground", "dome"), required=True)
    i.add_argument("--surveyed-at", required=True)
    i.add_argument("--accuracy", type=float, required=True, help="height accuracy in metres")
    i.add_argument("--method", choices=METHODS, default="drone")
    i.add_argument("--title", default="")
    i.add_argument("--note", default="")
    s = sub.add_parser("sample-tiles")
    s.add_argument("--sample", required=True)
    s.add_argument("--volcano", required=True)
    s.add_argument("--lat", type=float, required=True)
    s.add_argument("--lon", type=float, required=True)
    s.add_argument("--out", required=True)
    a = p.parse_args()
    {"serve": cmd_serve, "migrate": cmd_migrate, "import": cmd_import, "sample-tiles": cmd_sample_tiles}.get(
        a.cmd or "serve", cmd_serve
    )(a)
