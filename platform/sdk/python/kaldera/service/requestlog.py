"""One log line about a request from a person or a program, as the platform's other services write it: always when a
program's request was refused, and otherwise only when the caller asked with X-Log-Request. No line holds a token, a
value of the query or any of the body."""

from __future__ import annotations

import logging
import threading
import time
import urllib.parse
from typing import Any

from .authz import Caller
from .problems import Problem

MESSAGE = "api request"
HEADER = "X-Log-Request"
PER_MINUTE = 300
UNKNOWN_PER_MINUTE = 120


class Limiter:
    """Counts the lines of each caller in the current minute."""

    def __init__(self) -> None:
        self._lock = threading.Lock()
        self._minute = -1
        self._count: dict[str, int] = {}

    def allow(self, caller: str, now: float) -> bool:
        """Whether the caller may have another line."""
        with self._lock:
            if int(now // 60) != self._minute:
                self._minute, self._count = int(now // 60), {}
            n = self._count[caller] = self._count.get(caller, 0) + 1
        return n <= (PER_MINUTE if caller else UNKNOWN_PER_MINUTE)


_lines = Limiter()


def write(
    log: logging.Logger,
    *,
    rid: str,
    method: str,
    path: str,
    query: str,
    status: int,
    seconds: float,
    body_bytes: int,
    caller: Caller | None,
    asked: bool,
    answer: Any,  # noqa: ANN401
) -> None:
    """Write the line, when the request is to have one."""
    who = caller.principal if caller else ""
    via = (caller.via or caller.app) if caller else ""
    refused = status >= 400
    program = bool(via) or (caller is not None and caller.kind == "service")
    if who.startswith("device:") or not (asked or (refused and program)) or not _lines.allow(who, time.time()):
        return
    line: dict[str, Any] = {
        "request_id": rid,
        "method": method,
        "path": path,
        "status": status,
        "duration_ms": round(seconds * 1000),
        "body_bytes": body_bytes,
    }
    names = sorted(k for k in urllib.parse.parse_qs(query, keep_blank_values=True) if len(k) <= 64)[:30]
    if names:
        line["query"] = names
    if who:
        line["caller"] = who
    if via:
        line["via"] = via
    if refused and isinstance(answer, Problem):
        line["code"], line["error"] = answer["code"], answer["detail"]
        if answer.get("field"):
            line["field"] = answer["field"]
    log.log(logging.WARNING if refused else logging.INFO, MESSAGE, extra=line)
