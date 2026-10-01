import React from 'react';
import {
  DEFAULT_LOCALE,
  LANGUAGE_STORAGE_KEY,
  normalizeAppLocale,
  translateForLocale,
  type AppLocale,
} from '../../i18n/I18nProvider';
import type { TranslationKey } from '../../i18n/translations';
import { getSafeStorage, safeGetItem, safeSetItem } from '../../services/safeStorage';
import { reportClientRenderError } from '../../services/clientLog';

interface ErrorBoundaryProps {
  children: React.ReactNode;
}

interface ErrorBoundaryState {
  hasError: boolean;
  errorMessage: string | null;
  /** A stale build rather than a fault in the code. See isStaleBuildError. */
  isStaleBuild: boolean;
}

/**
 * Set once when a stale build has already triggered an automatic reload, so a
 * genuinely broken deployment cannot put the tab into a refresh loop.
 */
const STALE_RELOAD_MARKER = 'casaui.staleBuildReload.v1';

/**
 * Every route in this app is imported lazily, and every build hashes its chunk
 * names. A tab left open across a deployment therefore holds a module graph
 * pointing at files that no longer exist, and the next navigation fails on the
 * import rather than on anything the user did. That is a stale build, not a
 * crash, and it deserves different words and a different remedy.
 */
function isStaleBuildError(message: string | null): boolean {
  if (!message) return false;
  return /failed to fetch dynamically imported module|error loading dynamically imported module|importing a module script failed|dynamically imported module/i.test(
    message,
  );
}

/**
 * The boundary sits above the provider, so it cannot use the hook. It reads the
 * stored preference directly and falls back to the default locale, guarded
 * because this code runs precisely when other things have already gone wrong.
 */
function resolveLocale(): AppLocale {
  try {
    return normalizeAppLocale(safeGetItem(getSafeStorage(), LANGUAGE_STORAGE_KEY)) ?? DEFAULT_LOCALE;
  } catch {
    return DEFAULT_LOCALE;
  }
}

export class ErrorBoundary extends React.Component<ErrorBoundaryProps, ErrorBoundaryState> {
  constructor(props: ErrorBoundaryProps) {
    super(props);
    this.state = {
      hasError: false,
      errorMessage: null,
      isStaleBuild: false,
    };
  }

  static getDerivedStateFromError(error: unknown): ErrorBoundaryState {
    const errorMessage = error instanceof Error ? error.message : 'Unexpected runtime error';
    return {
      hasError: true,
      errorMessage,
      isStaleBuild: isStaleBuildError(errorMessage),
    };
  }

  override componentDidCatch(error: unknown, errorInfo: React.ErrorInfo) {
    // Keep console diagnostics for local debugging.
    console.error('Unhandled UI error:', error, errorInfo);
    // And tell Home Assistant. The report is queued in storage at once, so it
    // survives the reload below; a stale build is reported as chunk_load.
    reportClientRenderError(error, errorInfo.componentStack);

    // A stale build fixes itself with one reload. Do it without asking, but
    // only once per tab: if the reload lands on the same failure the build is
    // genuinely broken and the user needs to see that rather than watch the
    // page refresh forever.
    // Session storage, so the marker clears when the tab closes.
    const storage = getSafeStorage('session');
    if (this.state.isStaleBuild && safeGetItem(storage, STALE_RELOAD_MARKER) !== '1') {
      safeSetItem(storage, STALE_RELOAD_MARKER, '1');
      window.location.reload();
    }
  }

  private handleReload = () => {
    window.location.reload();
  };

  private handleResetView = () => {
    this.setState({
      hasError: false,
      errorMessage: null,
      isStaleBuild: false,
    });
  };

  override render() {
    if (this.state.hasError) {
      const locale = resolveLocale();
      const t = (key: TranslationKey) => translateForLocale(locale, key);
      const stale = this.state.isStaleBuild;

      return (
        <div className="apple-bg-main flex min-h-screen items-center justify-center px-4 text-[color:var(--ui-text-primary)]">
          <div className="ui-panel w-full max-w-lg p-6">
            <div className="text-xs uppercase tracking-[0.24em] text-[color:var(--ui-danger)]">
              {t(stale ? 'error.updated.eyebrow' : 'error.eyebrow')}
            </div>
            <h2 className="mt-2 text-2xl font-semibold text-[color:var(--ui-text-primary)]">
              {t(stale ? 'error.updated.title' : 'error.title')}
            </h2>
            <p className="mt-3 text-sm leading-6 text-[color:var(--ui-text-secondary)]">
              {t(stale ? 'error.updated.description' : 'error.description')}
            </p>
            {this.state.errorMessage && !stale ? (
              <div className="mt-4 rounded-lg border border-[color:var(--ui-border)] bg-[color:var(--ui-surface-secondary)] px-3 py-2 text-xs text-[color:var(--ui-text-secondary)]">
                {this.state.errorMessage}
              </div>
            ) : null}
            <div className="mt-5 flex items-center justify-end gap-2">
              {stale ? null : (
                <button
                  type="button"
                  onClick={this.handleResetView}
                  className="ui-button"
                >
                  {t('error.retryView')}
                </button>
              )}
              <button
                type="button"
                onClick={this.handleReload}
                className="ui-button ui-button-primary"
              >
                {t(stale ? 'error.updated.reload' : 'error.reload')}
              </button>
            </div>
          </div>
        </div>
      );
    }

    return this.props.children;
  }
}

export default ErrorBoundary;
