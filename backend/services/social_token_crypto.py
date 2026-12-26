# backend/services/social_token_crypto.py
"""Shared Fernet encryption and redaction utilities for Social OAuth tokens.

Security invariants:
- Encryption keys live strictly in the backend environment (`SOCIAL_TOKEN_ENCRYPTION_KEY`).
- Supports comma-separated Fernet keys via `MultiFernet` for zero-downtime key rotation
  (the first key encrypts new tokens; subsequent keys remain valid for decryption).
- Fails closed (`TokenEncryptionConfigError`) when configuration is missing or malformed;
  never falls back to plaintext or a default key.
- Never includes secret keys, plaintext tokens, or ciphertexts in exception messages,
  log records, or `repr()` / `str()` representations.
"""
import os
from typing import Any, Dict, List, Optional

from cryptography.fernet import Fernet, InvalidToken, MultiFernet

SOCIAL_TOKEN_ENCRYPTION_KEY_ENV = "SOCIAL_TOKEN_ENCRYPTION_KEY"

SENSITIVE_SOCIAL_TOKEN_FIELDS = frozenset({
    "encrypted_access_token",
    "encrypted_refresh_token",
    "access_token",
    "refresh_token",
    "client_secret",
    "code_verifier",
    "encrypted_code_verifier",
})


class SocialTokenCryptoError(Exception):
    """Base exception for social OAuth token cryptography errors."""


class TokenEncryptionConfigError(SocialTokenCryptoError):
    """Raised when `SOCIAL_TOKEN_ENCRYPTION_KEY` is missing, empty, or invalid."""


class TokenDecryptionError(SocialTokenCryptoError):
    """Raised when a stored ciphertext cannot be authenticated and decrypted."""


class RedactedSecret:
    """In-memory wrapper that prevents accidental token leakage in logs or tracebacks."""

    __slots__ = ("_secret",)

    def __init__(self, secret: str) -> None:
        if not isinstance(secret, str) or not secret:
            raise ValueError("Secret value must be a non-empty string.")
        self._secret = secret

    def get_secret_value(self) -> str:
        return self._secret

    def __repr__(self) -> str:
        return "RedactedSecret('[REDACTED]')"

    def __str__(self) -> str:
        return "[REDACTED]"

    def __bool__(self) -> bool:
        return bool(self._secret)

    def __eq__(self, other: object) -> bool:
        if isinstance(other, RedactedSecret):
            return self._secret == other._secret
        return False


def generate_social_encryption_key() -> str:
    """Generate a fresh 32-byte URL-safe base64 Fernet key (for CLI setup / isolated tests)."""
    return Fernet.generate_key().decode("ascii")


def _parse_raw_keys(raw_env: Optional[str] = None) -> List[bytes]:
    source = raw_env if raw_env is not None else os.environ.get(SOCIAL_TOKEN_ENCRYPTION_KEY_ENV)
    if not source or not isinstance(source, str) or not source.strip():
        raise TokenEncryptionConfigError(
            "Social OAuth token encryption is not configured on the backend."
        )

    parsed_keys: List[bytes] = []
    for part in source.split(","):
        candidate = part.strip()
        if not candidate:
            continue
        try:
            key_bytes = candidate.encode("ascii")
            # Validate key format immediately (32 url-safe base64-decoded bytes).
            Fernet(key_bytes)
        except Exception as exc:
            raise TokenEncryptionConfigError(
                "Invalid Social OAuth token encryption key configuration."
            ) from None
        parsed_keys.append(key_bytes)

    if not parsed_keys:
        raise TokenEncryptionConfigError(
            "Social OAuth token encryption is not configured on the backend."
        )
    return parsed_keys


def _get_cipher(raw_key_override: Optional[str] = None) -> MultiFernet:
    key_list = _parse_raw_keys(raw_key_override)
    return MultiFernet([Fernet(k) for k in key_list])


def is_token_encryption_configured() -> bool:
    """Return True only if `SOCIAL_TOKEN_ENCRYPTION_KEY` is present and valid."""
    try:
        _get_cipher()
        return True
    except TokenEncryptionConfigError:
        return False


def encrypt_social_token(plaintext_token: str, *, key_override: Optional[str] = None) -> str:
    """Encrypt an OAuth token with Fernet before persisting to the database."""
    if isinstance(plaintext_token, RedactedSecret):
        plaintext_token = plaintext_token.get_secret_value()
    if not isinstance(plaintext_token, str) or not plaintext_token.strip():
        raise ValueError("Token to encrypt must be a non-empty string.")

    cipher = _get_cipher(key_override)
    encrypted_bytes = cipher.encrypt(plaintext_token.strip().encode("utf-8"))
    return encrypted_bytes.decode("ascii")


def decrypt_social_token(ciphertext_token: str, *, key_override: Optional[str] = None) -> str:
    """Authenticate and decrypt a Fernet-encrypted OAuth token on demand."""
    if not isinstance(ciphertext_token, str) or not ciphertext_token.strip():
        raise TokenDecryptionError("Stored OAuth token ciphertext is missing or empty.")

    cipher = _get_cipher(key_override)
    try:
        decrypted_bytes = cipher.decrypt(ciphertext_token.strip().encode("ascii"))
        plaintext = decrypted_bytes.decode("utf-8")
    except (InvalidToken, UnicodeEncodeError, UnicodeDecodeError, ValueError):
        raise TokenDecryptionError("Stored OAuth token could not be decrypted.") from None

    if not plaintext:
        raise TokenDecryptionError("Decrypted OAuth token payload is empty.")
    return plaintext


def decrypt_social_token_redacted(
    ciphertext_token: str,
    *,
    key_override: Optional[str] = None,
) -> RedactedSecret:
    """Decrypt a stored OAuth token directly into a log-safe `RedactedSecret`."""
    return RedactedSecret(decrypt_social_token(ciphertext_token, key_override=key_override))


def rotate_encrypted_social_token(
    ciphertext_token: str,
    *,
    key_override: Optional[str] = None,
) -> str:
    """Re-encrypt an existing ciphertext under the primary key in `MultiFernet`."""
    if not isinstance(ciphertext_token, str) or not ciphertext_token.strip():
        raise TokenDecryptionError("Stored OAuth token ciphertext is missing or empty.")

    cipher = _get_cipher(key_override)
    try:
        rotated = cipher.rotate(ciphertext_token.strip().encode("ascii"))
        return rotated.decode("ascii")
    except (InvalidToken, UnicodeEncodeError, ValueError):
        raise TokenDecryptionError("Stored OAuth token could not be rotated.") from None


def strip_sensitive_token_fields(value: Any) -> Any:
    """Recursively remove any token/secret keys from dicts or lists before serialization."""
    if isinstance(value, RedactedSecret):
        return None
    if isinstance(value, dict):
        cleaned: Dict[str, Any] = {}
        for k, v in value.items():
            key_norm = str(k).strip().lower()
            if key_norm in SENSITIVE_SOCIAL_TOKEN_FIELDS:
                continue
            cleaned[k] = strip_sensitive_token_fields(v)
        return cleaned
    if isinstance(value, list):
        return [strip_sensitive_token_fields(item) for item in value]
    return value


def sanitize_social_account(record: Optional[dict]) -> Optional[dict]:
    """Return a copy of a `social_accounts` row guaranteed free of OAuth token fields."""
    if record is None:
        return None
    if not isinstance(record, dict):
        return record
    return strip_sensitive_token_fields(record)
