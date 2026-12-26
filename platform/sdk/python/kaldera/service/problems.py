"""The body of a refusal, RFC 9457 Problem Details, with a code of contracts/errors.yaml."""

from __future__ import annotations

from typing import Any

from ..problem import CONTENT_TYPE
from .authz import Denied
from .errors_gen import CODES

__all__ = ["Problem", "content_type", "denied"]

_TYPE = "https://openkaldera.org/errors/"
_BY_STATUS = {
    400: "invalid_request",
    401: "unauthenticated",
    403: "permission_denied",
    404: "not_found",
    405: "method_not_allowed",
    409: "conflict",
    410: "gone",
    412: "version_conflict",
    413: "body_too_large",
    415: "unsupported_media_type",
    422: "unprocessable",
    429: "too_many_requests",
    500: "internal",
    501: "not_implemented",
    502: "upstream_failed",
    503: "unavailable",
    504: "upstream_timeout",
}


class Problem(dict[str, Any]):
    """A refusal's body. Without a code it carries the shared one of its status; the server that sends it sets
    request_id."""

    def __init__(self, status: int, detail: str, code: str = "", field: str = "") -> None:
        code = code or _BY_STATUS[status]
        of_code, title = CODES[code]
        if of_code != status:
            raise ValueError(f"{code} is always sent with {of_code}, not {status}")
        super().__init__(type=_TYPE + code, title=title, status=status, detail=detail, code=code, request_id="")
        if field:
            self["field"] = field


def denied(d: Denied) -> Problem:
    """What a caller who may not go on is told."""
    return Problem(d.status, d.message, "authorization_unavailable" if d.status == 503 else "")


def content_type(body: Any) -> str:  # noqa: ANN401
    """The media type of an answer."""
    return CONTENT_TYPE if isinstance(body, Problem) else "application/json"
