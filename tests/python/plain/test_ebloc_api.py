"""The e-bloc.ro client (ebloc_api.py): what it reads from the portal's pages and answers.

The portal is a fake aiohttp server that answers like www.e-bloc.ro: a sign-in
form, a signed-in page with the JavaScript globals, and the ajax/*.php posts.
No network is touched.
"""

from __future__ import annotations

from typing import Any

import pytest

# ebloc_api.py imports aiohttp, which a Windows Python may not have.
pytest.importorskip("aiohttp", exc_type=ImportError)

import aiohttp  # noqa: E402
from aiohttp import web  # noqa: E402
from aiohttp.test_utils import TestServer  # noqa: E402

from casaui_plain import ebloc_api  # noqa: E402
from casaui_plain.ebloc_api import (  # noqa: E402
    EblocApartment,
    EblocAuthError,
    EblocClient,
    EblocSaveError,
    bani_to_lei,
    current_reading_month,
    index_to_thousandths,
    page_association_ids,
    page_csrf_token,
    page_global_values,
    parse_meters,
    parse_reading_months,
    parse_receipts,
    rows,
    thousandths_to_index,
)

SIGNED_IN_PAGE = """<html><head><script type="text/javascript">
var gPageId = 10;
gCSRF = "tok3n";
gIdAsocPageHome = new Array( "1024" );
gIdAsocIdApPageIndex = new Array( "1024_12", "2048_7" );
gIdAsocPageHomeAdmin = new Array();
</script></head><body>Bun venit</body></html>"""

LOGIN_PAGE = """<html><form action="index.php?" method="post" name="f">
<input name="pUser" id="pUser" type="text"><input name="pPass" id="pPass" type="password">
</form></html>"""


# --- Parsing ---------------------------------------------------------------


def test_amounts_come_in_bani_and_indexes_in_thousandths() -> None:
    assert bani_to_lei("42041") == 420.41
    assert bani_to_lei(-500) == -5.0
    assert bani_to_lei("") is None
    assert bani_to_lei("abc") is None
    assert thousandths_to_index("1234567") == 1234.567
    assert thousandths_to_index("") is None
    assert index_to_thousandths(123.4) == 123400
    assert index_to_thousandths(0.0015) == 2


def test_the_portal_lists_come_as_arrays_or_as_numbered_objects() -> None:
    assert rows([{"a": 1}, "x"]) == [{"a": 1}]
    assert rows({"2": {"n": 2}, "1": {"n": 1}, "10": {"n": 10}}) == [{"n": 1}, {"n": 2}, {"n": 10}]
    assert rows(None) == []


def test_the_signed_in_page_names_the_associations_and_the_token() -> None:
    assert page_csrf_token(SIGNED_IN_PAGE) == "tok3n"
    assert page_global_values(SIGNED_IN_PAGE, "gIdAsocIdApPageIndex") == ["1024_12", "2048_7"]
    assert page_global_values(SIGNED_IN_PAGE, "gIdAsocPageHomeAdmin") == []
    assert page_association_ids(SIGNED_IN_PAGE) == ["1024", "2048"]


def test_globals_written_one_element_at_a_time_are_read_too() -> None:
    html = "gIdAsocPageHome[ 0 ] = '77'; gIdAsocPageHome[ 1 ] = '78'; var gCSRF = new String( 'abc' );"
    assert page_association_ids(html) == ["77", "78"]
    assert page_csrf_token(html) == "abc"


def test_meters_keep_their_own_apartment_and_skip_the_header_row() -> None:
    payload = {
        "1": {"status": "ok"},
        "2": {"id_ap": "12", "id_contor": "5", "tip": "1", "titlu": "Apă rece baie",
              "index_vechi": "100250", "index_nou": "103500", "flag": "0", "data": "2026-11-28"},
        "3": {"id_ap": "12", "id_contor": "6", "tip": "2", "titlu": "Apă caldă baie",
              "index_vechi": "50000", "index_nou": "", "flag": "4", "data": ""},
        "4": {"id_ap": "13", "id_contor": "9", "tip": "1", "titlu": "Vecin"},
    }
    meters = parse_meters("12", payload)
    assert [meter.meter_id for meter in meters] == ["5", "6"]
    cold, hot = meters
    assert cold.previous_index == 100.25 and cold.current_index == 103.5
    assert cold.consumption == 3.25
    assert cold.read_on == "2026-11-28"
    assert hot.current_index is None and hot.consumption is None
    assert hot.estimated is True


def test_the_reading_month_is_the_open_one_else_the_latest() -> None:
    months = parse_reading_months(
        [
            {"luna": "2026-10", "open": "0"},
            {"luna": "2026-12", "open": "1", "citiri_contoare_inceput": "2026-12-01",
             "citiri_contoare_sfarsit": "2026-12-05"},
            {"luna": "2026-11", "open": "0"},
        ]
    )
    month = current_reading_month(months)
    assert month is not None and month.month == "2026-12" and month.closes_on == "2026-12-05"
    closed = [m for m in months if not m.open]
    assert current_reading_month(closed).month == "2026-11"
    assert current_reading_month([]) is None


def test_receipts_skip_the_zero_lines_and_come_newest_first() -> None:
    receipts = parse_receipts(
        {
            "1": {"numar": "10", "data": "2026-09-14", "suma": "35000"},
            "2": {"numar": "11", "data": "2026-10-15", "suma": "42041"},
            "3": {"numar": "", "data": "2026-10-16", "suma": "0"},
        }
    )
    assert [(r.number, r.date, r.amount) for r in receipts] == [
        ("11", "2026-10-15", 420.41),
        ("10", "2026-09-14", 350.0),
    ]


# --- The client against a fake portal ---------------------------------------


class FakePortal:
    """www.e-bloc.ro as far as the client goes: one account, one apartment."""

    def __init__(self) -> None:
        self.password = "secret"
        self.sessions: set[str] = set()
        self.posts: list[tuple[str, dict[str, str]]] = []
        self.save_answer = "ok"
        self.drop_next_session = False

    def _signed_in(self, request: web.Request) -> bool:
        if self.drop_next_session:
            self.drop_next_session = False
            self.sessions.clear()
        return request.cookies.get("PHPSESSID") in self.sessions

    async def index(self, request: web.Request) -> web.Response:
        response = web.Response(text="", content_type="text/html")
        session = request.cookies.get("PHPSESSID")
        if session is None:
            session = f"s{len(self.sessions) + 100}"
            response.set_cookie("PHPSESSID", session)
        if request.method == "POST":
            form = await request.post()
            if form.get("pUser") == "andrei@example.com" and form.get("pPass") == self.password:
                self.sessions.add(session)
        response.text = SIGNED_IN_PAGE if session in self.sessions else LOGIN_PAGE
        return response

    async def ajax(self, request: web.Request) -> web.Response:
        name = request.match_info["name"]
        form = {key: str(value) for key, value in (await request.post()).items()}
        self.posts.append((name, form))
        if not self._signed_in(request):
            if name == "AjaxSetIndex":
                return web.Response(text="nologin")
            return web.json_response({"1": {"status": "nologin"}})
        answers: dict[str, Any] = {
            "AjaxGetHomeAp": {"0": {"id_ap": "12", "titlu": "Ap. 12", "prefix_smart": ""}}
            if form.get("pIdAsoc") == "1024"
            else {"0": {"id_ap": "7", "titlu": "Ap. 7"}},
            "AjaxGetHomeApInfo": {"1": {
                "status": "ok", "datorie": "42041", "ultima_zi_plata": "2026-12-20",
                "luna_afisata": "2026-11", "luna_veche": "2026-10", "nr_pers_afisat": "3",
                "cod_client": "A1B2", "ap": "12", "contoare_citite": "0",
                "citire_contoare_start": "2026-12-01", "citire_contoare_end": "2026-12-05",
                "nivel_restanta": "1",
            }},
            "AjaxGetIndexLuni": {"1": {"luna": "2026-12", "open": "1"}},
            "AjaxGetIndexContoare": {"1": {"status": "ok"}, "2": {
                "id_ap": "12", "id_contor": "5", "tip": "1", "titlu": "Apă rece",
                "index_vechi": "100250", "index_nou": "", "flag": "0", "data": "",
            }},
            "AjaxGetPlatiChitante": [{"numar": "11", "data": "2026-10-15", "suma": "42041"}],
            "AjaxGetPlatiDatorii": [{"luna": "2026-11", "titlu": "Întreținere", "suma": "42041"}],
        }
        if name == "AjaxSetIndex":
            return web.Response(text=self.save_answer)
        if name not in answers:
            return web.Response(status=404)
        # The portal answers JSON as text/html, sometimes with a byte order mark.
        import json

        return web.Response(text="﻿" + json.dumps(answers[name]), content_type="text/html")


@pytest.fixture
async def portal(monkeypatch: pytest.MonkeyPatch):
    fake = FakePortal()
    app = web.Application()
    app.router.add_route("*", "/index.php", fake.index)
    app.router.add_post("/ajax/{name}.php", fake.ajax)
    server = TestServer(app)
    await server.start_server()
    base = str(server.make_url("")).rstrip("/")
    monkeypatch.setattr(ebloc_api, "BASE_URL", base)
    monkeypatch.setattr(ebloc_api, "LOGIN_URL", f"{base}/index.php")
    yield fake
    await server.close()


@pytest.fixture
async def session():
    # unsafe: the fake portal is at 127.0.0.1, whose cookies aiohttp drops otherwise.
    async with aiohttp.ClientSession(cookie_jar=aiohttp.CookieJar(unsafe=True)) as client_session:
        yield client_session


async def test_a_wrong_password_is_told_apart(portal: FakePortal, session: aiohttp.ClientSession) -> None:
    client = EblocClient(session, "andrei@example.com", "wrong")
    with pytest.raises(EblocAuthError):
        await client.apartments()


async def test_the_apartments_of_every_association(portal: FakePortal, session: aiohttp.ClientSession) -> None:
    client = EblocClient(session, "andrei@example.com", "secret")
    apartments = await client.apartments()
    assert apartments == [EblocApartment("1024", "12", "Ap. 12"), EblocApartment("2048", "7", "Ap. 7")]


async def test_an_apartment_reads_its_account_meters_and_payments(
    portal: FakePortal, session: aiohttp.ClientSession
) -> None:
    client = EblocClient(session, "andrei@example.com", "secret")
    data = await client.apartment_data(EblocApartment("1024", "12", "Ap. 12"))
    assert data.amount_due == 420.41
    assert data.payment_due_date == "2026-12-20"
    assert data.billed_month == "2026-11" and data.oldest_unpaid_month == "2026-10"
    assert data.declared_people == 3 and data.client_code == "A1B2"
    assert data.meters_submitted is False
    assert data.reading_month == "2026-12" and data.reading_open is True
    assert [(m.meter_id, m.previous_index, m.current_index) for m in data.meters] == [("5", 100.25, None)]
    assert data.receipts[0].amount == 420.41
    assert data.debts[0].month == "2026-11"
    assert ("AjaxGetIndexContoare", {"pIdAsoc": "1024", "pIdAp": "12", "pLuna": "2026-12"}) in portal.posts


async def test_an_ended_session_signs_in_again_once(portal: FakePortal, session: aiohttp.ClientSession) -> None:
    client = EblocClient(session, "andrei@example.com", "secret")
    apartment = EblocApartment("1024", "12", "Ap. 12")
    await client.apartment_data(apartment)
    portal.drop_next_session = True
    data = await client.apartment_data(apartment)
    assert data.amount_due == 420.41


async def test_an_index_is_sent_in_thousandths_with_the_token(
    portal: FakePortal, session: aiohttp.ClientSession
) -> None:
    client = EblocClient(session, "andrei@example.com", "secret")
    apartment = EblocApartment("1024", "12", "Ap. 12")
    data = await client.apartment_data(apartment)
    await client.submit_index(apartment, "2026-12", data.meters[0], 103.5)
    name, form = portal.posts[-1]
    assert name == "AjaxSetIndex"
    assert form == {
        "pIdAsoc": "1024", "pAp": "1", "pIdAp_1": "12", "pLuna": "2026-12", "pAp_1": "1",
        "pIdContor_1": "5", "pIndexNou_1": "103500", "pNumeContor_1": "Apă rece",
        "pIndecsi": "1", "pCSRF": "tok3n",
    }


async def test_a_refused_index_says_why(portal: FakePortal, session: aiohttp.ClientSession) -> None:
    client = EblocClient(session, "andrei@example.com", "secret")
    apartment = EblocApartment("1024", "12", "Ap. 12")
    data = await client.apartment_data(apartment)
    portal.save_answer = "data"
    with pytest.raises(EblocSaveError) as raised:
        await client.submit_index(apartment, "2026-12", data.meters[0], 103.5)
    assert raised.value.reason == "reading_closed"
