import { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { Check, Lock, MessageSquare, Video, X } from 'lucide-react';
import { useI18n } from '../../i18n/I18nProvider';

/**
 * What a device draws over every page when it is asked to from another one
 * (DeviceAgent): the notice that its camera sends, a dark layer, the lock on
 * its touches and the messages sent to it. They are all above the baby
 * monitor and the screensaver, which cover the page's toasts. A page cannot
 * reach the backlight, so "dim" is a layer; the black screen has a layer of
 * its own (BlackScreenLayer), since the device itself asks for it too.
 */

// `receipt`: the id the integration gave the message, said back when someone
// taps "Seen"; null from an older integration, which shows a close button.
export type ShownMessage = { id: number; text: string; from: string | null; receipt: string | null };

type DeviceOverlaysProps = {
  /** The camera sends and its owner wants that said on the screen. */
  cameraNotice: boolean;
  /** 0 to 90 percent. */
  dim: number;
  /** When the touches come back, in milliseconds; null while they are free. */
  lockedUntil: number | null;
  messages: ShownMessage[];
  onCloseMessage: (id: number) => void;
  /** Someone tapped "Seen": the message closes and the sender is told. */
  onSeenMessage: (id: number, receipt: string) => void;
};

function remaining(until: number, now: number) {
  const seconds = Math.max(0, Math.ceil((until - now) / 1000));
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`;
}

export function DeviceOverlays({ cameraNotice, dim, lockedUntil, messages, onCloseMessage, onSeenMessage }: DeviceOverlaysProps) {
  const { t } = useI18n();
  const locked = lockedUntil !== null;
  const [now, setNow] = useState(() => Date.now());

  // The time left, counted down while the lock shows.
  useEffect(() => {
    if (!locked) return undefined;
    setNow(Date.now());
    const timer = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, [locked]);

  // A locked device ignores its keys too.
  useEffect(() => {
    if (!locked) return undefined;
    const onKey = (event: KeyboardEvent) => {
      event.preventDefault();
      event.stopPropagation();
    };
    window.addEventListener('keydown', onKey, { capture: true });
    return () => window.removeEventListener('keydown', onKey, { capture: true });
  }, [locked]);

  if (typeof document === 'undefined') return null;
  if (!cameraNotice && dim <= 0 && !locked && messages.length === 0) return null;

  return createPortal(
    <>
      {messages.length > 0 ? (
        <div className="pointer-events-none fixed inset-x-0 top-[calc(env(safe-area-inset-top,0px)+64px)] z-1090 flex flex-col items-center gap-2 px-4">
          {messages.map((message) => (
            <div
              key={message.id}
              role="status"
              data-testid="device-message"
              className="pointer-events-auto flex w-full max-w-xl items-start gap-3 rounded-2xl border border-white/20 bg-neutral-900 px-4 py-3 text-white shadow-lg"
            >
              <MessageSquare size={20} className="mt-0.5 shrink-0" aria-hidden="true" />
              <span className="min-w-0 flex-1">
                <span className="block text-xs font-semibold uppercase tracking-[0.08em] text-white/70">
                  {message.from ? t('devices.message.from', { name: message.from }) : t('devices.message.title')}
                </span>
                <span className="mt-1 block break-words text-lg leading-7">{message.text}</span>
              </span>
              {message.receipt ? (
                <button
                  type="button"
                  data-testid="device-message-seen"
                  className="flex min-h-11 shrink-0 items-center gap-1.5 self-center rounded-xl bg-white px-3.5 text-sm font-semibold text-neutral-900 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white"
                  onClick={() => onSeenMessage(message.id, message.receipt as string)}
                >
                  <Check size={18} aria-hidden="true" />
                  {t('devices.message.seen')}
                </button>
              ) : (
                <button
                  type="button"
                  className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl text-white focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white"
                  aria-label={t('devices.message.close')}
                  title={t('devices.message.close')}
                  onClick={() => onCloseMessage(message.id)}
                >
                  <X size={20} aria-hidden="true" />
                </button>
              )}
            </div>
          ))}
        </div>
      ) : null}
      {dim > 0 ? (
        <div
          data-testid="device-dim"
          className="pointer-events-none fixed inset-0 z-1092 bg-black"
          style={{ opacity: dim / 100 }}
          aria-hidden="true"
        />
      ) : null}
      {locked ? (
        // Takes every touch; the page under it gets none until the time is up.
        <div
          data-testid="device-touch-lock"
          className="fixed inset-0 z-1095 flex items-end justify-center pb-[calc(env(safe-area-inset-bottom,0px)+24px)]"
          onContextMenu={(event) => event.preventDefault()}
        >
          <p role="status" className="flex items-center gap-2 rounded-full bg-neutral-900/90 px-4 py-2 text-sm font-semibold text-white shadow-lg">
            <Lock size={16} aria-hidden="true" />
            {t('devices.overlay.locked', { time: remaining(lockedUntil, now) })}
          </p>
        </div>
      ) : null}
      {/* Whoever is in the room sees that the camera sends, over every page,
          the screensaver and the baby monitor included. */}
      {cameraNotice ? (
        <div
          role="status"
          data-testid="device-camera-live"
          className="pointer-events-none fixed left-1/2 top-[calc(env(safe-area-inset-top,0px)+12px)] z-1100 flex -translate-x-1/2 items-center gap-2 rounded-full bg-red-600 px-4 py-2 text-sm font-semibold text-white shadow-lg"
        >
          <Video size={16} aria-hidden="true" />
          {t('devices.camera.live')}
        </div>
      ) : null}
    </>,
    document.body,
  );
}
