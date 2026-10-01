/**
 * Copy for the phone shell: badge counts read aloud, and the Home search sheet.
 *
 * Counted phrases come in the three forms Intl.PluralRules names (one, few,
 * other), which is what Romanian needs for "de" from 20 up; the other
 * languages repeat the plural where they have no "few".
 */

export const shellTranslations = {
  it: {
    'shell.badge.toLookAt': '{count} da vedere',
    'shell.search.keyboardHint': 'La freccia giù porta ai risultati.',
    'shell.search.results.one': '{count} risultato',
    'shell.search.results.few': '{count} risultati',
    'shell.search.results.other': '{count} risultati',
    'shell.search.truncated.one': 'È mostrato solo il primo dispositivo su {total}. Scrivi più lettere del nome per restringere l’elenco.',
    'shell.search.truncated.few': 'Sono mostrati solo i primi {count} dispositivi su {total}. Scrivi più lettere del nome per restringere l’elenco.',
    'shell.search.truncated.other': 'Sono mostrati solo i primi {count} dispositivi su {total}. Scrivi più lettere del nome per restringere l’elenco.',
  },
  en: {
    'shell.badge.toLookAt': '{count} to look at',
    'shell.search.keyboardHint': 'Down arrow moves to the results.',
    'shell.search.results.one': '{count} result',
    'shell.search.results.few': '{count} results',
    'shell.search.results.other': '{count} results',
    'shell.search.truncated.one': 'Only the first device of {total} is shown. Type more of the name to narrow the list.',
    'shell.search.truncated.few': 'Only the first {count} devices of {total} are shown. Type more of the name to narrow the list.',
    'shell.search.truncated.other': 'Only the first {count} devices of {total} are shown. Type more of the name to narrow the list.',
  },
  fr: {
    'shell.badge.toLookAt': '{count} à voir',
    'shell.search.keyboardHint': 'La flèche vers le bas mène aux résultats.',
    'shell.search.results.one': '{count} résultat',
    'shell.search.results.few': '{count} résultats',
    'shell.search.results.other': '{count} résultats',
    'shell.search.truncated.one': 'Seul le premier appareil sur {total} est affiché. Tapez davantage du nom pour affiner la liste.',
    'shell.search.truncated.few': 'Seuls les {count} premiers appareils sur {total} sont affichés. Tapez davantage du nom pour affiner la liste.',
    'shell.search.truncated.other': 'Seuls les {count} premiers appareils sur {total} sont affichés. Tapez davantage du nom pour affiner la liste.',
  },
  ro: {
    'shell.badge.toLookAt': '{count} de văzut',
    'shell.search.keyboardHint': 'Săgeata în jos te duce la rezultate.',
    'shell.search.results.one': '{count} rezultat',
    'shell.search.results.few': '{count} rezultate',
    'shell.search.results.other': '{count} de rezultate',
    'shell.search.truncated.one': 'Se vede doar primul dispozitiv din {total}. Scrie mai mult din nume ca să restrângi lista.',
    'shell.search.truncated.few': 'Se văd doar primele {count} dispozitive din {total}. Scrie mai mult din nume ca să restrângi lista.',
    'shell.search.truncated.other': 'Se văd doar primele {count} de dispozitive din {total}. Scrie mai mult din nume ca să restrângi lista.',
  },
} as const;

export default shellTranslations;
