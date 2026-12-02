"""Web Push encryption and VAPID (webpush_crypto.py), against the RFCs' own example."""

from __future__ import annotations

import json

import pytest

cryptography = pytest.importorskip("cryptography")

from cryptography.hazmat.primitives import hashes  # noqa: E402
from cryptography.hazmat.primitives.asymmetric import ec  # noqa: E402
from cryptography.hazmat.primitives.asymmetric.utils import encode_dss_signature  # noqa: E402

from casaui_plain import webpush_crypto as wp  # noqa: E402

# RFC 8291, Appendix A.
PLAINTEXT = b"When I grow up, I want to be a watermelon"
SERVER_PRIVATE = "yfWPiYE-n46HLnH0KqZOF1fJJU3MYrct3AELtAQ-oRw"
RECEIVER_PUBLIC = "BCVxsr7N_eNgVRqvHtD0zTZsEc6-VV-JvLexhqUzORcxaOzi6-AYWXvTBHm4bjyPjs7Vd8pZGH6SRpkNtoIAiw4"
AUTH = "BTBZMqHH6r4Tts7J_aSIgg"
SALT = "DGv6ra1nlYgDCS1FRnbzlw"
BODY = (
    "DGv6ra1nlYgDCS1FRnbzlwAAEABBBP4z9KsN6nGRTbVYI_c7VJSPQTBtkgcy27mlmlMoZIIgDll6e3vCYLocInmYWAmS6TlzAC8wEqKK6PBru3jl"
    "7A_yl95bQpu6cVPTpK4Mqgkf1CXztLVBSt2Ks3oZwbuwXPXLWyouBWLVWGNWQexSgSxsj_Qulcy4a-fN"
)


def test_a_message_is_encrypted_as_rfc_8291_shows() -> None:
    server_key = ec.derive_private_key(int.from_bytes(wp.b64url_decode(SERVER_PRIVATE), "big"), ec.SECP256R1())
    body = wp.encrypt(PLAINTEXT, RECEIVER_PUBLIC, AUTH, salt=wp.b64url_decode(SALT), server_key=server_key)
    assert wp.b64url_encode(body) == BODY


def test_every_message_gets_its_own_key_and_salt() -> None:
    first = wp.encrypt(b"x", RECEIVER_PUBLIC, AUTH)
    second = wp.encrypt(b"x", RECEIVER_PUBLIC, AUTH)
    assert first[:16] != second[:16] and first[21:86] != second[21:86]


@pytest.mark.parametrize(
    ("p256dh", "auth"),
    [("AAAA", AUTH), (RECEIVER_PUBLIC, "AAAA"), ("B" + RECEIVER_PUBLIC[1:-2] + "AA", AUTH), ("***", AUTH)],
)
def test_keys_that_are_not_a_subscription_are_refused(p256dh: str, auth: str) -> None:
    with pytest.raises(wp.WebPushError):
        wp.encrypt(b"x", p256dh, auth)


def test_a_payload_too_long_for_a_push_service_is_refused() -> None:
    with pytest.raises(wp.WebPushError):
        wp.encrypt(b"x" * (wp.MAX_PAYLOAD + 1), RECEIVER_PUBLIC, AUTH)


def test_the_vapid_header_is_a_valid_es256_token_for_the_push_service() -> None:
    private = wp.generate_vapid_key()
    public = wp.vapid_public_key(private)
    header = wp.vapid_authorization(
        "https://web.push.apple.com/QGuQyavXutnMH?x=1", private, "https://casaui.example", 1_800_000_000
    )
    token, key = header.removeprefix("vapid t=").split(", k=")
    assert key == public and len(wp.b64url_decode(public)) == 65
    head, claims, signature = token.split(".")
    assert json.loads(wp.b64url_decode(head)) == {"typ": "JWT", "alg": "ES256"}
    assert json.loads(wp.b64url_decode(claims)) == {
        "aud": "https://web.push.apple.com",
        "exp": 1_800_000_000 + wp.VAPID_LIFETIME,
        "sub": "https://casaui.example",
    }
    raw = wp.b64url_decode(signature)
    verifier = ec.EllipticCurvePublicKey.from_encoded_point(ec.SECP256R1(), wp.b64url_decode(public))
    verifier.verify(
        encode_dss_signature(int.from_bytes(raw[:32], "big"), int.from_bytes(raw[32:], "big")),
        f"{head}.{claims}".encode(),
        ec.ECDSA(hashes.SHA256()),
    )


def test_only_an_https_endpoint_gets_a_token() -> None:
    with pytest.raises(wp.WebPushError):
        wp.vapid_authorization("http://push.example/x", wp.generate_vapid_key(), "https://a", 0)


def test_a_companion_notification_becomes_the_app_s_own() -> None:
    message, urgency, ttl = wp.push_message(
        {
            "title": "Întreținere plătită",
            "message": "669,85 lei.",
            "data": {
                "tag": "casaui_notify_ebloc_plata",
                "url": "/casaui/notificare-0123456789abcdef",
                "subtitle": "e-bloc.ro",
                "push": {"interruption-level": "passive"},
            },
        }
    )
    assert message == {
        "type": "show",
        "title": "Întreținere plătită",
        "body": "e-bloc.ro\n669,85 lei.",
        "tag": "casaui_notify_ebloc_plata",
        "url": "/casaui_app/?deschide=notificare-0123456789abcdef",
        "silent": True,
    }
    assert (urgency, ttl) == ("low", 7 * 24 * 3600)


def test_an_alarm_stays_on_screen_and_goes_first() -> None:
    message, urgency, _ttl = wp.push_message(
        {"title": "Fum", "message": "x", "data": {"url": "/casaui", "push": {"interruption-level": "critical"}, "ttl": 0}}
    )
    assert message["requireInteraction"] is True and message["url"] == "/casaui_app/"
    assert urgency == "high"


def test_clearing_a_notification_closes_it_in_the_app() -> None:
    message, _urgency, _ttl = wp.push_message({"message": "clear_notification", "data": {"tag": "casaui_r1_x"}})
    assert message == {"type": "clear", "tag": "casaui_r1_x"}
