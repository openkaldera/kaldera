"""Refusals as the platform sends them: RFC 9457 Problem Details."""

from __future__ import annotations

import json
from typing import Any

CONTENT_TYPE = "application/problem+json"


def read(body: str | bytes) -> tuple[str, str]:
    """What a refusal says for people, and its code. The body itself, and no code, when it is something else."""
    text = body.decode("utf-8", "replace") if isinstance(body, bytes) else body
    try:
        p: Any = json.loads(text)
    except ValueError:
        return text.strip(), ""
    if isinstance(p, dict) and isinstance(p.get("detail"), str):
        return p["detail"], str(p.get("code") or "")
    return text.strip(), ""
