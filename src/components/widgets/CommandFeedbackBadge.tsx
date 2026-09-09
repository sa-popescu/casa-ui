import React from 'react';
import { AlertTriangle, Check, CloudOff, Loader2, ShieldAlert } from 'lucide-react';
import type { CommandFeedbackEntry } from '../dashboard/mainboard/commandFeedbackModel';
import { useI18n } from '../../i18n/I18nProvider';
import type { TranslationKey } from '../../i18n/translations';
import './CommandFeedbackBadge.css';

/**
 * The one place a card says what happened to the command the user just sent.
 *
 * It reports only what the command machine measured. There is no state here
 * that the home did not report, which is the whole point: a control that could
 * not be confirmed says so instead of showing the state it hoped for.
 */

export type CommandFeedbackTone = 'pending' | 'confirmed' | 'failed';

type CommandFeedbackCopy = {
  /** The chip text, short enough for a small card on a phone. */
  short: string;
  /** The full sentence, used as the accessible name and the tooltip. */
  detail: string;
  tone: CommandFeedbackTone;
};

/**
 * A lock is the one control where an unconfirmed command is a security fact
 * rather than a cosmetic one, so it gets its own, blunter wording.
 */
export type CommandFeedbackSurface = 'device' | 'lock';

const SURFACE_KEYS: Record<CommandFeedbackSurface, {
  pending: TranslationKey;
  connection: TranslationKey;
  service: TranslationKey;
  serviceWithReason: TranslationKey;
  unconfirmed: TranslationKey;
}> = {
  device: {
    pending: 'command.feedback.pending',
    connection: 'command.feedback.connection',
    service: 'command.feedback.service',
    serviceWithReason: 'command.feedback.serviceWithReason',
    unconfirmed: 'command.feedback.unconfirmed',
  },
  lock: {
    pending: 'command.feedback.lock.pending',
    connection: 'command.feedback.lock.connection',
    service: 'command.feedback.lock.service',
    serviceWithReason: 'command.feedback.lock.serviceWithReason',
    unconfirmed: 'command.feedback.lock.unconfirmed',
  },
};

export function useCommandFeedbackCopy(
  entry: CommandFeedbackEntry | undefined,
  surface: CommandFeedbackSurface = 'device',
): CommandFeedbackCopy | undefined {
  const { t } = useI18n();
  if (!entry) return undefined;
  const keys = SURFACE_KEYS[surface];

  if (entry.state === 'pending') {
    return { short: t('command.feedback.pending'), detail: t(keys.pending), tone: 'pending' };
  }
  if (entry.state === 'confirmed') {
    const label = t('command.feedback.confirmed');
    return { short: label, detail: label, tone: 'confirmed' };
  }

  if (entry.failure === 'connection') {
    return {
      short: t('command.feedback.connection.short'),
      detail: t(keys.connection),
      tone: 'failed',
    };
  }
  if (entry.failure === 'service_error') {
    // Home Assistant usually explains itself, and its explanation is the only
    // useful thing on the card. Fall back to the plain sentence when it said
    // nothing rather than inventing a reason.
    const message = entry.errorMessage?.trim();
    return {
      short: t('command.feedback.service.short'),
      detail: message ? t(keys.serviceWithReason, { message }) : t(keys.service),
      tone: 'failed',
    };
  }
  return {
    short: t('command.feedback.unconfirmed.short'),
    detail: t(keys.unconfirmed),
    tone: 'failed',
  };
}

function FeedbackIcon({
  tone,
  failure,
  surface,
}: {
  tone: CommandFeedbackTone;
  failure: CommandFeedbackEntry['failure'];
  surface: CommandFeedbackSurface;
}) {
  if (tone === 'pending') return <Loader2 className="command-feedback__spinner" aria-hidden="true" />;
  if (tone === 'confirmed') return <Check aria-hidden="true" />;
  if (failure === 'connection') return <CloudOff aria-hidden="true" />;
  if (surface === 'lock') return <ShieldAlert aria-hidden="true" />;
  return <AlertTriangle aria-hidden="true" />;
}

export function CommandFeedbackBadge({
  entry,
  surface = 'device',
  className = '',
}: {
  entry: CommandFeedbackEntry | undefined;
  surface?: CommandFeedbackSurface;
  className?: string;
}) {
  const copy = useCommandFeedbackCopy(entry, surface);
  if (!entry || !copy) return null;

  return (
    <span
      className={`command-feedback command-feedback--${copy.tone} ${className}`.trim()}
      data-command-feedback={copy.tone}
      data-command-failure={entry.failure ?? undefined}
      // Pending and confirmed are incidental; a failure is the one thing a
      // screen reader must interrupt for.
      role={copy.tone === 'failed' ? 'alert' : 'status'}
      aria-live={copy.tone === 'failed' ? 'assertive' : 'polite'}
      title={copy.detail}
    >
      <FeedbackIcon tone={copy.tone} failure={entry.failure} surface={surface} />
      <span className="command-feedback__short" aria-hidden="true">{copy.short}</span>
      <span className="sr-only">{copy.detail}</span>
    </span>
  );
}

/**
 * The banner used where there is room for the whole sentence, which on a lock
 * there always must be.
 */
export function CommandFeedbackNotice({
  entry,
  surface = 'device',
  className = '',
}: {
  entry: CommandFeedbackEntry | undefined;
  surface?: CommandFeedbackSurface;
  className?: string;
}) {
  const copy = useCommandFeedbackCopy(entry, surface);
  if (!entry || !copy || copy.tone !== 'failed') return null;

  return (
    <p
      className={`command-feedback-notice ${className}`.trim()}
      data-command-failure={entry.failure ?? undefined}
      role="alert"
    >
      <FeedbackIcon tone={copy.tone} failure={entry.failure} surface={surface} />
      <span>{copy.detail}</span>
    </p>
  );
}
