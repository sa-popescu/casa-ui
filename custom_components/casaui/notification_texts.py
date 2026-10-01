"""The words of Casa UI's push notifications, in Home Assistant's own language.

The integration sends notifications with the app closed, so the texts cannot
come from the dashboard's catalogs: they are kept here in the four languages
Casa UI speaks, and the server language (hass.config.language) picks one.
Anything else falls back to English. Romanian speaks to the reader with "tu".
"""

from __future__ import annotations

from collections.abc import Mapping
import re

PLACEHOLDER = re.compile(r"\{([a-z_]+)\}")
LANGUAGES = ("ro", "en", "it", "fr")
FALLBACK_LANGUAGE = "en"

TEXTS: dict[str, dict[str, str]] = {
    "ro": {
        "title.left_open": "Ceva a rămas deschis",
        "title.left_on": "Ceva a rămas pornit",
        "title.unavailable": "Un dispozitiv nu mai răspunde",
        "title.low_battery": "Baterie descărcată",
        "title.safety": "Alarmă de siguranță",
        "title.safety.moisture": "Scurgere de apă",
        "title.safety.smoke": "Fum detectat",
        "title.safety.carbon_monoxide": "Monoxid de carbon",
        "title.safety.gas": "Gaz detectat",
        "title.custom": "Casa UI",
        "title.test": "Casa UI",
        "message.left_open": "{name}: deschis de {duration}.",
        "message.left_on_duration": "{name}: pornit de {duration}.",
        "message.left_on_away": "{name}: pornit, deși nu e nimeni acasă.",
        "message.unavailable": "{device} nu mai răspunde de {duration}.",
        "message.low_battery_level": "{device}: baterie {level} %.",
        "message.low_battery": "{device}: bateria e aproape descărcată.",
        "message.safety": "{name} a dat alarma. Verifică imediat.",
        "message.custom_duration": "{name}: {state} de {duration}.",
        "message.custom_now": "{name}: {state}.",
        "message.test": "Notificare de test de la Casa UI. Apasă „Am primit” ca să verifici butoanele.",
        "button.close": "Închide",
        "button.off": "Oprește",
        "button.on": "Pornește",
        "button.lock": "Încuie",
        "button.snooze": "Amână 1 h",
        "button.ack": "Am văzut",
        "button.test": "Am primit",
        "unit.minute.one": "{count} minut",
        "unit.minute.few": "{count} minute",
        "unit.minute.other": "{count} de minute",
        "unit.hour.one": "{count} oră",
        "unit.hour.few": "{count} ore",
        "unit.hour.other": "{count} de ore",
        "unit.hours_minutes": "{hours} h {minutes} min",
    },
    "en": {
        "title.left_open": "Something was left open",
        "title.left_on": "Something was left on",
        "title.unavailable": "A device stopped answering",
        "title.low_battery": "Low battery",
        "title.safety": "Safety alarm",
        "title.safety.moisture": "Water leak",
        "title.safety.smoke": "Smoke detected",
        "title.safety.carbon_monoxide": "Carbon monoxide",
        "title.safety.gas": "Gas detected",
        "title.custom": "Casa UI",
        "title.test": "Casa UI",
        "message.left_open": "{name}: open for {duration}.",
        "message.left_on_duration": "{name}: on for {duration}.",
        "message.left_on_away": "{name}: on while nobody is home.",
        "message.unavailable": "{device} has not answered for {duration}.",
        "message.low_battery_level": "{device}: battery at {level} %.",
        "message.low_battery": "{device}: the battery is almost empty.",
        "message.safety": "{name} raised the alarm. Check it now.",
        "message.custom_duration": "{name}: {state} for {duration}.",
        "message.custom_now": "{name}: {state}.",
        "message.test": "A test notification from Casa UI. Press “Got it” to check the buttons.",
        "button.close": "Close",
        "button.off": "Turn off",
        "button.on": "Turn on",
        "button.lock": "Lock",
        "button.snooze": "Snooze 1 h",
        "button.ack": "Seen",
        "button.test": "Got it",
        "unit.minute.one": "{count} minute",
        "unit.minute.few": "{count} minutes",
        "unit.minute.other": "{count} minutes",
        "unit.hour.one": "{count} hour",
        "unit.hour.few": "{count} hours",
        "unit.hour.other": "{count} hours",
        "unit.hours_minutes": "{hours} h {minutes} min",
    },
    "it": {
        "title.left_open": "Qualcosa è rimasto aperto",
        "title.left_on": "Qualcosa è rimasto acceso",
        "title.unavailable": "Un dispositivo non risponde più",
        "title.low_battery": "Batteria scarica",
        "title.safety": "Allarme di sicurezza",
        "title.safety.moisture": "Perdita d’acqua",
        "title.safety.smoke": "Fumo rilevato",
        "title.safety.carbon_monoxide": "Monossido di carbonio",
        "title.safety.gas": "Gas rilevato",
        "title.custom": "Casa UI",
        "title.test": "Casa UI",
        "message.left_open": "{name}: aperto da {duration}.",
        "message.left_on_duration": "{name}: acceso da {duration}.",
        "message.left_on_away": "{name}: acceso mentre non c’è nessuno in casa.",
        "message.unavailable": "{device} non risponde da {duration}.",
        "message.low_battery_level": "{device}: batteria al {level} %.",
        "message.low_battery": "{device}: la batteria è quasi scarica.",
        "message.safety": "{name} ha dato l’allarme. Controlla subito.",
        "message.custom_duration": "{name}: {state} da {duration}.",
        "message.custom_now": "{name}: {state}.",
        "message.test": "Una notifica di prova da Casa UI. Premi “Ricevuta” per provare i pulsanti.",
        "button.close": "Chiudi",
        "button.off": "Spegni",
        "button.on": "Accendi",
        "button.lock": "Blocca",
        "button.snooze": "Rimanda di 1 h",
        "button.ack": "Visto",
        "button.test": "Ricevuta",
        "unit.minute.one": "{count} minuto",
        "unit.minute.few": "{count} minuti",
        "unit.minute.other": "{count} minuti",
        "unit.hour.one": "{count} ora",
        "unit.hour.few": "{count} ore",
        "unit.hour.other": "{count} ore",
        "unit.hours_minutes": "{hours} h {minutes} min",
    },
    "fr": {
        "title.left_open": "Quelque chose est resté ouvert",
        "title.left_on": "Quelque chose est resté allumé",
        "title.unavailable": "Un appareil ne répond plus",
        "title.low_battery": "Batterie faible",
        "title.safety": "Alarme de sécurité",
        "title.safety.moisture": "Fuite d’eau",
        "title.safety.smoke": "Fumée détectée",
        "title.safety.carbon_monoxide": "Monoxyde de carbone",
        "title.safety.gas": "Gaz détecté",
        "title.custom": "Casa UI",
        "title.test": "Casa UI",
        "message.left_open": "{name} : ouvert depuis {duration}.",
        "message.left_on_duration": "{name} : allumé depuis {duration}.",
        "message.left_on_away": "{name} : allumé alors que personne n’est à la maison.",
        "message.unavailable": "{device} ne répond plus depuis {duration}.",
        "message.low_battery_level": "{device} : batterie à {level} %.",
        "message.low_battery": "{device} : la batterie est presque vide.",
        "message.safety": "{name} a donné l’alarme. Vérifie tout de suite.",
        "message.custom_duration": "{name} : {state} depuis {duration}.",
        "message.custom_now": "{name} : {state}.",
        "message.test": "Une notification de test de Casa UI. Appuie sur « Reçu » pour essayer les boutons.",
        "button.close": "Fermer",
        "button.off": "Éteindre",
        "button.on": "Allumer",
        "button.lock": "Verrouiller",
        "button.snooze": "Reporter d’1 h",
        "button.ack": "Vu",
        "button.test": "Reçu",
        "unit.minute.one": "{count} minute",
        "unit.minute.few": "{count} minutes",
        "unit.minute.other": "{count} minutes",
        "unit.hour.one": "{count} heure",
        "unit.hour.few": "{count} heures",
        "unit.hour.other": "{count} heures",
        "unit.hours_minutes": "{hours} h {minutes} min",
    },
}


def resolve_language(language: str | None) -> str:
    """Home Assistant's language ("ro", "en-GB") as one of LANGUAGES."""
    base = (language or "").split("-", 1)[0].split("_", 1)[0].lower()
    return base if base in TEXTS else FALLBACK_LANGUAGE


def plural_form(language: str, count: int) -> str:
    """The plural category a count takes: "one", "few" or "other".

    Romanian says "1 minut", "5 minute", "20 de minute"; French treats 0 like
    1; English and Italian only tell one from the rest.
    """
    if language == "ro":
        if count == 1:
            return "one"
        remainder = count % 100
        return "few" if count == 0 or 1 <= remainder <= 19 else "other"
    if language == "fr":
        return "one" if count in (0, 1) else "other"
    return "one" if count == 1 else "other"


def text(language: str, key: str, values: Mapping[str, object] | None = None) -> str:
    catalog = TEXTS.get(language, TEXTS[FALLBACK_LANGUAGE])
    template = catalog.get(key) or TEXTS[FALLBACK_LANGUAGE].get(key) or key
    if not values:
        return template
    # One pass over the template only: a device name that itself contains
    # "{duration}" or stray braces is inserted as it is, never expanded.
    return PLACEHOLDER.sub(
        lambda match: str(values[match.group(1)]) if match.group(1) in values else match.group(0),
        template,
    )


def format_duration(language: str, minutes: int) -> str:
    """ "30 de minute", "2 ore", "1 h 30 min" in the chosen language."""
    minutes = max(0, int(minutes))
    if minutes < 60:
        return text(language, f"unit.minute.{plural_form(language, minutes)}", {"count": minutes})
    hours, rest = divmod(minutes, 60)
    if rest == 0:
        return text(language, f"unit.hour.{plural_form(language, hours)}", {"count": hours})
    return text(language, "unit.hours_minutes", {"hours": hours, "minutes": rest})
