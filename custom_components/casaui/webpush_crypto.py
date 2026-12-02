"""Web Push without a library: the message encryption and the VAPID signature.

Casa UI's installed app (/casaui_app/, casaui.<domain>) can receive push
notifications of its own, with its own icon, through the browser's push
service (Apple's on an iPhone, Google's on Android and Chrome). A message to
it is

* encrypted for that one subscription, RFC 8291 (``aes128gcm``, RFC 8188):
  an ephemeral P-256 key agreed with the browser's key (``p256dh``), mixed
  with its ``auth`` secret; and
* signed with the integration's own VAPID key, RFC 8292: a short JWT (ES256)
  for the push service's origin, so only this Home Assistant can send to the
  subscriptions it was given.

Only ``cryptography`` (which Home Assistant ships) and the standard library;
no Home Assistant code, so it is tested in the plain layer.
"""

from __future__ import annotations

import base64
import json
import os
import struct
from urllib.parse import urlsplit

from cryptography.hazmat.primitives import hashes, serialization
from cryptography.hazmat.primitives.asymmetric import ec
from cryptography.hazmat.primitives.asymmetric.utils import decode_dss_signature
from cryptography.hazmat.primitives.ciphers.aead import AESGCM
from cryptography.hazmat.primitives.kdf.hkdf import HKDF

RECORD_SIZE = 4096
# A push service takes at most 4096 bytes of body; the header and the tag take 103.
MAX_PAYLOAD = 3993
VAPID_LIFETIME = 12 * 3600


class WebPushError(ValueError):
    """A subscription's keys or a payload that cannot be used."""


def b64url_encode(data: bytes) -> str:
    return base64.urlsafe_b64encode(data).rstrip(b"=").decode("ascii")


def b64url_decode(text: str) -> bytes:
    try:
        return base64.urlsafe_b64decode(text + "=" * (-len(text) % 4))
    except (ValueError, TypeError) as error:
        raise WebPushError("not base64url") from error


def _public_bytes(key: ec.EllipticCurvePublicKey) -> bytes:
    return key.public_bytes(serialization.Encoding.X962, serialization.PublicFormat.UncompressedPoint)


def _hkdf(salt: bytes, ikm: bytes, info: bytes, length: int) -> bytes:
    return HKDF(algorithm=hashes.SHA256(), length=length, salt=salt, info=info).derive(ikm)


# ── VAPID ────────────────────────────────────────────────────────────────────


def generate_vapid_key() -> str:
    """A new VAPID private key, as the 32-byte scalar in base64url."""
    key = ec.generate_private_key(ec.SECP256R1())
    return b64url_encode(key.private_numbers().private_value.to_bytes(32, "big"))


def _vapid_private_key(private_key: str) -> ec.EllipticCurvePrivateKey:
    raw = b64url_decode(private_key)
    if len(raw) != 32:
        raise WebPushError("a VAPID key is 32 bytes")
    return ec.derive_private_key(int.from_bytes(raw, "big"), ec.SECP256R1())


def vapid_public_key(private_key: str) -> str:
    """The application server key the browser subscribes with (65 bytes, base64url)."""
    return b64url_encode(_public_bytes(_vapid_private_key(private_key).public_key()))


def vapid_authorization(endpoint: str, private_key: str, subject: str, now: int) -> str:
    """The Authorization header for one request to a push service."""
    parts = urlsplit(endpoint)
    if parts.scheme != "https" or not parts.hostname:
        raise WebPushError("a push endpoint is an https address")
    audience = f"https://{parts.netloc}"
    key = _vapid_private_key(private_key)
    header = b64url_encode(json.dumps({"typ": "JWT", "alg": "ES256"}, separators=(",", ":")).encode())
    claims = b64url_encode(
        json.dumps({"aud": audience, "exp": now + VAPID_LIFETIME, "sub": subject}, separators=(",", ":")).encode()
    )
    signing_input = f"{header}.{claims}".encode("ascii")
    r, s = decode_dss_signature(key.sign(signing_input, ec.ECDSA(hashes.SHA256())))
    signature = b64url_encode(r.to_bytes(32, "big") + s.to_bytes(32, "big"))
    return f"vapid t={header}.{claims}.{signature}, k={vapid_public_key(private_key)}"


# ── The message ──────────────────────────────────────────────────────────────


def encrypt(payload: bytes, p256dh: str, auth: str, *, salt: bytes | None = None,
            server_key: ec.EllipticCurvePrivateKey | None = None) -> bytes:
    """The request body for one subscription: RFC 8291 in one aes128gcm record.

    ``salt`` and ``server_key`` are for tests (RFC 8291's example); left out,
    both are new for every message, as they must be.
    """
    if len(payload) > MAX_PAYLOAD:
        raise WebPushError("the payload is too long for a push message")
    receiver = b64url_decode(p256dh)
    secret = b64url_decode(auth)
    if len(receiver) != 65 or receiver[0] != 4 or len(secret) < 16:
        raise WebPushError("the subscription's keys are not P-256 and a 16-byte secret")
    try:
        receiver_key = ec.EllipticCurvePublicKey.from_encoded_point(ec.SECP256R1(), receiver)
    except ValueError as error:
        raise WebPushError("the subscription's key is not a P-256 point") from error
    server_key = server_key or ec.generate_private_key(ec.SECP256R1())
    sender = _public_bytes(server_key.public_key())
    salt = salt or os.urandom(16)

    shared = server_key.exchange(ec.ECDH(), receiver_key)
    ikm = _hkdf(secret, shared, b"WebPush: info\x00" + receiver + sender, 32)
    content_key = _hkdf(salt, ikm, b"Content-Encoding: aes128gcm\x00", 16)
    nonce = _hkdf(salt, ikm, b"Content-Encoding: nonce\x00", 12)
    # One record, so it is the last one: the padding delimiter is 2.
    ciphertext = AESGCM(content_key).encrypt(nonce, payload + b"\x02", None)
    return salt + struct.pack("!IB", RECORD_SIZE, len(sender)) + sender + ciphertext


# ── From a companion app notification to a push message ─────────────────────

APP_PATH = "/casaui_app/"
PANEL_PREFIX = "/casaui/"


def push_message(payload: dict) -> tuple[dict, str, int]:
    """The message the installed app's service worker shows (public/sw.js),
    made from the notify service data the engine builds for the companion app,
    with the push service's urgency and time to live.

    The address becomes the app's own: /casaui/notificare-<id> opens
    /casaui_app/?deschide=notificare-<id>.
    """
    data = payload.get("data") if isinstance(payload.get("data"), dict) else {}
    tag = data.get("tag") if isinstance(data.get("tag"), str) else None
    if payload.get("message") == "clear_notification":
        return {"type": "clear", "tag": tag}, "normal", 3600
    url = data.get("url") if isinstance(data.get("url"), str) else ""
    target = url[len(PANEL_PREFIX):] if url.startswith(PANEL_PREFIX) else ""
    message: dict = {
        "type": "show",
        "title": str(payload.get("title") or "Casa UI"),
        "body": str(payload.get("message") or ""),
        "tag": tag,
        "url": f"{APP_PATH}?deschide={target}" if target else APP_PATH,
    }
    subtitle = data.get("subtitle")
    if isinstance(subtitle, str) and subtitle:
        message["body"] = f"{subtitle}\n{message['body']}"
    push = data.get("push") if isinstance(data.get("push"), dict) else {}
    level = push.get("interruption-level")
    if level == "critical":
        message["requireInteraction"] = True
        return message, "high", 3600
    if level == "passive":
        message["silent"] = True
        return message, "low", 7 * 24 * 3600
    return message, "normal", 24 * 3600
