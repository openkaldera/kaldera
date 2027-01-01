"""The Postgres store against a real database (TEST_POSTGRES_URL, a database that may be emptied)."""

from __future__ import annotations

import os
from dataclasses import replace
from datetime import datetime, timedelta, timezone

import pytest

from terrain.store import Comparison, Conflict, PgStore, Run, Scenario, Settings, Survey, Validation

URL = os.environ.get("TEST_POSTGRES_URL", "")
pytestmark = pytest.mark.skipif(not URL, reason="TEST_POSTGRES_URL not set")
T = datetime(2026, 11, 1, tzinfo=timezone.utc)
FLOW = {"kind": "lahar"}


@pytest.fixture
def store() -> PgStore:
    import psycopg

    from terrain.migrate import MIGRATIONS

    with psycopg.connect(URL, autocommit=True) as c:
        c.execute("DROP SCHEMA public CASCADE; CREATE SCHEMA public")
        MIGRATIONS.up(c)
    return PgStore(URL)


def survey(i: str, at: datetime = T) -> Survey:
    return Survey(i, "v", "dome", "t", at, "drone", 0.1, "", "", "a.tif", 9, f"sha-{i}", {"step_m": 1}, "me", T)


def test_settings_and_surveys(store: PgStore) -> None:
    assert store.settings("v").version == 0
    store.put_settings(Settings("v", 1, {"places": []}, "me", T))
    with pytest.raises(Conflict):
        store.put_settings(Settings("v", 1, {}, "me", T))
    assert store.settings("v").doc == {"places": []}
    store.put_validation(Validation("v", True, "ok", "me", T))
    assert store.validation("v").validated

    a, b = survey("a", T + timedelta(days=1)), survey("b")
    store.add_survey(a)
    store.add_survey(b)
    with pytest.raises(Conflict):
        store.add_survey(replace(a, id="c"))
    assert store.surveys("v") == [b, a]
    a = replace(a, excluded="fog", accuracy_m=0.2)
    store.save_survey(a)
    assert store.survey("a") == a
    store.put_comparison(Comparison("b", "a", "s1", {"volume_m3": 1}))
    store.put_comparison(Comparison("b", "a", "s2", {"volume_m3": 2}))
    assert store.comparisons("v") == [Comparison("b", "a", "s2", {"volume_m3": 2})]
    store.drop_survey("b")
    assert store.comparisons("v") == []
    store.put_comparison(Comparison("b", "a", "s3", {}))
    assert store.survey("b") is None


def test_scenarios_and_the_queue(store: PgStore) -> None:
    s = Scenario("s", "v", 1, "draft", "t", "r", FLOW, "me", T, "me", T)
    store.add_scenario(s)
    n = replace(s, version=2, state="approved", approved_by="you", approved_at=T)
    store.save_scenario(n, 1)
    with pytest.raises(Conflict):
        store.save_scenario(n, 1)
    assert store.scenario("s") == n
    assert store.scenarios("x") == []

    store.add_run(Run("r1", "v", "s", 1, FLOW, "me", T))
    store.add_run(Run("r2", "v", "s", 2, FLOW, "me", T + timedelta(hours=1)))
    first = store.claim_run()
    assert first is not None
    assert (first.id, first.status, first.attempts) == ("r1", "running", 1)
    store.touch("r1")
    store.finish(replace(first, status="done", summary={"a": 1}, result={"m": 1}, inputs={"i": 1}, seconds=1.5))
    got = store.run("r1")
    assert got is not None
    assert (got.result, got.inputs, got.summary) == ({"m": 1}, {"i": 1}, {"a": 1})
    assert got.finished_at is not None
    latest = store.latest("v")
    assert set(latest) == {("s", 1), ("s", 2)}
    assert latest[("s", 1)].result is None

    second = store.claim_run()
    assert second is not None
    store.finish(replace(second, status="queued"))
    assert store.claim_run() is None  # it waits before its next try
