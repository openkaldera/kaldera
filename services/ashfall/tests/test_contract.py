"""The OpenAPI contract, the route table, the permission catalogue and the service grants agree."""

from __future__ import annotations

from pathlib import Path
from typing import Any

import pytest
from synth import FakePlatform

from ashfall.api import Api
from ashfall.settings import DEFAULTS
from ashfall.store import MemoryStore

yaml = pytest.importorskip("yaml")
ROOT = Path(__file__).resolve().parents[3]


def load(rel: str) -> Any:
    return yaml.safe_load((ROOT / rel).read_text())


def routed() -> dict[str, str]:
    api = Api(MemoryStore(), FakePlatform())
    return {f"{m} {rx.pattern[1:-1].replace('(?P<id>[^/]+)', '{id}')}": perm for m, rx, perm, _ in api.routes}


def test_contract_matches_routes() -> None:
    spec = load("contracts/openapi/ashfall.yaml")
    ops = {
        f"{method.upper()} {path}": op.get("x-permission", "")
        for path, methods in spec["paths"].items()
        for method, op in methods.items()
        if method != "parameters"
    }
    assert routed() == ops


def test_permissions_are_catalogued() -> None:
    perms = load("contracts/authz/permissions.yaml")["permissions"]
    catalogued = {r: name for name, p in perms.items() if name.startswith("ashfall.") for r in p["routes"]}
    assert routed() == catalogued
    assert perms["ashfall.scenarios.approve"]["relation"] == "reviewer"
    assert perms["ashfall.runs.create"]["relation"] == "analyst"


def test_the_manifest_and_grants() -> None:
    manifest = load("services/ashfall/service.yaml")
    assert manifest["outputs"]["http"]["port"] == 8130
    grants = (ROOT / "platform/internal/authz/service_grants.go").read_text()
    assert '{User: "service:ashfall", Relation: "viewer", Object: Platform}' in grants


def test_the_contract_states_the_defaults() -> None:
    props = load("contracts/openapi/ashfall.yaml")["components"]["schemas"]["Settings"]["properties"]
    for k in ("levels", "half_km", "members"):
        assert props[k]["default"] == DEFAULTS[k]
    for group in ("outlook", "model"):
        assert {k: v["default"] for k, v in props[group]["properties"].items()} == DEFAULTS[group]
