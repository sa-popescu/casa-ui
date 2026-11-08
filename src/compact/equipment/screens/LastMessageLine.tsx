import { Check, Clock3 } from 'lucide-react';
import { useI18n } from '../../../i18n/I18nProvider';
import type { DeviceMessageReceipt } from '../../../services/deviceProtocol';

// A message older than this is no longer news on a screen's card.
const SHOWN_FOR_MS = 24 * 60 * 60_000;

/**
 * The last message sent to a screen and whether someone tapped "Seen" on it
 * there (casaui/device/seen), with when. Home Assistant keeps it until it
 * restarts.
 */
export function LastMessageLine({ message, now }: { message: DeviceMessageReceipt | null; now: number }) {
  const { t, formatDate } = useI18n();
  if (!message || now - message.sentAt > SHOWN_FOR_MS) return null;
  const time = (ms: number) => formatDate(ms, { hour: '2-digit', minute: '2-digit' });
  const seen = message.seenAt !== null;
  return (
    <p className="cx-eq-receipt" data-seen={seen ? 'true' : 'false'} data-testid="screen-last-message">
      {seen ? <Check size={14} aria-hidden="true" /> : <Clock3 size={14} aria-hidden="true" />}
      <span>
        {seen
          ? t('equipment.lastMessage.seen', { text: message.text, time: time(message.seenAt as number) })
          : t('equipment.lastMessage.unseen', { text: message.text, time: time(message.sentAt) })}
      </span>
    </p>
  );
}
