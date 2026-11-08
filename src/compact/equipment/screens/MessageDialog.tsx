import { useId, useMemo, useRef, useState } from 'react';
import { Check, Plus, Send, X } from 'lucide-react';
import { useI18n } from '../../../i18n/I18nProvider';
import { DEVICE_MAX_TEXT_LENGTH, type DeviceInfo } from '../../../services/deviceProtocol';
import { useModalDialog } from '../../tv/useModalDialog';
import { DEFAULT_PHRASE_KEYS, readSavedPhrases, removePhrase, savePhrase } from './messagePhrases';

export type MessageOptions = { wake: boolean; keep: boolean; chime: boolean };

type MessageDialogProps = {
  screens: readonly DeviceInfo[];
  // The screen the dialog was opened for; null for every connected screen.
  initialTo: string | null;
  senderName: string;
  onSend: (targets: DeviceInfo[], text: string, options: MessageOptions) => void;
  onClose: () => void;
};

/**
 * One message to one screen or to all of them: the text (or a quick phrase),
 * who gets it, and how it shows. Offline screens are listed greyed out: a
 * message is not queued for a screen that is not there to show it.
 */
export function MessageDialog({ screens, initialTo, senderName, onSend, onClose }: MessageDialogProps) {
  const { t } = useI18n();
  const dialogRef = useRef<HTMLDivElement>(null);
  const titleId = useId();
  const textId = useId();
  const counterId = useId();
  useModalDialog(dialogRef, { onClose });

  const online = useMemo(() => screens.filter((screen) => screen.online), [screens]);
  const offline = useMemo(() => screens.filter((screen) => !screen.online), [screens]);
  const [selected, setSelected] = useState<ReadonlySet<string>>(() =>
    new Set(initialTo && online.some((screen) => screen.deviceId === initialTo) ? [initialTo] : online.map((screen) => screen.deviceId)),
  );
  const [text, setText] = useState('');
  const [wake, setWake] = useState(true);
  const [keep, setKeep] = useState(false);
  const [chime, setChime] = useState(true);
  const [saved, setSaved] = useState(readSavedPhrases);

  const message = text.trim();
  const targets = online.filter((screen) => selected.has(screen.deviceId));
  const allSelected = online.length > 0 && targets.length === online.length;
  const phrases = [...saved, ...DEFAULT_PHRASE_KEYS.map((key) => t(key)).filter((phrase) => !saved.includes(phrase))];
  const canSave = message.length > 0 && !phrases.includes(message);

  const toggle = (deviceId: string) =>
    setSelected((current) => {
      const next = new Set(current);
      if (next.has(deviceId)) next.delete(deviceId);
      else next.add(deviceId);
      return next;
    });

  return (
    <div className="cx-eq-backdrop" onClick={(event) => event.target === event.currentTarget && onClose()}>
      <div
        ref={dialogRef}
        className="cx-eq-dialog"
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        tabIndex={-1}
        data-testid="message-dialog"
      >
        <div className="cx-eq-dialog__layout">
          <form
            className="cx-eq-dialog__form"
            onSubmit={(event) => {
              event.preventDefault();
              if (!message || targets.length === 0) return;
              onSend(targets, message, { wake, keep, chime });
            }}
          >
            <div className="cx-eq-dialog__head">
              <h2 id={titleId} className="cx-eq-dialog__title">{t('equipment.message.title')}</h2>
              <button type="button" className="cx-eq-dialog__close" onClick={onClose} aria-label={t('equipment.close')}>
                <X size={18} aria-hidden="true" />
              </button>
            </div>

            <div>
              <label htmlFor={textId} className="sr-only">{t('equipment.message.text')}</label>
              <textarea
                id={textId}
                rows={3}
                value={text}
                maxLength={DEVICE_MAX_TEXT_LENGTH}
                placeholder={t('devices.command.messagePlaceholder')}
                aria-describedby={counterId}
                onChange={(event) => setText(event.target.value.replace(/[\r\n]+/g, ' '))}
              />
              <span id={counterId} className="cx-eq-muted">{`${text.length} / ${DEVICE_MAX_TEXT_LENGTH}`}</span>
            </div>

            <div className="cx-eq-section">
              <span className="cx-eq-section__title">{t('equipment.message.phrases')}</span>
              <div className="cx-eq-chips">
                {phrases.map((phrase) => (
                  <button
                    key={phrase}
                    type="button"
                    className="cx-eq-chip"
                    aria-pressed={message === phrase}
                    onClick={() => setText(phrase)}
                  >
                    {phrase}
                  </button>
                ))}
                {canSave ? (
                  <button type="button" className="cx-eq-chip" onClick={() => setSaved((current) => savePhrase(current, message))}>
                    <Plus size={14} aria-hidden="true" />
                    {t('equipment.message.savePhrase')}
                  </button>
                ) : null}
                {saved.includes(message) ? (
                  <button type="button" className="cx-eq-chip" onClick={() => setSaved((current) => removePhrase(current, message))}>
                    {t('equipment.message.removePhrase')}
                  </button>
                ) : null}
              </div>
            </div>

            <fieldset>
              <legend>{t('equipment.message.to')}</legend>
              {online.length === 0 ? (
                <p className="cx-eq-warning">{t('equipment.message.noneOnline')}</p>
              ) : (
                <button
                  type="button"
                  className="cx-eq-chip"
                  aria-pressed={allSelected}
                  onClick={() => setSelected(allSelected ? new Set() : new Set(online.map((screen) => screen.deviceId)))}
                >
                  {allSelected ? <Check size={14} aria-hidden="true" /> : null}
                  {t('equipment.message.all', { count: online.length })}
                </button>
              )}
              <div className="cx-eq-recipients">
                {online.map((screen) => (
                  <button
                    key={screen.deviceId}
                    type="button"
                    className="cx-eq-chip"
                    aria-pressed={selected.has(screen.deviceId)}
                    onClick={() => toggle(screen.deviceId)}
                  >
                    {selected.has(screen.deviceId) ? <Check size={14} aria-hidden="true" /> : null}
                    {screen.name}
                  </button>
                ))}
                {offline.map((screen) => (
                  <button key={screen.deviceId} type="button" className="cx-eq-chip" disabled>
                    {t('equipment.message.offlineChip', { name: screen.name })}
                  </button>
                ))}
              </div>
            </fieldset>

            <div>
              <label className="cx-eq-toggle">
                <span>
                  {t('equipment.message.wake')}
                  <span className="cx-eq-muted">{t('equipment.message.wakeHint')}</span>
                </span>
                <input type="checkbox" checked={wake} onChange={(event) => setWake(event.target.checked)} />
              </label>
              <label className="cx-eq-toggle">
                <span>
                  {t('equipment.message.chime')}
                  <span className="cx-eq-muted">{t('equipment.message.chimeHint')}</span>
                </span>
                <input type="checkbox" checked={chime} onChange={(event) => setChime(event.target.checked)} />
              </label>
              <label className="cx-eq-toggle">
                <span>
                  {t('devices.message.keep')}
                  <span className="cx-eq-muted">{t('equipment.message.keepHint')}</span>
                </span>
                <input type="checkbox" checked={keep} onChange={(event) => setKeep(event.target.checked)} />
              </label>
            </div>

            <div className="cx-eq-dialog__foot">
              <span className="cx-eq-muted">{t('equipment.message.signed', { name: senderName })}</span>
              <button type="button" className="ui-button" onClick={onClose}>{t('equipment.cancel')}</button>
              <button type="submit" className="cx-eq-primary" disabled={!message || targets.length === 0} data-testid="message-send">
                <Send size={16} aria-hidden="true" />
                {t('equipment.message.send', { count: targets.length })}
              </button>
            </div>
          </form>

          <aside className="cx-eq-dialog__preview" aria-label={t('equipment.message.preview')}>
            <span className="cx-eq-section__title">{t('equipment.message.preview')}</span>
            <div className="cx-eq-preview">
              <span className="cx-eq-preview__from">{t('devices.message.from', { name: senderName })}</span>
              <span className="cx-eq-preview__text">{message || t('devices.command.messagePlaceholder')}</span>
            </div>
            <p className="cx-eq-muted">{t(keep ? 'equipment.message.previewKeep' : 'equipment.message.previewGoes')}</p>
          </aside>
        </div>
      </div>
    </div>
  );
}
