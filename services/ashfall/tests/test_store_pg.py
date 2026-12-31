"""The Postgres store against a real database (TEST_POSTGRES_URL, a database that may be emptied)."""

from __future__ import annotations

import os
from datetime import datetime, timedelta, timezone

import pytest

from ashfall.store import Conflict, PgStore, Run, Scenario, Settings, Validation

URL = os.environ.get("TEST_POSTGRES_URL", "")
pytestmark = pytest.mark.skipif(not URL, reason="TEST_POSTGRES_URL not set")
T = datetime(2026, 11, 1, tzinfo=timezone.utc)


@pytest.fixture
def store() -> PgStore:
    import psycopg

    from ashfall.migrate import MIGRATIONS

    with psycopg.connect(URL, autocommit=True) as c:
        c.execute("DROP SCHEMA public CASCADE; CREATE SCHEMA public")
        MIGRATIONS.up(c)
    return PgStore(URL)


def run(i: str, kind: str = "outlook", start: datetime = T, created: datetime = T) -> Run:
    doc = {"wind": {"fetched_at": "x", "hours": {"h": [[1, 2, 3]]}}, "ground": {"source": "none", "elevation_m": [1]}}
    return Run(i, kind, "v", start, "me", created, scenario_id="s", inputs={**doc, "places": [1], "seed": 1})


def test_round_trip(store: PgStore) -> None:
    assert store.settings("v").version == 0
    store.put_settings(Settings("v", 1, {"levels": [1]}, "me", T))
    with pytest.raises(Conflict):
        store.put_settings(Settings("v", 1, {}, "me", T))
    assert store.settings("v").doc == {"levels": [1]}
    assert not store.validation("v").validated
    store.put_validation(Validation("v", True, "ok", "me", T))
    assert store.validation("v").validated

    s = Scenario("s", "v", 1, "draft", "t", "r", {"column_m": [1, 2]}, "me", T, "me", T)
    store.add_scenario(s)
    s.version, s.state, s.approved_at = 2, "approved", T
    store.save_scenario(s, 1)
    with pytest.raises(Conflict):
        store.save_scenario(s, 1)
    assert store.scenario("s") == s and store.scenarios("v") == [s] == store.scenarios() and store.scenarios("x") == []

    store.add_runs(
        [run("o1"), run("o2", start=T + timedelta(hours=6)), run("e1", "eruption", created=T + timedelta(1))]
    )
    first = store.claim_run()
    assert first is not None and first.id == "e1" and first.status == "running" and first.inputs["places"] == [1]
    store.touch("e1")
    first.status, first.places, first.result, first.seconds = "done", [{"id": "p"}], {"side": 1}, 2.0
    store.finish(first)
    got = store.run("e1")
    assert got is not None and got.result == {"side": 1} and got.finished_at
    slim = store.runs("v", "eruption", 10)[0]
    assert slim.result is None and slim.places == [{"id": "p"}] and slim.inputs == {
        "wind": {"fetched_at": "x"}, "ground": {"source": "none"}, "seed": 1,
    }  # fmt: skip

    o = store.claim_run()
    assert o is not None and o.id == "o1"
    o.status, o.places = "done", []
    store.finish(o)
    store.add_runs([run("o3", created=T + timedelta(hours=1))])
    assert [r.id for r in store.outlook("v", T)] == ["o1"]
    last = store.last_outlook("v")
    assert last is not None and last.id == "o3"
    assert store.drop_outlook("v", T - timedelta(days=1)) == 2 and store.run("o1") is not None
    assert store.drop_outlook("v", T + timedelta(days=1)) == 1 and store.run("o1") is None
