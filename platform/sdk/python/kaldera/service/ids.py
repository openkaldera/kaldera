"""The ids of the services' records."""

from __future__ import annotations

import secrets

_ALPHABET = "abcdefghijkmnpqrstuvwxyz23456789"


def new_id(prefix: str) -> str:
    """A random id such as "det-k3v9x2m7qdh4t8wz", in the form of the Go services' api.NewID."""
    return prefix + "-" + "".join(secrets.choice(_ALPHABET) for _ in range(16))
