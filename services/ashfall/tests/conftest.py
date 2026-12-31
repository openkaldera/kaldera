"""A served API over a made-up platform in memory, with IAM answered by a fake that knows a few people."""

from __future__ import annotations

import base64
import json
import sys
import urllib.error
import urllib.parse
import urllib.request
from collections.abc import Iterator
from dataclasses import dataclass
from datetime import datetime
from pathlib import Path
from typing import Any

import pytest

sys.path.insert(0, str(Path(__file__).parent))

from kaldera.service.authz import Authorizer
from kaldera.service.http import Readiness, serve
from synth import T0, FakePlatform

from ashfall.api import Api
from ashfall.store import MemoryStore

READ = ["ashfall.runs.read"]
ANALYST = [*READ, "ashfall.runs.create", "ashfall.scenarios.update"]
REVIEWER = [*ANALYST, "ashfall.scenarios.approve", "ashfall.settings.update"]
PEOPLE = {
    "viewer@example.org": READ,
    "analyst@example.org": ANALYST,
    "reviewer@example.org": REVIEWER,
    "nobody@example.org": [],
}


def token(sub: str, kind: str = "user") -> str:
    body = base64.urlsafe_b64encode(json.dumps({"sub": sub, "kind": kind}).encode()).decode().rstrip("=")
    return f"{body}.signature"


class FakeIam:
    """IAM's me/permissions: valid tokens are those of PEOPLE; down makes it unreachable."""

    def __init__(self) -> None:
        self.down = False

    def __call__(self, url: str, tok: str) -> tuple[int, bytes]:
        if self.down:
            raise OSError("connection refused")
        sub = json.loads(base64.urlsafe_b64decode(tok.split(".")[0] + "==")).get("sub") if "." in tok else None
        if sub not in PEOPLE:
            return 401, b'{"detail":"invalid or expired token"}'
        q = urllib.parse.parse_qs(urllib.parse.urlsplit(url).query)
        res = [
            {"resource": r, "permission": p, "allowed": p in PEOPLE[sub]}
            for r in q["resource"]
            for p in q["permission"]
        ]
        return 200, json.dumps({"results": res}).encode()


@dataclass
class Client:
    """Calls the served API as someone."""

    base: str

    def call(
        self,
        method: str,
        path: str,
        who: str | None = "viewer@example.org",
        body: Any = None,
    ) -> tuple[int, Any]:
        data = json.dumps(body).encode() if body is not None else None
        req = urllib.request.Request(self.base + path, data=data, method=method)
        if who:
            req.add_header("Authorization", f"Bearer {token(who)}")
        if data is not None:
            req.add_header("Content-Type", "application/json")
        try:
            with urllib.request.urlopen(req, timeout=30) as r:
                out = r.read()
                return r.status, json.loads(out) if out else None
        except urllib.error.HTTPError as e:
            out = e.read()
            return e.code, json.loads(out) if out else None


@dataclass
class Served:
    """The running test service."""

    client: Client
    store: MemoryStore
    platform: FakePlatform
    iam: FakeIam
    now: list[datetime]


@pytest.fixture
def served() -> Iterator[Served]:
    store, platform, iam, clock = MemoryStore(), FakePlatform(), FakeIam(), [T0]
    authz = Authorizer("http://iam.invalid", ttl_s=0.0, fetch=iam)
    ready = Readiness({"database": lambda: True}, ttl_s=0)
    srv = serve("127.0.0.1:0", Api(store, platform, now=lambda: clock[0]), authz, ready)
    yield Served(Client(f"http://127.0.0.1:{srv.server_address[1]}"), store, platform, iam, clock)
    srv.shutdown()
