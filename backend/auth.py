"""Capability keys: generation, hashing, comparison and share-key derivation.

Keys are uniformly random (CSPRNG), so a plain SHA-256 at rest is enough: a
slow hash only helps low-entropy secrets like passwords. Plaintext keys are
never stored; the share key is re-derived from the owner key when needed.
"""

import base64
import hashlib
import hmac
import re
import secrets

OWNER_KEY_BYTES = 32  # 256 bits, 43 chars
PARTICIPANT_KEY_BYTES = 32
SHARE_KEY_LEN = 22  # 132 bits of an HMAC-SHA256, base64url
PUBLIC_ID_BYTES = 9  # 72 bits, 12 chars: unique and not enumerable, not secret

_KEY_RE = re.compile(r"^[A-Za-z0-9_-]{16,128}$")
_PUBLIC_ID_RE = re.compile(r"^[A-Za-z0-9_-]{1,32}$")


def new_key(nbytes: int = OWNER_KEY_BYTES) -> str:
    return secrets.token_urlsafe(nbytes)


def new_public_id() -> str:
    return secrets.token_urlsafe(PUBLIC_ID_BYTES)


def key_hash(key: str) -> str:
    return hashlib.sha256(key.encode()).hexdigest()


def well_formed(key: str | None) -> bool:
    return bool(key) and bool(_KEY_RE.match(key))


def valid_public_id(public_id: str) -> bool:
    return bool(_PUBLIC_ID_RE.match(public_id))


def key_matches(stored_hex: str | None, presented: str | None) -> bool:
    if not stored_hex or not well_formed(presented):
        return False
    return hmac.compare_digest(stored_hex, key_hash(presented))


def derive_share_key(owner_key: str, public_id: str, epoch: int) -> str:
    """The share key for one epoch. Bumping the epoch rotates it; a new owner
    key changes it too, since whoever saw the old owner key could derive it."""
    mac = hmac.new(
        owner_key.encode(), f"wenfree-share|{public_id}|{epoch}".encode(), hashlib.sha256
    ).digest()
    return base64.urlsafe_b64encode(mac).decode().rstrip("=")[:SHARE_KEY_LEN]


def bearer_token(header: str | None) -> str | None:
    if not header:
        return None
    scheme, _, token = header.partition(" ")
    if scheme.lower() != "bearer":
        return None
    token = token.strip()
    return token if well_formed(token) else None
