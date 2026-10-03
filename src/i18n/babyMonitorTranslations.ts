/**
 * Copy for the baby monitor: the full-screen live camera view opened from the
 * navigation or from https://<ha>/casaui/bebe.
 *
 * The reconnect badge and the "tap for sound" button inside the picture come
 * from bebe-live-card itself, so they read exactly as they do on the Lovelace
 * page and are not in this catalog.
 *
 * Parents read the status lines, so they stay in plain words. The technical
 * cause, for whoever looks after Home Assistant, sits in the matching
 * `…Detail` key, shown only behind "Details".
 */

export const babyMonitorTranslations = {
  it: {
    'babyMonitor.title': 'Bebè',
    'babyMonitor.back': 'Indietro',
    'babyMonitor.live.live': 'LIVE',
    'babyMonitor.live.connecting': 'Connessione…',
    'babyMonitor.live.stalled': 'Immagine ferma da {seconds} s',
    'babyMonitor.live.stalledShort': 'Immagine ferma',
    'babyMonitor.live.latency': '~{ms} ms',
    'babyMonitor.videoLabel': 'Immagine dal vivo della videocamera del bebè',
    'babyMonitor.details': 'Dettagli',
    'babyMonitor.status.waitingBridge': 'Connessione a Home Assistant…',
    'babyMonitor.status.loadingPlayer': 'Avvio della videocamera…',
    'babyMonitor.status.playerMissing': 'Non è possibile mostrare la videocamera in questo momento. Riprova tra poco.',
    'babyMonitor.status.playerMissingDetail': 'Il player WebRTC (/webrtc/webrtc-camera.js) non è stato caricato da Home Assistant. Controlla l’integrazione WebRTC Camera.',
    'babyMonitor.status.bridgeOutdated': 'Casa UI va aggiornata prima di poter mostrare la videocamera.',
    'babyMonitor.status.bridgeOutdatedDetail': 'Il pannello Casa UI in Home Assistant è di una versione precedente, senza la firma della connessione WebRTC. Reinstalla Casa UI e riavvia Home Assistant.',
    'babyMonitor.status.notInPanel': 'Apri la videocamera del bebè da Home Assistant per guardarla.',
    'babyMonitor.status.notInPanelDetail': 'Il player dal vivo ha bisogno del pannello Casa UI in Home Assistant, che firma la connessione WebRTC.',
    'babyMonitor.status.basicPlayer': 'Riproduzione semplice: se l’immagine si blocca, non riparte da sola.',
    'babyMonitor.status.basicPlayerDetail': 'Manca /local/bebe-live-card.js, quindi webrtc-camera funziona senza watchdog.',
    'babyMonitor.retry': 'Riprova',
  },
  en: {
    'babyMonitor.title': 'Baby',
    'babyMonitor.back': 'Back',
    'babyMonitor.live.live': 'LIVE',
    'babyMonitor.live.connecting': 'Connecting…',
    'babyMonitor.live.stalled': 'Picture frozen for {seconds} s',
    'babyMonitor.live.stalledShort': 'Picture frozen',
    'babyMonitor.live.latency': '~{ms} ms',
    'babyMonitor.videoLabel': 'Live picture from the baby camera',
    'babyMonitor.details': 'Details',
    'babyMonitor.status.waitingBridge': 'Connecting to Home Assistant…',
    'babyMonitor.status.loadingPlayer': 'Starting the camera…',
    'babyMonitor.status.playerMissing': 'The camera can’t be shown right now. Try again in a moment.',
    'babyMonitor.status.playerMissingDetail': 'The WebRTC player (/webrtc/webrtc-camera.js) could not be loaded from Home Assistant. Check the WebRTC Camera integration.',
    'babyMonitor.status.bridgeOutdated': 'Casa UI needs an update before it can show the camera.',
    'babyMonitor.status.bridgeOutdatedDetail': 'The Casa UI panel in Home Assistant is an older version that cannot sign the WebRTC connection. Reinstall Casa UI and restart Home Assistant.',
    'babyMonitor.status.notInPanel': 'Open the baby camera from Home Assistant to watch it.',
    'babyMonitor.status.notInPanelDetail': 'The live player needs the Casa UI panel in Home Assistant, which signs the WebRTC connection.',
    'babyMonitor.status.basicPlayer': 'Simple playback: if the picture freezes, it won’t restart by itself.',
    'babyMonitor.status.basicPlayerDetail': '/local/bebe-live-card.js is missing, so webrtc-camera plays without the watchdog.',
    'babyMonitor.retry': 'Try again',
  },
  fr: {
    'babyMonitor.title': 'Bébé',
    'babyMonitor.back': 'Retour',
    'babyMonitor.live.live': 'EN DIRECT',
    'babyMonitor.live.connecting': 'Connexion…',
    'babyMonitor.live.stalled': 'Image figée depuis {seconds} s',
    'babyMonitor.live.stalledShort': 'Image figée',
    'babyMonitor.live.latency': '~{ms} ms',
    'babyMonitor.videoLabel': 'Image en direct de la caméra du bébé',
    'babyMonitor.details': 'Détails',
    'babyMonitor.status.waitingBridge': 'Connexion à Home Assistant…',
    'babyMonitor.status.loadingPlayer': 'Démarrage de la caméra…',
    'babyMonitor.status.playerMissing': 'La caméra ne peut pas s’afficher pour le moment. Réessayez dans un instant.',
    'babyMonitor.status.playerMissingDetail': 'Le lecteur WebRTC (/webrtc/webrtc-camera.js) n’a pas pu être chargé depuis Home Assistant. Vérifiez l’intégration WebRTC Camera.',
    'babyMonitor.status.bridgeOutdated': 'Casa UI doit être mise à jour avant de pouvoir afficher la caméra.',
    'babyMonitor.status.bridgeOutdatedDetail': 'Le panneau Casa UI dans Home Assistant est une version plus ancienne qui ne peut pas signer la connexion WebRTC. Réinstallez Casa UI et redémarrez Home Assistant.',
    'babyMonitor.status.notInPanel': 'Ouvrez la caméra du bébé depuis Home Assistant pour la regarder.',
    'babyMonitor.status.notInPanelDetail': 'Le lecteur en direct a besoin du panneau Casa UI dans Home Assistant, qui signe la connexion WebRTC.',
    'babyMonitor.status.basicPlayer': 'Lecture simple : si l’image se fige, elle ne redémarre pas toute seule.',
    'babyMonitor.status.basicPlayerDetail': '/local/bebe-live-card.js est absent, donc webrtc-camera fonctionne sans watchdog.',
    'babyMonitor.retry': 'Réessayer',
  },
  ro: {
    'babyMonitor.title': 'Bebe',
    'babyMonitor.back': 'Înapoi',
    'babyMonitor.live.live': 'LIVE',
    'babyMonitor.live.connecting': 'Se conectează…',
    'babyMonitor.live.stalled': 'Imagine oprită de {seconds} s',
    'babyMonitor.live.stalledShort': 'Imagine oprită',
    'babyMonitor.live.latency': '~{ms} ms',
    'babyMonitor.videoLabel': 'Imaginea live de la camera bebelușului',
    'babyMonitor.details': 'Detalii',
    'babyMonitor.status.waitingBridge': 'Se conectează la Home Assistant…',
    'babyMonitor.status.loadingPlayer': 'Pornește camera…',
    'babyMonitor.status.playerMissing': 'Camera nu poate fi afișată acum. Încearcă din nou peste un minut.',
    'babyMonitor.status.playerMissingDetail': 'Playerul WebRTC (/webrtc/webrtc-camera.js) nu a putut fi încărcat din Home Assistant. Verifică integrarea WebRTC Camera.',
    'babyMonitor.status.bridgeOutdated': 'Casa UI trebuie actualizată ca să poată arăta camera.',
    'babyMonitor.status.bridgeOutdatedDetail': 'Panoul Casa UI din Home Assistant e o versiune mai veche, care nu poate semna conexiunea WebRTC. Reinstalează Casa UI și repornește Home Assistant.',
    'babyMonitor.status.notInPanel': 'Deschide camera bebelușului din Home Assistant ca să o vezi.',
    'babyMonitor.status.notInPanelDetail': 'Playerul live are nevoie de panoul Casa UI din Home Assistant, care semnează conexiunea WebRTC.',
    'babyMonitor.status.basicPlayer': 'Redare simplă: dacă imaginea se blochează, nu repornește singură.',
    'babyMonitor.status.basicPlayerDetail': 'Lipsește /local/bebe-live-card.js, deci webrtc-camera rulează fără watchdog.',
    'babyMonitor.retry': 'Încearcă din nou',
  },
} as const;

export default babyMonitorTranslations;
