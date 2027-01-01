"""Checks a webhook the platform sent to your program, and reads its event."""

from __future__ import annotations

import base64
import binascii
import hashlib
import hmac
import json
import time
from collections.abc import Mapping
from typing import Any

__all__ = ["WebhookError", "verify"]


class WebhookError(ValueError):
    """The request is not one the platform sent, or it is too old. Answer it with 400."""


def verify(secret: str, headers: Mapping[str, str], body: bytes | str, tolerance_s: float = 300.0) -> dict[str, Any]:
    """The event in a webhook's body, once its signature is right and its time is within tolerance_s of now.

    secret is the endpoint's, whsec_…; body is the request's exactly as received, before any JSON parsing. The
    platform sends an event again until it is answered with 2xx, so skip an event whose "id" was handled before.
    """
    h = {k.lower(): v for k, v in headers.items()}
    try:
        event_id, sent, signatures = h["webhook-id"], h["webhook-timestamp"], h["webhook-signature"]
    except KeyError as e:
        raise WebhookError(f"the header {e.args[0]} is missing") from None
    try:
        at = int(sent)
    except ValueError:
        raise WebhookError("webhook-timestamp is not a number") from None
    if abs(time.time() - at) > tolerance_s:
        raise WebhookError("the webhook is too old, or this computer's clock is wrong")
    try:
        key = base64.b64decode(secret.strip().removeprefix("whsec_"), validate=True)
    except (binascii.Error, ValueError):
        key = b""
    if not key:
        raise WebhookError("the secret is not one of a webhook: it starts with whsec_")
    raw = body.encode() if isinstance(body, str) else body
    want = hmac.new(key, f"{event_id}.{sent}.".encode() + raw, hashlib.sha256).digest()
    if not any(_same(s, want) for s in signatures.split()):
        raise WebhookError("the signature is wrong: another secret, or a body that was changed")
    event = json.loads(raw)
    if not isinstance(event, dict):
        raise WebhookError("the body is not an event")
    return event


def _same(signature: str, want: bytes) -> bool:
    scheme, _, value = signature.partition(",")
    try:
        return scheme == "v1" and hmac.compare_digest(base64.b64decode(value, validate=True), want)
    except (binascii.Error, ValueError):
        return False
