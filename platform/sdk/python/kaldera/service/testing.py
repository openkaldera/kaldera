"""Checks shared by the tests of the Python services."""

from __future__ import annotations

from collections.abc import Sequence
from typing import Any

from .problems import Problem


def said(answer: Sequence[Any]) -> tuple[int, str]:
    """The status and detail of a refusal, given its status and body, after checking that it is whole."""
    status, body = answer[0], answer[1]
    want = Problem(status, body["detail"], body["code"], body.get("field", ""))
    want["request_id"] = body["request_id"]
    assert body == want and body["detail"] and body["request_id"], body
    return status, body["detail"]
