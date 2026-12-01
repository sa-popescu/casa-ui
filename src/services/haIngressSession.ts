// The one place Casa UI writes a cookie: the ingress session the Supervisor's
// proxy reads before it shows an add-on's web interface, set the way Home
// Assistant's own frontend sets it (path /api/hassio_ingress/ only, same site
// only). Casa UI never reads cookies; scripts/token-surface-contract.mjs keeps
// this the only file that writes one.

import { ingressCookie } from './haAddonsProtocol';

export function setIngressSessionCookie(session: string, doc: Document = document) {
  doc.cookie = ingressCookie(session, doc.location?.protocol === 'https:');
}
