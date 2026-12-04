"""DIGI România's "Contul meu" (www.digi.ro/my-account), as its own pages talk to it.

DIGI has no public API. The website signs in with a form (auth/login), then
asks for a code it sends by SMS or e-mail (auth/2fa, api-post-2fa-send-code,
api-post-2fa-validate-code), then for the address the session works on
(auth/address-select). The invoices are a server-rendered page
(my-account/invoices) and each invoice's details a small HTML piece
(my-account/invoices/details). The session lives in cookies, for about three
months; it cannot be renewed without a new code, so the cookies are kept
(export_cookies / import_cookies) and the person signs in again only when
DIGI ends the session.

The sign-in steps, the form fields and the page patterns are adapted from
pant3ras/ha-digi-ro (MIT, (c) 2026 PanTeraS), itself adapted from
HAForgeLabs/utilitati_romania (MIT, (c) 2026 Marius Onițiu; portions
(c) Cristian Necrea). See THIRD_PARTY_NOTICES.md.

Nothing here imports Home Assistant, so the parsing is tested in the plain
layer (tests/python/plain/test_digi_api.py).
"""

from __future__ import annotations

import asyncio
from dataclasses import dataclass, field
from datetime import date
from html import unescape
import json
import logging
import re
from typing import Any
from urllib.parse import urljoin

import aiohttp
from yarl import URL

_LOGGER = logging.getLogger(__name__)

BASE_URL = "https://www.digi.ro"
LOGIN_URL = f"{BASE_URL}/auth/login?redirectTo=%2F"
TWO_FA_URL = f"{BASE_URL}/auth/2fa?redirectTo=%2F"
TWO_FA_SEND_URL = f"{BASE_URL}/api-post-2fa-send-code"
TWO_FA_VALIDATE_URL = f"{BASE_URL}/api-post-2fa-validate-code"
ADDRESS_SELECT_URL = f"{BASE_URL}/auth/address-select?redirectTo=%2F"
ADDRESS_CONFIRM_URL = f"{BASE_URL}/store/address-confirm-existing"
INVOICES_URL = f"{BASE_URL}/my-account/invoices"
DETAILS_URL = f"{BASE_URL}/my-account/invoices/details"
PAY_URL = f"{BASE_URL}/plata"
REQUEST_TIMEOUT = aiohttp.ClientTimeout(total=30)
# DIGI's edge answers browsers more willingly than unknown clients.
USER_AGENT = (
    "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 "
    "(KHTML, like Gecko) Chrome/146.0.0.0 Safari/537.36"
)
# The newest invoices of each address whose details (rest to pay, status,
# services) are read; the older ones keep the listing's amount and dates.
DETAILED_INVOICES = 4


class DigiError(Exception):
    """DIGI could not be reached or answered something unexpected."""


class DigiAuthError(DigiError):
    """The e-mail address or the password was refused."""


class DigiCodeError(DigiError):
    """The verification code could not be sent, or was refused."""


class DigiSignedOut(DigiError):
    """The saved session ended: a new sign-in (with a new code) is needed."""


@dataclass(frozen=True)
class DigiCodeMethod:
    """One way DIGI offers to send the code: an SMS to a phone, or an e-mail."""

    method_id: str
    label: str


@dataclass(frozen=True)
class DigiAddress:
    address_id: str
    label: str


@dataclass
class DigiInvoice:
    invoice_id: str
    address: str
    issue_date: str | None
    due_date: str | None
    description: str
    amount: float
    rest: float | None = None
    status: str | None = None
    number: str | None = None
    pdf_url: str | None = None
    services: list[dict[str, Any]] = field(default_factory=list)
    # In "Facturi curente" on the page, the ones still to pay.
    current: bool = False

    @property
    def unpaid(self) -> bool:
        if self.rest is not None:
            return self.rest > 0.004
        if self.status:
            return "neach" in self.status.lower()
        return self.current

    @property
    def to_pay(self) -> float:
        if not self.unpaid:
            return 0.0
        return self.rest if self.rest is not None else self.amount


@dataclass
class DigiAccountData:
    """The account as Casa UI shows it: newest invoice first."""

    invoices: list[DigiInvoice]

    @property
    def unpaid(self) -> list[DigiInvoice]:
        return [invoice for invoice in self.invoices if invoice.unpaid]

    @property
    def amount_due(self) -> float:
        return round(sum(invoice.to_pay for invoice in self.unpaid), 2)

    @property
    def next_due_date(self) -> str | None:
        dates = sorted(invoice.due_date for invoice in self.unpaid if invoice.due_date)
        return dates[0] if dates else None

    @property
    def latest(self) -> DigiInvoice | None:
        return self.invoices[0] if self.invoices else None

    @property
    def addresses(self) -> list[str]:
        return list(dict.fromkeys(invoice.address for invoice in self.invoices if invoice.address))


# ── Page patterns ────────────────────────────────────────────────────────────

RE_INPUT_TAG = re.compile(r"<input[^>]*>", re.I | re.S)
RE_ATTR = re.compile(r'([\w-]+)\s*=\s*(?:"([^"]*)"|\'([^\']*)\'|([^\s>]+))', re.I)
RE_LABEL_FOR = re.compile(r'<label[^>]+for=["\']([^"\']+)["\'][^>]*>(.*?)</label>', re.I | re.S)
RE_ADDRESS_OPTION = re.compile(r'<option[^>]+id=["\'](address-[^"\']+)["\'][^>]*>(.*?)</option>', re.I | re.S)
RE_SCRIPT_CFG = re.compile(r'<script[^>]+id=["\']client-invoices-cfg["\'][^>]*>(.*?)</script>', re.I | re.S)
_ROW_COLUMNS = (
    r'<div class=["\']my-account-tbl-col date["\']>\s*(.*?)\s*</div>\s*'
    r'<div class=["\']my-account-tbl-col description["\']>\s*(.*?)\s*<span>\s*(.*?)\s*</span>\s*</div>\s*'
    r'<div class=["\']my-account-tbl-col amount["\']>\s*(.*?)\s*</div>'
)
RE_ROW = re.compile(
    r'<div class=["\']my-account-tbl-row["\'][^>]*data-invoice-address=["\']([^"\']+)["\'][^>]*>\s*' + _ROW_COLUMNS,
    re.I | re.S,
)
RE_CURRENT_ROW = re.compile(
    r'<div class=["\']my-account-tbl-row["\'][^>]*data-invoice-address=["\']([^"\']+)["\'][^>]*>\s*'
    r'<div class=["\']my-account-tbl-col select check["\']>\s*'
    r'<button[^>]*data-invoices-id=["\'](\d+)["\'][^>]*>.*?</button>\s*</div>\s*' + _ROW_COLUMNS,
    re.I | re.S,
)
RE_DETAILS_TITLE = re.compile(r"Factura\s+([^<]+?)\s+din data de\s+([0-9.\-/]+)", re.I | re.S)
RE_PDF = re.compile(r'href=["\']([^"\']*?/my-account/invoices/pdf-download[^"\']+)["\']', re.I)
RE_SERVICE_ROW = re.compile(
    r'<div class=["\']popup-content-item["\']>\s*<div class=["\']name["\']>\s*(.*?)\s*</div>\s*'
    r'<div class=["\']price["\']>\s*(.*?)\s*</div>',
    re.I | re.S,
)
RE_MONEY_LABEL = re.compile(r">\s*(Total|Rest)\s*<.*?>\s*([0-9]+(?:(?:[.,]|&period;)[0-9]{2})?)\s*LEI", re.I | re.S)
RE_STATUS = re.compile(r">\s*Status\s*<.*?>\s*([^<]+)", re.I | re.S)
RE_HEX32 = re.compile(r"\b[a-f0-9]{32}\b", re.I)
RE_PHONE_PARAM = re.compile(
    r"(?:phone|form-phone-number-confirm|phone-number-confirm)[^a-f0-9]{0,40}([a-f0-9]{32})", re.I | re.S
)
RE_SELECT_BLOCK = re.compile(r'<select[^>]*(?:id|name)=["\']([^"\']+)["\'][^>]*>(.*?)</select>', re.I | re.S)
RE_OPTION_TAG = re.compile(r'<option[^>]*value=["\']([^"\']*)["\'][^>]*>(.*?)</option>', re.I | re.S)
RE_DATE = re.compile(r"(\d{1,2})[./-](\d{1,2})[./-](\d{4})")
SMS_WORDS = ("trimite sms", "codul primit prin sms", "cod de siguranță prin sms", "cod de siguranta prin sms")
PHONE_SELECTS = ("form-my-account-2fa-send-phone", "phone", "phone-number-confirm", "form-phone-number-confirm")


def clean_text(text: str) -> str:
    return re.sub(r"\s+", " ", unescape(re.sub(r"<[^>]+>", " ", text))).strip()


def parse_money(text: str | None) -> float | None:
    """'65,50 LEI', '1.234,50', '65.50' in lei."""
    if text is None:
        return None
    raw = re.sub(r"[^0-9,.\-]", "", unescape(text).replace("&period;", "."))
    if not raw or not re.search(r"\d", raw):
        return None
    if "," in raw and "." in raw:
        raw = raw.replace(".", "").replace(",", ".") if raw.rfind(",") > raw.rfind(".") else raw.replace(",", "")
    elif "," in raw:
        raw = raw.replace(",", ".")
    try:
        return round(float(raw), 2)
    except ValueError:
        return None


def iso_date(text: str | None) -> str | None:
    """'16.11.2026' (or 16/11/2026) as '2026-11-16'; None for anything else."""
    match = RE_DATE.search(text or "")
    if not match:
        return None
    day, month, year = (int(part) for part in match.groups())
    try:
        return date(year, month, day).isoformat()
    except ValueError:
        return None


def _attributes(tag: str) -> dict[str, str]:
    return {key.lower(): v1 or v2 or v3 or "" for key, v1, v2, v3 in RE_ATTR.findall(tag)}


def hidden_inputs(html: str) -> dict[str, str]:
    found: dict[str, str] = {}
    for tag in RE_INPUT_TAG.findall(html):
        attributes = _attributes(tag)
        if attributes.get("type", "").lower() == "hidden" and attributes.get("name"):
            found[attributes["name"]] = attributes.get("value", "")
    return found


def parse_code_methods(html: str) -> dict[str, dict[str, Any]]:
    """The ways the 2FA page offers to send the code, by id ('sms:<phone token>', 'email')."""
    methods: dict[str, dict[str, Any]] = {}
    hidden = hidden_inputs(html)

    phone: str | None = None
    for key, value in hidden.items():
        if ("phone" in key.lower() or "telefon" in key.lower()) and RE_HEX32.fullmatch(value or ""):
            phone = value
            break
    if phone is None and (match := RE_PHONE_PARAM.search(html)):
        phone = match.group(1)

    phones: list[tuple[str, str]] = []
    for select_name, body in RE_SELECT_BLOCK.findall(html):
        if select_name.lower() not in PHONE_SELECTS:
            continue
        for value, label in RE_OPTION_TAG.findall(body):
            value, label = value.strip(), clean_text(label)
            if value and label and (value, label) not in phones:
                phones.append((value, label))
    if phone is None and not phones and any(word in html.lower() for word in SMS_WORDS):
        tokens = list(dict.fromkeys(RE_HEX32.findall(html)))
        if len(tokens) == 1:
            phone = tokens[0]

    for value, label in phones:
        methods[f"sms:{value}"] = {"label": label, "kind": "sms", "phone": value, "fields": {}}
    if phone and not phones:
        methods[f"sms:{phone}"] = {"label": "", "kind": "sms", "phone": phone, "fields": {}}

    mail = next(((key, value) for key, value in hidden.items() if "mail" in key.lower() and value), None)
    if mail:
        methods["email"] = {"label": "", "kind": "email", "phone": None, "fields": {mail[0]: mail[1]}}
    return methods


def parse_addresses(html: str) -> list[DigiAddress]:
    """The addresses the address-select page offers (radio buttons, or the invoices filter)."""
    labels = {key: clean_text(value) for key, value in RE_LABEL_FOR.findall(html)}
    found: list[DigiAddress] = []
    for tag in RE_INPUT_TAG.findall(html):
        attributes = _attributes(tag)
        if attributes.get("type", "").lower() != "radio":
            continue
        value, label = attributes.get("value", ""), labels.get(attributes.get("id", ""), "")
        if value and label:
            found.append(DigiAddress(value, label))
    return found


def _section(html: str, start: str, end: str | None) -> str:
    begin = html.find(start)
    if begin == -1:
        return ""
    rest = html[begin:]
    if end and (stop := rest.find(end)) != -1:
        return rest[:stop]
    return rest


def parse_invoice_page(html: str) -> list[DigiInvoice]:
    """The invoices page's rows: the current ones (still to pay) and the paid archive."""
    names = {key: clean_text(label) for key, label in RE_ADDRESS_OPTION.findall(html)}

    def address(key: str) -> str:
        return names.get(key) or key.replace("address-", "").replace("_", " ").strip()

    invoices: list[DigiInvoice] = []
    current_ids: list[str] = []
    for key, invoice_id, issued, description, due, amount in RE_CURRENT_ROW.findall(
        _section(html, "Facturi curente", "Facturi achitate")
    ):
        current_ids.append(invoice_id)
        invoices.append(
            DigiInvoice(
                invoice_id=invoice_id,
                address=address(key),
                issue_date=iso_date(issued),
                due_date=iso_date(due),
                description=clean_text(description),
                amount=parse_money(amount) or 0.0,
                current=True,
            )
        )

    # The paid rows carry no id of their own; the page lists every id, in the
    # same order, in its client-invoices-cfg script (the current ones first).
    archive_ids: list[str] = []
    if config := RE_SCRIPT_CFG.search(html):
        try:
            listed = json.loads(unescape(config.group(1).strip()))
        except json.JSONDecodeError:
            listed = []
        remaining = list(current_ids)
        for item in listed if isinstance(listed, list) else []:
            invoice_id = str(item.get("id") or "") if isinstance(item, dict) else ""
            if not invoice_id:
                continue
            if invoice_id in remaining:
                remaining.remove(invoice_id)
                continue
            archive_ids.append(invoice_id)

    archive = _section(html, "Facturi achitate", None)
    for position, (key, issued, description, due, amount) in enumerate(RE_ROW.findall(archive)):
        if position >= len(archive_ids):
            break
        invoices.append(
            DigiInvoice(
                invoice_id=archive_ids[position],
                address=address(key),
                issue_date=iso_date(issued),
                due_date=iso_date(due),
                description=clean_text(description),
                amount=parse_money(amount) or 0.0,
            )
        )
    invoices.sort(key=lambda invoice: invoice.issue_date or "", reverse=True)
    return invoices


def apply_invoice_details(invoice: DigiInvoice, html: str) -> None:
    """The details piece of one invoice: its number, total, rest to pay, status, PDF and services."""
    text = unescape(html)
    if title := RE_DETAILS_TITLE.search(text):
        invoice.number = clean_text(title.group(1))
        invoice.issue_date = iso_date(title.group(2)) or invoice.issue_date
    money = {clean_text(label).lower(): parse_money(value) for label, value in RE_MONEY_LABEL.findall(html)}
    if money.get("total") is not None:
        invoice.amount = money["total"]  # type: ignore[assignment]
    if "rest" in money:
        invoice.rest = money["rest"]
    if status := RE_STATUS.search(text):
        invoice.status = clean_text(status.group(1)) or None
    if pdf := RE_PDF.search(text):
        invoice.pdf_url = urljoin(BASE_URL, pdf.group(1))
    invoice.services = [
        {"name": clean_text(name), "amount": parse_money(price)} for name, price in RE_SERVICE_ROW.findall(text)
    ]


def _signed_out(url: str) -> bool:
    return "/auth/" in url


class DigiClient:
    """One DIGI account: the sign-in steps, then the invoices, on a cookie jar of its own."""

    def __init__(self, session: aiohttp.ClientSession) -> None:
        self._session = session
        self._methods: dict[str, dict[str, Any]] = {}
        self._chosen: str | None = None

    async def close(self) -> None:
        await self._session.close()

    async def _request(self, method: str, url: str, *, ajax: bool = False, **kwargs: Any) -> tuple[str, str, int]:
        headers = {
            "User-Agent": USER_AGENT,
            "Accept-Language": "ro-RO,ro;q=0.9,en;q=0.7",
            "Referer": BASE_URL,
            "Origin": BASE_URL,
        }
        if "data" in kwargs:
            headers["Content-Type"] = "application/x-www-form-urlencoded; charset=UTF-8"
        if ajax:
            headers["X-Requested-With"] = "XMLHttpRequest"
        try:
            async with self._session.request(
                method, url, headers=headers, timeout=REQUEST_TIMEOUT, allow_redirects=True, **kwargs
            ) as response:
                return str(response.url), await response.text(errors="ignore"), response.status
        except (aiohttp.ClientError, asyncio.TimeoutError) as error:
            raise DigiError(f"DIGI could not be reached: {error}") from error

    # ── Cookies ──────────────────────────────────────────────────────────────

    def export_cookies(self) -> list[dict[str, str]]:
        return [
            {"key": cookie.key, "value": cookie.value, "domain": cookie["domain"] or "www.digi.ro", "path": cookie["path"] or "/"}
            for cookie in self._session.cookie_jar
        ]

    def import_cookies(self, cookies: list[dict[str, Any]] | None) -> None:
        jar = self._session.cookie_jar
        jar.clear()
        for item in cookies or []:
            key, domain = str(item.get("key") or ""), str(item.get("domain") or "").lstrip(".")
            if key and domain:
                jar.update_cookies({key: str(item.get("value", ""))}, response_url=URL(f"https://{domain}"))

    # ── Sign-in ──────────────────────────────────────────────────────────────

    async def sign_in(self, email: str, password: str) -> list[DigiCodeMethod] | None:
        """Sends the e-mail address and the password.

        Returns the ways DIGI offers to send the verification code, or None
        when it asked for none (the session is then signed in already).
        """
        self._session.cookie_jar.clear()
        self._methods, self._chosen = {}, None
        url, html, _status = await self._request(
            "POST",
            LOGIN_URL,
            data={
                "signin-input-app": "0",
                "signin-input-email": email,
                "signin-input-password": password,
                "signin-submit-button": "",
            },
        )
        if "/auth/2fa" in url:
            self._methods = parse_code_methods(html)
            if not self._methods:
                raise DigiError("DIGI asked for a code but offered no way to send it")
            return [DigiCodeMethod(method_id, info["label"]) for method_id, info in self._methods.items()]
        if "auth/login" in url:
            raise DigiAuthError("DIGI refused the e-mail address or the password")
        return None

    async def send_code(self, method_id: str) -> None:
        method = self._methods.get(method_id)
        if method is None:
            raise DigiCodeError("unknown method")
        payload = {"action": "myAccount2FASend", **method["fields"]}
        if method["phone"]:
            payload["phone"] = method["phone"]
        _url, _html, status = await self._request("POST", TWO_FA_SEND_URL, data=payload, ajax=True)
        if status >= 400:
            raise DigiCodeError(f"DIGI did not send the code (HTTP {status})")
        self._chosen = method_id

    async def verify_code(self, code: str) -> None:
        method = self._methods.get(self._chosen or "")
        if method is None:
            raise DigiCodeError("no code was sent")
        payload = {"action": "myAccount2FAVerify", **method["fields"], "code": code.strip()}
        if method["phone"]:
            payload["phone"] = method["phone"]
        _url, raw, status = await self._request("POST", TWO_FA_VALIDATE_URL, data=payload, ajax=True)
        try:
            answer = json.loads(raw) if raw.strip() else {}
        except json.JSONDecodeError:
            answer = {}
        if status >= 400 or (isinstance(answer, dict) and answer.get("success") is False):
            raise DigiCodeError("DIGI refused the code")

    async def addresses(self) -> list[DigiAddress]:
        _url, html, _status = await self._request("GET", ADDRESS_SELECT_URL)
        return parse_addresses(html)

    async def choose_address(self, address_id: str) -> None:
        _url, raw, status = await self._request(
            "POST", ADDRESS_CONFIRM_URL, data={"address": address_id, "order-btn-id": ""}, ajax=True
        )
        if status >= 400:
            raise DigiError(f"DIGI did not take the address (HTTP {status})")
        try:
            answer = json.loads(raw) if raw.strip() else {}
        except json.JSONDecodeError:
            return
        if isinstance(answer, dict) and answer.get("success") is False:
            raise DigiError("DIGI did not take the address")

    # ── Invoices ─────────────────────────────────────────────────────────────

    async def account(self) -> DigiAccountData:
        url, html, _status = await self._request("GET", INVOICES_URL)
        if _signed_out(url):
            raise DigiSignedOut("The DIGI session ended")
        invoices = parse_invoice_page(html)
        if not invoices and "my-account-tbl" not in html:
            raise DigiError("The DIGI invoices page has changed")
        seen: dict[str, int] = {}
        for invoice in invoices:
            seen[invoice.address] = seen.get(invoice.address, 0) + 1
            if invoice.current or seen[invoice.address] <= DETAILED_INVOICES:
                await self._read_details(invoice)
        return DigiAccountData(invoices)

    async def _read_details(self, invoice: DigiInvoice) -> None:
        path = f"/my-account/invoices/details?invoice_id={invoice.invoice_id}"
        try:
            url, html, status = await self._request(
                "POST", f"{BASE_URL}{path}", data={"url": path, "id": invoice.invoice_id}, ajax=True
            )
        except DigiError as error:
            _LOGGER.debug("DIGI invoice %s details: %s", invoice.invoice_id, error)
            return
        if status >= 400 or _signed_out(url):
            return
        apply_invoice_details(invoice, html)
