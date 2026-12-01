"""The e-bloc.ro building portal, as its own web pages talk to it.

e-bloc.ro has no public API. Its pages sign in with a form (index.php, fields
pUser and pPass), keep the session in the PHPSESSID cookie, and fetch their
data from ajax/*.php with form posts that name the association (pIdAsoc) and
the apartment (pIdAp). This module does the same, and turns the answers into
plain values: amounts in lei, meter indexes in their own unit, dates as text.

What the portal sends, as read from its own scripts (js/PageHome.js,
js/PageIndex.js, js/PagePlateste.js):

- Amounts are whole bani: 42041 is 420,41 lei.
- Meter indexes are whole thousandths: 1234567 is 1234,567 (m³ for water).
- Dates are YYYY-MM-DD and months YYYY-MM.
- A signed-out session answers {"1": {"status": "nologin"}} (or "nologin" as
  text for the posts that save something).
- Which associations and apartments an account sees is written into the signed
  in page as JavaScript globals, such as gIdAsocPageHome = ["1024"] and
  gIdAsocIdApPageIndex = ["1024_12"]; the posts that save something carry the
  page's gCSRF token.

Nothing here imports Home Assistant, so the parsing is tested in the plain
layer (tests/python/plain/test_ebloc_api.py).
"""

from __future__ import annotations

from dataclasses import dataclass, field
import json
import logging
import re
from typing import Any

import aiohttp

_LOGGER = logging.getLogger(__name__)

BASE_URL = "https://www.e-bloc.ro"
LOGIN_URL = f"{BASE_URL}/index.php"
REQUEST_TIMEOUT = aiohttp.ClientTimeout(total=30)
# The portal answers browsers; an unknown client gets the same pages, but a
# browser's name keeps it from being treated as a robot.
USER_AGENT = (
    "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) "
    "Chrome/130.0 Safari/537.36"
)

# The portal's answers when a save is refused (PageIndex.js, saveIndex).
INDEX_SAVE_ERRORS = {
    "nologin": "signed_out",
    "lock_sync": "busy",
    "readonly": "read_only",
    "data": "reading_closed",
    "nok": "portal_error",
    "minus": "negative_consumption",
}

# Meter type 128 has no index of its own (PageIndex.js skips it when it checks
# that every meter was read).
METER_TYPE_WITHOUT_INDEX = 128
# flag & 4: the index is an estimate, not a reading.
METER_FLAG_ESTIMATED = 4


class EblocError(Exception):
    """The portal could not be reached or answered something unexpected."""


class EblocAuthError(EblocError):
    """The e-mail address or the password was refused."""


class EblocSaveError(EblocError):
    """The portal refused to save an index; `reason` is a key of INDEX_SAVE_ERRORS' values."""

    def __init__(self, reason: str, message: str = "") -> None:
        super().__init__(message or reason)
        self.reason = reason


@dataclass(frozen=True)
class EblocApartment:
    """One apartment the account sees, in one association."""

    association_id: str
    apartment_id: str
    title: str

    @property
    def key(self) -> str:
        return f"{self.association_id}_{self.apartment_id}"


@dataclass
class EblocMeter:
    meter_id: str
    title: str
    meter_type: int
    previous_index: float | None
    current_index: float | None
    estimated: bool
    read_on: str | None

    @property
    def has_index(self) -> bool:
        return self.meter_type != METER_TYPE_WITHOUT_INDEX

    @property
    def consumption(self) -> float | None:
        if self.previous_index is None or self.current_index is None:
            return None
        return round(self.current_index - self.previous_index, 3)


@dataclass
class EblocReceipt:
    number: str | None
    date: str | None
    amount: float | None
    description: str | None


@dataclass
class EblocDebt:
    month: str | None
    title: str | None
    amount: float | None


@dataclass
class EblocReadingMonth:
    month: str
    opens_on: str | None
    closes_on: str | None
    open: bool


@dataclass
class EblocApartmentData:
    """Everything the integration shows about one apartment."""

    apartment: EblocApartment
    client_code: str | None = None
    apartment_label: str | None = None
    amount_due: float | None = None
    payment_due_date: str | None = None
    billed_month: str | None = None
    oldest_unpaid_month: str | None = None
    arrears_level: int | None = None
    declared_people: int | None = None
    meters_submitted: bool | None = None
    reading_opens_on: str | None = None
    reading_closes_on: str | None = None
    reading_month: str | None = None
    reading_open: bool = False
    meters: list[EblocMeter] = field(default_factory=list)
    receipts: list[EblocReceipt] = field(default_factory=list)
    debts: list[EblocDebt] = field(default_factory=list)


# --- Parsing ---------------------------------------------------------------


def _text(value: Any) -> str | None:
    if value is None:
        return None
    text = str(value).strip()
    return text or None


def bani_to_lei(value: Any) -> float | None:
    """42041 (bani, as the portal sends amounts) -> 420.41."""
    text = _text(value)
    if text is None:
        return None
    try:
        return round(int(text) / 100, 2)
    except ValueError:
        return None


def thousandths_to_index(value: Any) -> float | None:
    """1234567 (thousandths, as the portal sends indexes) -> 1234.567."""
    text = _text(value)
    if text is None:
        return None
    try:
        return round(int(text) / 1000, 3)
    except ValueError:
        return None


def index_to_thousandths(value: float) -> int:
    """1234.567 -> 1234567, the whole number the portal saves."""
    return int(round(float(value) * 1000))


def _int(value: Any) -> int | None:
    text = _text(value)
    if text is None:
        return None
    try:
        return int(text)
    except ValueError:
        return None


def _flag(value: Any) -> bool | None:
    text = _text(value)
    if text in ("1", "true", "True"):
        return True
    if text in ("0", "false", "False"):
        return False
    return None


def _date(value: Any) -> str | None:
    """Keeps a YYYY-MM-DD date and drops the portal's empty or zero dates."""
    text = _text(value)
    if text is None or not re.fullmatch(r"\d{4}-\d{2}-\d{2}", text) or text.startswith("0000"):
        return None
    return text


def _month(value: Any) -> str | None:
    text = _text(value)
    if text is None or not re.fullmatch(r"\d{4}-\d{2}", text) or text.startswith("0000"):
        return None
    return text


def rows(payload: Any) -> list[dict[str, Any]]:
    """The portal answers lists as JSON arrays or as objects keyed "0", "1", ...; both become a list in key order."""
    if isinstance(payload, list):
        return [row for row in payload if isinstance(row, dict)]
    if isinstance(payload, dict):
        def order(key: str) -> tuple[int, str]:
            return (int(key), "") if key.isdigit() else (1 << 30, key)

        return [payload[key] for key in sorted(payload, key=order) if isinstance(payload[key], dict)]
    return []


def is_signed_out(payload: Any) -> bool:
    if isinstance(payload, str):
        return payload.strip() == "nologin"
    return any(row.get("status") == "nologin" for row in rows(payload))


def parse_json(text: str) -> Any:
    """The portal's JSON, which may come with a byte order mark or as an empty body ("null")."""
    cleaned = text.lstrip("﻿").strip()
    if not cleaned:
        return None
    try:
        return json.loads(cleaned)
    except ValueError as error:
        raise EblocError(f"e-bloc.ro answered something that is not JSON: {cleaned[:120]!r}") from error


_GLOBAL_STATEMENT = r"{name}\s*(?:\[[^\]]*\])?\s*=\s*([^;]*);"


def page_global_values(html: str, name: str) -> list[str]:
    """The values a signed-in page assigns to one of its JavaScript globals.

    The page writes them either as one array (gIdAsocPageHome = new
    Array("1024", "2048");, or ["1024"]) or one element at a time
    (gIdAsocPageHome[0] = "1024";). Every quoted or bare token on the right of
    those statements is returned, in order and without repeats.
    """
    values: list[str] = []
    for match in re.finditer(_GLOBAL_STATEMENT.format(name=re.escape(name) + r"\b"), html):
        right = match.group(1)
        right = re.sub(r"\bnew\s+Array\b", "", right)
        for token in re.findall(r"\"([^\"]*)\"|'([^']*)'|([\w.-]+)", right):
            value = next((part for part in token if part), "")
            if value and value not in values and value not in ("null", "undefined", "String"):
                values.append(value)
    return values


def page_csrf_token(html: str) -> str | None:
    match = re.search(r"gCSRF\s*=\s*(?:new\s+String\s*\(\s*)?[\"']([^\"']+)[\"']", html)
    return match.group(1) if match else None


def page_association_ids(html: str) -> list[str]:
    """The associations the account sees, from the globals of a signed-in page."""
    found: list[str] = []
    for name in ("gIdAsocPageHome", "gIdAsocPageIndex", "gIdAsocPagePlateste", "gIdAsocPageAvizier"):
        for value in page_global_values(html, name):
            if value.isdigit() and value not in found:
                found.append(value)
    for name in ("gIdAsocIdApPageIndex", "gIdAsocIdApPagePlateste", "gIdAsocIdApPageAvizier"):
        for value in page_global_values(html, name):
            association = value.split("_", 1)[0]
            if association.isdigit() and association not in found:
                found.append(association)
    return found


def page_is_login_form(html: str) -> bool:
    """The page still asks for the password: the sign-in did not take."""
    return 'name="pPass"' in html and "gIdAsocPageHome" not in html


def parse_apartments(association_id: str, payload: Any) -> list[EblocApartment]:
    apartments: list[EblocApartment] = []
    for row in rows(payload):
        apartment_id = _text(row.get("id_ap"))
        if apartment_id is None:
            continue
        title = _text(row.get("titlu")) or f"Ap. {apartment_id}"
        apartments.append(EblocApartment(association_id, apartment_id, title))
    return apartments


def _first_row(payload: Any) -> dict[str, Any]:
    if isinstance(payload, dict) and isinstance(payload.get("1"), dict):
        return payload["1"]
    found = rows(payload)
    return found[0] if found else {}


def apply_home_info(data: EblocApartmentData, payload: Any) -> None:
    """AjaxGetHomeApInfo: the amount due, the payment day, the months and the meter reading window."""
    info = _first_row(payload)
    data.client_code = _text(info.get("cod_client"))
    data.apartment_label = _text(info.get("ap"))
    data.amount_due = bani_to_lei(info.get("datorie"))
    data.payment_due_date = _date(info.get("ultima_zi_plata"))
    data.billed_month = _month(info.get("luna_afisata"))
    data.oldest_unpaid_month = _month(info.get("luna_veche"))
    data.arrears_level = _int(info.get("nivel_restanta"))
    data.declared_people = _int(info.get("nr_pers_afisat"))
    data.meters_submitted = _flag(info.get("contoare_citite"))
    data.reading_opens_on = _date(info.get("citire_contoare_start"))
    data.reading_closes_on = _date(info.get("citire_contoare_end"))


def parse_reading_months(payload: Any) -> list[EblocReadingMonth]:
    months: list[EblocReadingMonth] = []
    for row in rows(payload):
        month = _month(row.get("luna"))
        if month is None:
            continue
        months.append(
            EblocReadingMonth(
                month=month,
                opens_on=_date(row.get("citiri_contoare_inceput")),
                closes_on=_date(row.get("citiri_contoare_sfarsit")),
                open=bool(_flag(row.get("open"))),
            )
        )
    return months


def current_reading_month(months: list[EblocReadingMonth]) -> EblocReadingMonth | None:
    """The month whose indexes are being collected: the open one, else the latest."""
    for month in months:
        if month.open:
            return month
    return max(months, key=lambda month: month.month) if months else None


def parse_meters(apartment_id: str, payload: Any) -> list[EblocMeter]:
    meters: list[EblocMeter] = []
    for row in rows(payload):
        meter_id = _text(row.get("id_contor"))
        if meter_id is None or _text(row.get("id_ap")) not in (None, apartment_id):
            continue
        flag = _int(row.get("flag")) or 0
        meters.append(
            EblocMeter(
                meter_id=meter_id,
                title=_text(row.get("titlu")) or f"Contor {meter_id}",
                meter_type=_int(row.get("tip")) or 0,
                previous_index=thousandths_to_index(row.get("index_vechi")),
                current_index=thousandths_to_index(row.get("index_nou")),
                estimated=bool(flag & METER_FLAG_ESTIMATED),
                read_on=_date(row.get("data")),
            )
        )
    return meters


def parse_receipts(payload: Any) -> list[EblocReceipt]:
    """AjaxGetPlatiChitante, newest first; the zero lines the portal's page skips are skipped too."""
    receipts: list[EblocReceipt] = []
    for row in rows(payload):
        amount = bani_to_lei(row.get("suma"))
        if not amount:
            continue
        receipts.append(
            EblocReceipt(
                number=_text(row.get("numar")),
                date=_date(row.get("data")),
                amount=amount,
                description=_text(row.get("descriere")),
            )
        )
    receipts.sort(key=lambda receipt: receipt.date or "", reverse=True)
    return receipts


def parse_debts(payload: Any) -> list[EblocDebt]:
    debts: list[EblocDebt] = []
    for row in rows(payload):
        amount = bani_to_lei(row.get("suma"))
        if not amount:
            continue
        debts.append(
            EblocDebt(
                month=_month(row.get("luna")),
                title=_text(row.get("titlu")) or _text(row.get("descriere")),
                amount=amount,
            )
        )
    return debts


# --- The client ------------------------------------------------------------


class EblocClient:
    """One signed-in account. Give it a session with a cookie jar of its own."""

    def __init__(self, session: aiohttp.ClientSession, username: str, password: str) -> None:
        self._session = session
        self._username = username
        self._password = password
        self._signed_in = False
        self._csrf: str | None = None
        self._association_ids: list[str] = []

    async def close(self) -> None:
        if not self._session.closed:
            await self._session.close()

    @property
    def association_ids(self) -> list[str]:
        return list(self._association_ids)

    async def _request(self, method: str, url: str, data: dict[str, Any] | None = None) -> str:
        headers = {"User-Agent": USER_AGENT, "Referer": LOGIN_URL}
        if url != LOGIN_URL and not url.startswith(f"{LOGIN_URL}?"):
            headers["X-Requested-With"] = "XMLHttpRequest"
        try:
            async with self._session.request(
                method, url, data=data, headers=headers, timeout=REQUEST_TIMEOUT
            ) as response:
                if response.status >= 400:
                    raise EblocError(f"e-bloc.ro answered HTTP {response.status} for {url}")
                body = await response.read()
        except (aiohttp.ClientError, TimeoutError) as error:
            raise EblocError(f"e-bloc.ro could not be reached: {error}") from error
        return body.decode("utf-8", errors="replace")

    async def login(self) -> None:
        """Signs in and reads the associations and the token from the signed-in page."""
        self._signed_in = False
        # The first visit hands out the session cookie the form is posted with.
        await self._request("GET", LOGIN_URL)
        html = await self._request(
            "POST", f"{LOGIN_URL}?", data={"pUser": self._username, "pPass": self._password}
        )
        if "gIdAsocPageHome" not in html and "gCSRF" not in html:
            # Some sign-ins answer with a redirect page; the home page has the globals.
            html = await self._request("GET", LOGIN_URL)
        if page_is_login_form(html):
            raise EblocAuthError("e-bloc.ro refused the e-mail address or the password")
        self._csrf = page_csrf_token(html)
        self._association_ids = page_association_ids(html)
        if not self._association_ids:
            _LOGGER.debug("e-bloc.ro signed-in page without association ids: %s", html[:2000])
            raise EblocError("e-bloc.ro signed in, but its page names no association")
        self._signed_in = True

    async def _post_json(self, endpoint: str, data: dict[str, Any]) -> Any:
        """Posts to ajax/<endpoint>.php, signing in again once if the session ended."""
        if not self._signed_in:
            await self.login()
        url = f"{BASE_URL}/ajax/{endpoint}.php"
        payload = parse_json(await self._request("POST", url, data=data))
        if is_signed_out(payload):
            await self.login()
            payload = parse_json(await self._request("POST", url, data=data))
            if is_signed_out(payload):
                raise EblocAuthError("e-bloc.ro ended the session right after signing in")
        return payload

    async def apartments(self) -> list[EblocApartment]:
        if not self._signed_in:
            await self.login()
        found: list[EblocApartment] = []
        for association_id in self._association_ids:
            payload = await self._post_json("AjaxGetHomeAp", {"pIdAsoc": association_id})
            found.extend(parse_apartments(association_id, payload))
        return found

    async def apartment_data(self, apartment: EblocApartment) -> EblocApartmentData:
        """Reads everything about one apartment. The meters and the payments are optional on the portal's side."""
        params = {"pIdAsoc": apartment.association_id, "pIdAp": apartment.apartment_id}
        data = EblocApartmentData(apartment=apartment)
        apply_home_info(data, await self._post_json("AjaxGetHomeApInfo", params))

        try:
            months = parse_reading_months(
                await self._post_json("AjaxGetIndexLuni", {"pIdAsoc": apartment.association_id})
            )
            month = current_reading_month(months)
            if month is not None:
                data.reading_month = month.month
                data.reading_open = month.open
                data.reading_opens_on = data.reading_opens_on or month.opens_on
                data.reading_closes_on = data.reading_closes_on or month.closes_on
                data.meters = parse_meters(
                    apartment.apartment_id,
                    await self._post_json("AjaxGetIndexContoare", {**params, "pLuna": month.month}),
                )
        except EblocAuthError:
            raise
        except EblocError as error:
            # An association that does not collect indexes online has no meters page.
            _LOGGER.debug("e-bloc.ro meters unavailable for %s: %s", apartment.key, error)

        try:
            data.receipts = parse_receipts(await self._post_json("AjaxGetPlatiChitante", params))
            data.debts = parse_debts(await self._post_json("AjaxGetPlatiDatorii", params))
        except EblocAuthError:
            raise
        except EblocError as error:
            _LOGGER.debug("e-bloc.ro payments unavailable for %s: %s", apartment.key, error)
        return data

    async def submit_index(
        self, apartment: EblocApartment, month: str, meter: EblocMeter, value: float
    ) -> None:
        """Saves the new index of one meter, as the meters page's Save button does."""
        if not self._signed_in or self._csrf is None:
            await self.login()
        data = {
            "pIdAsoc": apartment.association_id,
            "pAp": "1",
            "pIdAp_1": apartment.apartment_id,
            "pLuna": month,
            "pAp_1": "1",
            "pIdContor_1": meter.meter_id,
            "pIndexNou_1": str(index_to_thousandths(value)),
            "pNumeContor_1": meter.title,
            "pIndecsi": "1",
            "pCSRF": self._csrf or "",
        }
        url = f"{BASE_URL}/ajax/AjaxSetIndex.php"
        answer = (await self._request("POST", url, data=data)).strip()
        if answer == "nologin":
            await self.login()
            data["pCSRF"] = self._csrf or ""
            answer = (await self._request("POST", url, data=data)).strip()
        reason = INDEX_SAVE_ERRORS.get(answer)
        if reason is not None:
            raise EblocSaveError(reason, f"e-bloc.ro refused the index: {answer}")
