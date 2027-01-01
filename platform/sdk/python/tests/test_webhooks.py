"""kaldera.webhooks: signatures, their age and what is refused."""

from __future__ import annotations

import base64
import hashlib
import hmac
import json
import time

import pytest

from kaldera.webhooks import WebhookError, verify

KEY = b"0123456789abcdef0123456789abcdef"
SECRET = "whsec_" + base64.b64encode(KEY).decode()
BODY = json.dumps({"id": "evt-1", "type": "id.kaldera.alarm.raised", "data": {}}).encode()


def signed(body: bytes = BODY, at: float | None = None, key: bytes = KEY) -> dict[str, str]:
    t = str(int(time.time() if at is None else at))
    mac = hmac.new(key, f"evt-1.{t}.".encode() + body, hashlib.sha256).digest()
    return {
        "Webhook-Id": "evt-1",
        "Webhook-Timestamp": t,
        "Webhook-Signature": "v1,AAAA v1," + base64.b64encode(mac).decode(),
    }


def test_known_signature(monkeypatch: pytest.MonkeyPatch) -> None:
    """The example of the Standard Webhooks specification."""
    monkeypatch.setattr(time, "time", lambda: 1614265330.0)
    headers = {
        "webhook-id": "msg_p5jXN8AQM9LWM0D4loKWxJek",
        "webhook-timestamp": "1614265330",
        "webhook-signature": "v1,g0hM9SsE+OTPJTGt/tmIKtSyZlE3uFJELVlNIOLJ1OE=",
    }
    assert verify("whsec_MfKQ9r8GKYqrTwjUPD8ILPZIo2LaLaSw", headers, '{"test": 2432232314}') == {"test": 2432232314}


def test_a_signed_event_is_read() -> None:
    assert verify(SECRET, signed(), BODY)["id"] == "evt-1"
    assert verify(SECRET, signed(), BODY.decode())["type"] == "id.kaldera.alarm.raised"


@pytest.mark.parametrize(
    ("secret", "headers", "body", "why"),
    [
        (SECRET, signed(), BODY + b" ", "signature"),
        (SECRET, signed(key=b"other"), BODY, "signature"),
        (SECRET, signed(at=time.time() - 3600), BODY, "too old"),
        (SECRET, {}, BODY, "missing"),
        (SECRET, {**signed(), "Webhook-Timestamp": "now"}, BODY, "not a number"),
        ("whsec_", signed(), BODY, "secret"),
        (SECRET, signed(b"[]"), b"[]", "not an event"),
    ],
)
def test_what_is_refused(secret: str, headers: dict[str, str], body: bytes, why: str) -> None:
    with pytest.raises(WebhookError, match=why):
        verify(secret, headers, body)
