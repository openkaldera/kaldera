"""The worker: takes queued runs one at a time and records their outcome."""

from __future__ import annotations

import logging
import threading
from dataclasses import replace

from .forecast import RunError, compute
from .store import Run, Store
from .tephra2 import Program

LOG = logging.getLogger("ashfall.worker")


class Worker:
    """Runs queued forecasts, workers variations at a time."""

    def __init__(self, store: Store, program: Program, workers: int = 2) -> None:
        self.store, self.program, self.workers = store, program, workers

    def drain(self, stop: threading.Event) -> int:
        """Run until none is left or stop is set; how many ran."""
        n = 0
        while not stop.is_set():
            r = self.store.claim_run()
            if r is None:
                break
            self.execute(r)
            n += 1
        return n

    def execute(self, r: Run) -> Run:
        """One run, to done or failed."""
        try:
            out = compute(self.program, r.inputs, self.workers, lambda: self.store.touch(r.id))
            done = replace(
                r,
                status="done",
                error="",
                result=out.result,
                places=out.places,
                model_version=out.version,
                seconds=out.seconds,
            )
        except RunError as e:
            LOG.warning("run %s failed: %s", r.id, e)
            done = replace(r, status="failed", error=str(e))
        except Exception as e:  # a failed run is recorded; the worker carries on with the next
            LOG.exception("run %s failed", r.id)
            done = replace(r, status="failed", error=f"internal error: {type(e).__name__}")
        self.store.finish(done)
        LOG.info("run %s %s", r.id, done.status, extra={"volcano": r.volcano, "kind": r.kind, "seconds": done.seconds})
        return done
