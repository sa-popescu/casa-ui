/**
 * Copy for the baby monitor: the full-screen live camera view opened from the
 * navigation or from https://<ha>/casaui/bebe.
 *
 * The reconnect badge and the "tap for sound" button inside the picture come
 * from bebe-live-card itself, so they read exactly as they do on the Lovelace
 * page and are not in this catalog.
 */

export const babyMonitorTranslations = {
  it: {
    'babyMonitor.title': 'Bebè',
    'babyMonitor.back': 'Indietro',
    'babyMonitor.videoLabel': 'Immagine dal vivo della videocamera del bebè',
    'babyMonitor.status.waitingBridge': 'Connessione a Home Assistant…',
    'babyMonitor.status.loadingPlayer': 'Preparazione del player…',
    'babyMonitor.status.playerMissing': 'Il player WebRTC non è stato caricato da Home Assistant. Controlla l’integrazione WebRTC Camera.',
    'babyMonitor.status.bridgeOutdated': 'Il pannello Casa UI in Home Assistant è di una versione precedente e non può avviare la videocamera. Reinstalla Casa UI e riavvia Home Assistant.',
    'babyMonitor.status.notInPanel': 'La videocamera si avvia solo nel pannello Casa UI di Home Assistant.',
    'babyMonitor.status.basicPlayer': 'Player semplice: manca /local/bebe-live-card.js, quindi senza watchdog.',
    'babyMonitor.retry': 'Riprova',
  },
  en: {
    'babyMonitor.title': 'Baby',
    'babyMonitor.back': 'Back',
    'babyMonitor.videoLabel': 'Live picture from the baby camera',
    'babyMonitor.status.waitingBridge': 'Connecting to Home Assistant…',
    'babyMonitor.status.loadingPlayer': 'Preparing the player…',
    'babyMonitor.status.playerMissing': 'The WebRTC player could not be loaded from Home Assistant. Check the WebRTC Camera integration.',
    'babyMonitor.status.bridgeOutdated': 'The Casa UI panel in Home Assistant is an older version and cannot start the camera. Reinstall Casa UI and restart Home Assistant.',
    'babyMonitor.status.notInPanel': 'The camera only starts inside the Casa UI panel in Home Assistant.',
    'babyMonitor.status.basicPlayer': 'Basic player: /local/bebe-live-card.js is missing, so there is no watchdog.',
    'babyMonitor.retry': 'Try again',
  },
  fr: {
    'babyMonitor.title': 'Bébé',
    'babyMonitor.back': 'Retour',
    'babyMonitor.videoLabel': 'Image en direct de la caméra du bébé',
    'babyMonitor.status.waitingBridge': 'Connexion à Home Assistant…',
    'babyMonitor.status.loadingPlayer': 'Préparation du lecteur…',
    'babyMonitor.status.playerMissing': 'Le lecteur WebRTC n’a pas pu être chargé depuis Home Assistant. Vérifiez l’intégration WebRTC Camera.',
    'babyMonitor.status.bridgeOutdated': 'Le panneau Casa UI dans Home Assistant est une version plus ancienne et ne peut pas démarrer la caméra. Réinstallez Casa UI et redémarrez Home Assistant.',
    'babyMonitor.status.notInPanel': 'La caméra ne démarre que dans le panneau Casa UI de Home Assistant.',
    'babyMonitor.status.basicPlayer': 'Lecteur simple : /local/bebe-live-card.js est absent, donc sans surveillance.',
    'babyMonitor.retry': 'Réessayer',
  },
  ro: {
    'babyMonitor.title': 'Bebe',
    'babyMonitor.back': 'Înapoi',
    'babyMonitor.videoLabel': 'Imaginea live de la camera bebelușului',
    'babyMonitor.status.waitingBridge': 'Se conectează la Home Assistant…',
    'babyMonitor.status.loadingPlayer': 'Se pregătește playerul…',
    'babyMonitor.status.playerMissing': 'Playerul WebRTC nu a putut fi încărcat din Home Assistant. Verifică integrarea WebRTC Camera.',
    'babyMonitor.status.bridgeOutdated': 'Panoul Casa UI din Home Assistant e o versiune mai veche și nu poate porni camera. Reinstalează Casa UI și repornește Home Assistant.',
    'babyMonitor.status.notInPanel': 'Camera pornește doar în panoul Casa UI din Home Assistant.',
    'babyMonitor.status.basicPlayer': 'Player simplu: lipsește /local/bebe-live-card.js, deci fără watchdog.',
    'babyMonitor.retry': 'Încearcă din nou',
  },
} as const;

export default babyMonitorTranslations;
