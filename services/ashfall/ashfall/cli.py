"""Command line: serve (the API, the worker and the outlook) or migrate.

Environment:
  ASHFALL_ADDR           listen address (default :8130)
  ASHFALL_DATABASE_URL   Postgres; ASHFALL_STORE=memory keeps everything in memory instead (tests, trials)
  ASHFALL_MIGRATE        auto (migrate at start, development) or check (refuse to start while pending)
  ASHFALL_IAM_URL        IAM, which decides every caller's permissions (default http://localhost:8091)
  ASHFALL_WEATHER_URL    the weather service: volcanoes and wind (default http://localhost:8129)
  ASHFALL_TWIN_URL       the twin, for the ground's heights; without it the ground is at sea level
  ASHFALL_TOOLS          the directory scripts/tools/build-tephra2.sh made (default: tephra2 on PATH)
  ASHFALL_WORKERS        variations run at a time (default 2)
  ASHFALL_SEED           sample settings and scenarios written when the store holds none (refused in production)
  KALDERA_TOKEN          the service's own token (service:ashfall, viewer of the platform)
  LEADER_LEASE, POD_NAME leader election among replicas (kaldera.lease): only the leader queues the outlook; every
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
from kaldera.service.ids import new_id
from kaldera.service.process import env, refuse_dev_credentials, refuse_start, setup_logging

from . import settings as cfg
from .store import MemoryStore, PgStore, Scenario, Settings, Store

LOG = logging.getLogger("ashfall")


def open_store() -> Store:
    """Postgres (migrated or checked), or memory when asked."""
    if env("ASHFALL_STORE") == "memory":
        return MemoryStore()
    url = env("ASHFALL_DATABASE_URL")
    if not url:
        refuse_start("ashfall", "ASHFALL_DATABASE_URL is required (or ASHFALL_STORE=memory)")
    from .migrate import MIGRATIONS

    MIGRATIONS.prepare(url, auto=env("ASHFALL_MIGRATE", "auto") == "auto")
    return PgStore(url)


def seed(store: Store, path: Path) -> None:
    """The sample settings and approved scenarios of a file, when the store holds no scenario."""
    if store.scenarios():
        return
    now, by = datetime.now(timezone.utc), "sample"
    for vid, v in json.loads(path.read_text())["volcanoes"].items():
        if store.settings(vid).version == 0:
            store.put_settings(Settings(vid, 1, cfg.volcano_doc(v["settings"]), by, now))
        for s in v["scenarios"]:
            store.add_scenario(
                Scenario(
                    new_id("as"),
                    vid,
                    2,
                    "approved",
                    s["title"],
                    s["reason"],
                    cfg.eruption(s["eruption"], 0),
                    by,
                    now,
                    by,
                    now,
                    by,
                    now,
                )
            )
    LOG.info("sample scenarios written", extra={"file": str(path)})


def cmd_serve(_: argparse.Namespace) -> None:
    """Serve until SIGTERM."""
    from kaldera.lease import from_env

    from .api import Api
    from .prepare import Outlook
    from .sources import Platform, SourceError
    from .tephra2 import Program, ToolError
    from .worker import Worker

    refuse_dev_credentials("ashfall")
    if not env("KALDERA_TOKEN"):
        refuse_start("ashfall", "KALDERA_TOKEN is required")
    try:
        program = Program.find()
    except ToolError as e:
        refuse_start("ashfall", str(e))
    store = open_store()
    if env("ASHFALL_SEED"):
        if env("KALDERA_ENV") == "production":
            refuse_start("ashfall", "ASHFALL_SEED is refused in production")
        seed(store, Path(env("ASHFALL_SEED")))
    source = Platform(
        env("KALDERA_TOKEN"), env("ASHFALL_WEATHER_URL", "http://localhost:8129"), env("ASHFALL_TWIN_URL")
    )
    work, plan = threading.Event(), threading.Event()

    def wake() -> None:
        work.set()
        plan.set()

    api = Api(store, source, wake=wake)
    authz = Authorizer(env("ASHFALL_IAM_URL", "http://localhost:8091"))

    def db_ok() -> bool:
        store.ping()
        return True

    ready = Readiness({"database": db_ok, "iam": authz.ready})
    addr = env("ASHFALL_ADDR", ":8130")
    srv = serve(addr, api, authz, ready)
    LOG.info("listening", extra={"addr": addr, "model": program.version})
    leader = from_env().start()
    stop = threading.Event()
    worker, outlook = Worker(store, program, int(env("ASHFALL_WORKERS", "2"))), Outlook(store, source)

    def working() -> None:
        while not stop.is_set():
            try:
                worker.drain(stop)
            except Exception:
                LOG.exception("worker failed")
            work.wait(10)
            work.clear()

    def planning() -> None:
        while not stop.is_set():
            try:
                if leader.is_leader() and outlook.refresh(datetime.now(timezone.utc)):
                    work.set()
            except SourceError as e:
                LOG.warning("outlook not refreshed: %s", e)
            except Exception:
                LOG.exception("outlook failed")
            plan.wait(60)
            plan.clear()

    threading.Thread(target=working, name="worker", daemon=True).start()
    threading.Thread(target=planning, name="outlook", daemon=True).start()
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
    os.environ["ASHFALL_MIGRATE"] = "auto"
    open_store()


def main() -> None:
    """Parse the command and run it."""
    setup_logging("ashfall")
    p = argparse.ArgumentParser(prog="ashfall")
    sub = p.add_subparsers(dest="cmd")
    sub.add_parser("serve")
    sub.add_parser("migrate")
    a = p.parse_args()
    {"serve": cmd_serve, "migrate": cmd_migrate}.get(a.cmd or "serve", cmd_serve)(a)
