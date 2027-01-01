"""How a service process starts: its environment, its logs, and what production refuses."""

from __future__ import annotations

import json
import logging
import os
import sys
import threading
from datetime import datetime, timezone
from types import TracebackType
from typing import Any, NoReturn

__all__ = ["JsonFormatter", "env", "refuse_dev_credentials", "refuse_start", "setup_logging"]


def env(key: str, default: str = "") -> str:
    """An environment value."""
    return os.environ.get(key, default).strip()


class JsonFormatter(logging.Formatter):
    """One JSON object per line, in the platform's log format, with the record's extra fields."""

    _SKIP = frozenset(logging.LogRecord("", 0, "", 0, "", None, None).__dict__) | {"message", "asctime"}

    def __init__(self, service: str) -> None:
        super().__init__()
        self.service = service

    def format(self, record: logging.LogRecord) -> str:
        """The record as JSON."""
        at = datetime.fromtimestamp(record.created, timezone.utc)
        out: dict[str, Any] = {
            "time": at.isoformat(timespec="milliseconds").replace("+00:00", "Z"),
            "level": _level(record.levelno),
            "service": self.service,
            "logger": record.name,
            "msg": record.getMessage(),
        }
        for k, v in record.__dict__.items():
            if k not in self._SKIP:
                out.setdefault(k, v)
        if record.exc_info and record.exc_info[0]:
            out.setdefault("error", f"{record.exc_info[0].__name__}: {record.exc_info[1]}")
            out["stack"] = self.formatException(record.exc_info)
        return json.dumps(out, default=str, separators=(",", ":"))  # the form that log searches match


def _level(n: int) -> str:
    if n >= logging.ERROR:
        return "error"
    if n >= logging.WARNING:
        return "warn"
    return "info" if n >= logging.INFO else "debug"


def setup_logging(service: str) -> None:
    """Log one JSON object per line to stderr, or text to read by eye with LOG_FORMAT=text; LOG_LEVEL.

    Python's own warnings and an exception that ends the process or a thread are logged the same way.
    """
    h = logging.StreamHandler(sys.stderr)
    if env("LOG_FORMAT").lower() == "text":
        h.setFormatter(logging.Formatter("%(asctime)s %(levelname)s %(name)s: %(message)s"))
    else:
        h.setFormatter(JsonFormatter(service))
    level = logging.getLevelName(env("LOG_LEVEL", "info").upper())
    logging.basicConfig(level=level if isinstance(level, int) else logging.INFO, handlers=[h], force=True)
    logging.captureWarnings(True)
    log = logging.getLogger(service)

    def died(kind: type[BaseException], err: BaseException, trace: TracebackType | None) -> None:
        if issubclass(kind, KeyboardInterrupt):
            sys.__excepthook__(kind, err, trace)
            return
        log.critical("stopped by an error", exc_info=(kind, err, trace))

    def thread_died(a: threading.ExceptHookArgs) -> None:
        if a.exc_value is not None and not issubclass(a.exc_type, SystemExit):
            name = a.thread.name if a.thread else ""
            log.error(
                "a thread stopped", exc_info=(a.exc_type, a.exc_value, a.exc_traceback), extra={"thread_name": name}
            )

    sys.excepthook = died
    threading.excepthook = thread_died


def refuse_start(service: str, why: str) -> NoReturn:
    """Log why the service cannot run as it is configured, and exit."""
    logging.getLogger(service).error(why)
    sys.exit(1)


def refuse_dev_credentials(service: str) -> None:
    """In production (KALDERA_ENV), exit on the development token or database password."""
    if env("KALDERA_ENV") != "production":
        return
    if env("KALDERA_TOKEN").startswith("dev-") or "-dev@" in env(f"{service.upper()}_DATABASE_URL"):
        refuse_start(service, "development credentials refused in production")
