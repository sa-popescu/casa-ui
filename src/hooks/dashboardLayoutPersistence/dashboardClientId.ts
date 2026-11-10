// The id that tells this browser tab's own publications from those of other
// devices. It lives in sessionStorage, so it lasts as long as the tab.

export const DASHBOARD_CLIENT_ID_SESSION_KEY = 'casaui.dashboard.client-id.v1';

function createDashboardClientId() {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return `dashboard-${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`;
}

export function getOrCreateDashboardClientId() {
  if (typeof window === 'undefined') return createDashboardClientId();
  try {
    const existing = window.sessionStorage.getItem(DASHBOARD_CLIENT_ID_SESSION_KEY)?.trim();
    if (existing && existing.length <= 128) return existing;
    const created = createDashboardClientId();
    window.sessionStorage.setItem(DASHBOARD_CLIENT_ID_SESSION_KEY, created);
    return created;
  } catch {
    return createDashboardClientId();
  }
}
