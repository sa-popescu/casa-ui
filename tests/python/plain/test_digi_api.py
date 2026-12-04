"""The DIGI client (digi_api.py): the sign-in steps and what it reads from the invoices page.

DIGI is a fake aiohttp server that answers like www.digi.ro: the sign-in form,
the page that asks for a code, the address choice, the invoices page and each
invoice's details. No network is touched.
"""

from __future__ import annotations

from typing import Any

import pytest

pytest.importorskip("aiohttp", exc_type=ImportError)

import aiohttp  # noqa: E402
from aiohttp import web  # noqa: E402
from aiohttp.test_utils import TestServer  # noqa: E402

from casaui_plain import digi_api  # noqa: E402
from casaui_plain.digi_api import (  # noqa: E402
    DigiAddress,
    DigiAuthError,
    DigiClient,
    DigiCodeError,
    DigiCodeMethod,
    DigiSignedOut,
    iso_date,
    parse_code_methods,
    parse_money,
)

PHONE = "0123456789abcdef0123456789abcdef"

TWO_FA_PAGE = f"""<html><form id="form-my-account-2fa">
<p>Vă vom trimite un cod de siguranță prin SMS la 07** *** 123.</p>
<input type="hidden" name="form-phone-number-confirm" value="{PHONE}">
<button>Trimite SMS</button></form></html>"""

ADDRESS_PAGE = """<html><form>
<input type="radio" name="address" id="a1" value="111"><label for="a1">Str. Sălaj 261, București</label>
<input type="radio" name="address" id="a2" value="222"><label for="a2">Str. Mare 1, Cluj</label>
</form></html>"""

INVOICES_PAGE = """<html>
<select id="invoice-address"><option id="address-111" value="111">Str. Sălaj 261, București</option></select>
<h2>Facturi curente</h2>
<div class="my-account-tbl-row" data-invoice-address="address-111">
  <div class="my-account-tbl-col select check"><button type="button" data-invoices-id="9002">Alege</button></div>
  <div class="my-account-tbl-col date">16.11.2026</div>
  <div class="my-account-tbl-col description">Factură servicii <span>16.12.2026</span></div>
  <div class="my-account-tbl-col amount">65,50 LEI</div>
</div>
<h2>Facturi achitate</h2>
<div class="my-account-tbl-row" data-invoice-address="address-111">
  <div class="my-account-tbl-col date">16.10.2026</div>
  <div class="my-account-tbl-col description">Factură servicii <span>16.11.2026</span></div>
  <div class="my-account-tbl-col amount">64,00 LEI</div>
</div>
<script id="client-invoices-cfg" type="application/json">[{"id": 9002}, {"id": 9001}]</script>
</html>"""

DETAILS = {
    "9002": """<div class="popup"><h3>Factura FDB-9002 din data de 16.11.2026</h3>
<div><span>Total</span><span>65.50 LEI</span></div><div><span>Rest</span><span>65.50 LEI</span></div>
<div><span>Status</span><span>Neachitata</span></div>
<a href="/my-account/invoices/pdf-download?id=9002">PDF</a>
<div class="popup-content-item"><div class="name">Internet fix</div><div class="price">45,00 LEI</div></div>
<div class="popup-content-item"><div class="name">Televiziune</div><div class="price">20,50 LEI</div></div></div>""",
    "9001": """<div class="popup"><h3>Factura FDB-9001 din data de 16.10.2026</h3>
<div><span>Total</span><span>64.00 LEI</span></div><div><span>Rest</span><span>0.00 LEI</span></div>
<div><span>Status</span><span>Achitata</span></div></div>""",
}


class FakeDigi:
    def __init__(self) -> None:
        self.codes_sent: list[dict[str, str]] = []
        self.chosen_address: str | None = None
        self.signed_in = False

    async def login(self, request: web.Request) -> web.Response:
        form = await request.post()
        if form.get("signin-input-email") == "andrei@example.com" and form.get("signin-input-password") == "secret":
            response = web.HTTPFound("/auth/2fa?redirectTo=%2F")
            response.set_cookie("DIGISESSID", "pending")
            raise response
        if request.method == "POST":
            raise web.HTTPFound("/auth/login?redirectTo=%2F")
        return web.Response(text="<form>login</form>", content_type="text/html")

    async def two_fa(self, request: web.Request) -> web.Response:
        return web.Response(text=TWO_FA_PAGE, content_type="text/html")

    async def send_code(self, request: web.Request) -> web.Response:
        self.codes_sent.append({key: str(value) for key, value in (await request.post()).items()})
        return web.json_response({"success": True})

    async def validate(self, request: web.Request) -> web.Response:
        form = await request.post()
        if form.get("code") != "123456" or form.get("phone") != PHONE:
            return web.json_response({"success": False, "message": "Cod greșit"})
        self.signed_in = True
        response = web.json_response({"success": True})
        response.set_cookie("DIGISESSID", "ok")
        return response

    async def address_select(self, request: web.Request) -> web.Response:
        return web.Response(text=ADDRESS_PAGE, content_type="text/html")

    async def address_confirm(self, request: web.Request) -> web.Response:
        self.chosen_address = str((await request.post()).get("address"))
        return web.json_response({"success": True})

    async def invoices(self, request: web.Request) -> web.Response:
        if request.cookies.get("DIGISESSID") != "ok":
            raise web.HTTPFound("/auth/login?redirectTo=%2F")
        return web.Response(text=INVOICES_PAGE, content_type="text/html")

    async def details(self, request: web.Request) -> web.Response:
        return web.Response(text=DETAILS[request.query["invoice_id"]], content_type="text/html")


@pytest.fixture
async def digi(monkeypatch: pytest.MonkeyPatch):
    fake = FakeDigi()
    app = web.Application()
    app.router.add_route("*", "/auth/login", fake.login)
    app.router.add_get("/auth/2fa", fake.two_fa)
    app.router.add_post("/api-post-2fa-send-code", fake.send_code)
    app.router.add_post("/api-post-2fa-validate-code", fake.validate)
    app.router.add_get("/auth/address-select", fake.address_select)
    app.router.add_post("/store/address-confirm-existing", fake.address_confirm)
    app.router.add_get("/my-account/invoices", fake.invoices)
    app.router.add_post("/my-account/invoices/details", fake.details)
    server = TestServer(app)
    await server.start_server()
    base = str(server.make_url("")).rstrip("/")
    for name, path in {
        "BASE_URL": "",
        "LOGIN_URL": "/auth/login?redirectTo=%2F",
        "TWO_FA_SEND_URL": "/api-post-2fa-send-code",
        "TWO_FA_VALIDATE_URL": "/api-post-2fa-validate-code",
        "ADDRESS_SELECT_URL": "/auth/address-select?redirectTo=%2F",
        "ADDRESS_CONFIRM_URL": "/store/address-confirm-existing",
        "INVOICES_URL": "/my-account/invoices",
    }.items():
        monkeypatch.setattr(digi_api, name, f"{base}{path}")
    yield fake
    await server.close()


def new_client() -> DigiClient:
    # unsafe: the fake is at 127.0.0.1, whose cookies aiohttp drops otherwise.
    return DigiClient(aiohttp.ClientSession(cookie_jar=aiohttp.CookieJar(unsafe=True)))


async def test_a_wrong_password_is_told_apart(digi: FakeDigi) -> None:
    client = new_client()
    try:
        with pytest.raises(DigiAuthError):
            await client.sign_in("andrei@example.com", "wrong")
    finally:
        await client.close()


async def test_the_whole_sign_in_then_the_invoices(digi: FakeDigi) -> None:
    client = new_client()
    try:
        methods = await client.sign_in("andrei@example.com", "secret")
        assert methods == [DigiCodeMethod(f"sms:{PHONE}", "")]
        await client.send_code(methods[0].method_id)
        assert digi.codes_sent == [{"action": "myAccount2FASend", "phone": PHONE}]

        with pytest.raises(DigiCodeError):
            await client.verify_code("000000")
        await client.verify_code(" 123456 ")

        addresses = await client.addresses()
        assert addresses == [
            DigiAddress("111", "Str. Sălaj 261, București"),
            DigiAddress("222", "Str. Mare 1, Cluj"),
        ]
        await client.choose_address("111")
        assert digi.chosen_address == "111"

        account = await client.account()
        current, paid = account.invoices
        assert (current.invoice_id, current.number, current.issue_date, current.due_date) == (
            "9002",
            "FDB-9002",
            "2026-11-16",
            "2026-12-16",
        )
        assert (current.amount, current.rest, current.unpaid, current.status) == (65.5, 65.5, True, "Neachitata")
        assert current.address == "Str. Sălaj 261, București"
        assert current.pdf_url and current.pdf_url.endswith("/my-account/invoices/pdf-download?id=9002")
        assert current.services == [{"name": "Internet fix", "amount": 45.0}, {"name": "Televiziune", "amount": 20.5}]
        assert (paid.invoice_id, paid.amount, paid.rest, paid.unpaid) == ("9001", 64.0, 0.0, False)
        assert account.amount_due == 65.5
        assert account.next_due_date == "2026-12-16"
        assert account.latest is current

        cookies = client.export_cookies()
        assert any(cookie["key"] == "DIGISESSID" and cookie["value"] == "ok" for cookie in cookies)
    finally:
        await client.close()

    # A restart: a new client on the kept cookies reads the invoices without a new code.
    resumed = new_client()
    try:
        resumed.import_cookies(cookies)
        assert (await resumed.account()).amount_due == 65.5
    finally:
        await resumed.close()


async def test_an_ended_session_asks_for_a_new_sign_in(digi: FakeDigi) -> None:
    client = new_client()
    try:
        with pytest.raises(DigiSignedOut):
            await client.account()
    finally:
        await client.close()


def test_the_code_page_offers_every_phone_and_the_e_mail() -> None:
    page = """<select name="form-my-account-2fa-send-phone">
    <option value="">Alege</option><option value="p1">07** *** 123</option><option value="p2">07** *** 456</option>
    </select><input type="hidden" name="form-email-confirm" value="m-token">"""
    methods = parse_code_methods(page)
    assert {key: value["label"] for key, value in methods.items()} == {
        "sms:p1": "07** *** 123",
        "sms:p2": "07** *** 456",
        "email": "",
    }
    assert methods["email"]["fields"] == {"form-email-confirm": "m-token"}


@pytest.mark.parametrize(
    ("text", "value"),
    [("65,50 LEI", 65.5), ("1.234,50", 1234.5), ("65.50", 65.5), ("120", 120.0), ("", None), ("LEI", None)],
)
def test_amounts(text: str, value: Any) -> None:
    assert parse_money(text) == value


def test_dates() -> None:
    assert iso_date("16.11.2026") == "2026-11-16"
    assert iso_date("1/2/2026") == "2026-02-01"
    assert iso_date("31.02.2026") is None
    assert iso_date(None) is None

