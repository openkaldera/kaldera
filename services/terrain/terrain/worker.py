"""The worker: takes queued runs one at a time, and compares a dome's surveys as they arrive."""

from __future__ import annotations

import logging
import threading
from dataclasses import replace

from . import growth
from .flow import VERSION, RunError, compute
from .objstore import ObjectError, Objects
from .prepare import prepare
from .sources import Source, SourceError
from .store import Run, Store

LOG = logging.getLogger("terrain.worker")
TRIES = 15


class Worker:
    """Runs queued flows and missing comparisons."""

    def __init__(self, store: Store, objects: Objects, source: Source) -> None:
        self.store, self.objects, self.source = store, objects, source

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
        """One run, to done or failed, or back to the queue while the platform does not answer."""
        try:
            doc, ground = prepare(self.store, self.objects, self.source, r)
            out = compute(doc, ground, lambda: self.store.touch(r.id))
            summary = {
                **{k: doc[k] for k in ("summit", "members", "model", "ground", "flow_settings")},
                **{k: out["result"][k] for k in ("runout_m", "left_percent")},
                "start": doc["flow"]["start"],
                "places": out["places"],
                "rivers": out["rivers"],
            }
            done = replace(
                r, status="done", error="", inputs=doc, summary=summary, result=out["result"], seconds=out["seconds"],
                model_version=VERSION,
            )  # fmt: skip
        except RunError as e:
            done = replace(r, status="failed", error=str(e))
        except (SourceError, ObjectError) as e:
            LOG.warning("run %s waits: %s", r.id, e)
            again = r.attempts < TRIES
            done = replace(
                r, status="queued" if again else "failed", error="" if again else "the platform did not answer"
            )
        except Exception as e:  # a failed run is recorded; the worker carries on with the next
            LOG.exception("run %s failed", r.id)
            done = replace(r, status="failed", error=f"internal error: {type(e).__name__}")
        self.store.finish(done)
        LOG.info("run %s %s", r.id, done.status, extra={"volcano": r.volcano, "seconds": done.seconds})
        return done

    def compare(self, stop: threading.Event) -> int:
        """Bring every volcano's comparisons up to date; how many were made."""
        n = 0
        for v in self.source.volcanoes().values():
            if stop.is_set():
                break
            n += growth.refresh(self.store, self.objects, v)
        return n
