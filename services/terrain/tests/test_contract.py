"""The OpenAPI contract, the route table, the permission catalogue and the service grants agree."""

from __future__ import annotations

from pathlib import Path
from typing import Any

import pytest
from synth import FakePlatform

from terrain import settings
from terrain.api import Api
from terrain.objstore import MemoryObjects
from terrain.store import MemoryStore

yaml = pytest.importorskip("yaml")
ROOT = Path(__file__).resolve().parents[3]


def load(rel: str) -> Any:
    return yaml.safe_load((ROOT / rel).read_text())


def routed() -> dict[str, str]:
    api = Api(MemoryStore(), MemoryObjects(), FakePlatform())
    return {f"{m} {rx.pattern[1:-1].replace('(?P<id>[^/]+)', '{id}')}": perm for m, rx, perm, _ in api.routes}


def test_contract_matches_routes() -> None:
    spec = load("contracts/openapi/terrain.yaml")
    ops = {
        f"{method.upper()} {path}": op.get("x-permission", "")
        for path, methods in spec["paths"].items()
        for method, op in methods.items()
        if method != "parameters"
    }
    assert routed() == ops


def test_permissions_are_catalogued() -> None:
    perms = load("contracts/authz/permissions.yaml")["permissions"]
    catalogued = {r: name for name, p in perms.items() if name.startswith("terrain.") for r in p["routes"]}
    assert routed() == catalogued
    assert perms["terrain.scenarios.approve"]["relation"] == "reviewer"


def test_the_manifest_and_grants() -> None:
    assert load("services/terrain/service.yaml")["outputs"]["http"]["port"] == 8131
    grants = (ROOT / "platform/internal/authz/service_grants.go").read_text()
    assert '{User: "service:terrain", Relation: "viewer", Object: Platform}' in grants


def test_the_dome_settings_leave_flow_results_valid() -> None:
    doc = settings.volcano_doc({})
    mark = settings.flow_settings(doc)
    assert settings.flow_settings({**doc, "dome": {**doc["dome"], "margin_m": 60.0}}) == mark
    assert settings.flow_settings({**doc, "flow": {**doc["flow"], "members": 60}}) != mark
