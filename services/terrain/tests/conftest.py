"""A served API over a made-up platform in memory, with IAM answered by a fake that knows a few people."""

from __future__ import annotations

import base64
import json
import sys
import threading
import urllib.error
import urllib.parse
import urllib.request
from collections.abc import Iterator
from dataclasses import dataclass
from pathlib import Path
from typing import Any

import pytest

sys.path.insert(0, str(Path(__file__).parent))

from kaldera.service.authz import Authorizer
from kaldera.service.http import Readiness, serve
from synth import T0, FakePlatform

from terrain.api import Api
from terrain.objstore import MemoryObjects
from terrain.store import MemoryStore
from terrain.worker import Worker

READ = ["terrain.runs.read"]
ANALYST = [*READ, "terrain.scenarios.update", "terrain.surveys.update"]
REVIEWER = [*ANALYST, "terrain.scenarios.approve", "terrain.settings.update", "terrain.surveys.delete"]
PEOPLE = {
    "viewer@example.org": READ,
    "analyst@example.org": ANALYST,
    "reviewer@example.org": REVIEWER,
    "nobody@example.org": [],
}


def token(sub: str) -> str:
    body = base64.urlsafe_b64encode(json.dumps({"sub": sub, "kind": "user"}).encode()).decode().rstrip("=")
    return f"{body}.signature"


def fake_iam(url: str, tok: str) -> tuple[int, bytes]:
    """IAM's me/permissions: valid tokens are those of PEOPLE."""
    sub = json.loads(base64.urlsafe_b64decode(tok.split(".")[0] + "==")).get("sub")
    q = urllib.parse.parse_qs(urllib.parse.urlsplit(url).query)
    res = [
        {"resource": r, "permission": p, "allowed": p in PEOPLE[sub]} for r in q["resource"] for p in q["permission"]
    ]
    return 200, json.dumps({"results": res}).encode()


@dataclass
class Served:
    """The running test service."""

    base: str
    store: MemoryStore
    objects: MemoryObjects
    platform: FakePlatform
    worker: Worker

    def call(self, method: str, path: str, who: str | None = "reviewer", body: Any = None) -> tuple[int, Any]:
        data = body if isinstance(body, bytes) or body is None else json.dumps(body).encode()
        req = urllib.request.Request(self.base + path, data=data, method=method)
        if who:
            req.add_header("Authorization", f"Bearer {token(who + '@example.org')}")
        try:
            with urllib.request.urlopen(req, timeout=30) as r:
                out = r.read()
                return r.status, json.loads(out) if out else None
        except urllib.error.HTTPError as e:
            return e.code, json.loads(e.read())

    def work(self) -> None:
        """Run what is queued and compare what was uploaded."""
        self.worker.drain(threading.Event())
        self.worker.compare(threading.Event())


@pytest.fixture
def served() -> Iterator[Served]:
    store, objects, platform = MemoryStore(), MemoryObjects(), FakePlatform()
    authz = Authorizer("http://iam.invalid", ttl_s=0.0, fetch=fake_iam)
    api = Api(store, objects, platform, now=lambda: T0)
    srv = serve("127.0.0.1:0", api, authz, Readiness({"database": lambda: True}, ttl_s=0))
    yield Served(
        f"http://127.0.0.1:{srv.server_address[1]}", store, objects, platform, Worker(store, objects, platform)
    )
    srv.shutdown()
