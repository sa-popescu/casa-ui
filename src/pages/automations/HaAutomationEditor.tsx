import { useEffect, useState } from 'react';
import { ExternalLink, Pencil } from 'lucide-react';
import { DetailSheet } from '../../components/compact/DetailSheet';
import type { HaApiCaller, HaRestCaller } from '../../components/dashboard/mainboard/useAdminGuards';
import { useI18n } from '../../i18n/I18nProvider';
import type { TranslationKey } from '../../i18n/translations';
import {
  AUTOMATION_MODES,
  applyAutomationEdit,
  automationBodyText,
  automationMode,
  parseAutomationConfig,
  summarizeAutomation,
  type AutomationMode,
  type HaAutomationConfig,
} from './haAutomationConfig';
import { HaAutomationMove } from './ha/HaAutomationMove';

const CONFIG_PATH = 'config/automation/config';

// configId is null for an automation Home Assistant loaded without an id (it
// can only come from a YAML file). entityId is what finds a YAML automation's
// file and opens it read-only in Home Assistant.
export type EditedHaAutomation = { configId: string | null; name: string; entityId?: string };

type HaAutomationEditorProps = {
  // The automation being edited; null while the editor is closed.
  automation: EditedHaAutomation | null;
  canWrite: boolean;
  // Why saving is not possible here (no administrator, no channel), if so.
  writeBlockedReason: string | null;
  onCallRest?: HaRestCaller;
  // The websocket, for moving a YAML automation into automations.yaml.
  onCallApi?: HaApiCaller;
  onClose: () => void;
  onSaved: () => void;
};

type Loaded =
  | { status: 'loading' }
  | { status: 'failed'; message: string }
  // Home Assistant knows the automation but not in automations.yaml (a
  // package, !include or another YAML file): its config route answers 404
  // and only the file can change it.
  | { status: 'yaml-only' }
  | { status: 'ready'; config: HaAutomationConfig };

const ERROR_KEYS: Record<'json' | 'shape' | 'alias', TranslationKey> = {
  json: 'automations.haEdit.error.json',
  shape: 'automations.haEdit.error.shape',
  alias: 'automations.haEdit.error.alias',
};

// Home Assistant's EditIdBasedConfigView answers a missing id with 404
// "Resource not found". The direct transport passes on that message; the panel
// bridge passes on the message, or "HTTP 404" when the body had none.
export function isMissingConfigError(error: unknown) {
  const text = error instanceof Error ? error.message : typeof error === 'string' ? error : '';
  return /resource not found|\bHTTP 404\b/i.test(text);
}

function errorText(error: unknown) {
  return error instanceof Error && error.message.trim() ? error.message.trim() : String(error);
}

/**
 * Edits an automation Casa UI's builder did not make (one from Home
 * Assistant's editor or automations.yaml): its name, description and mode as
 * fields, an overview of what starts it, what it checks and what it does, and
 * all of that as JSON under "Advanced". Saved through Home Assistant's own
 * automation config route, which reloads it. Home Assistant's full editor is
 * one link away for what is easier to do there.
 */
export function HaAutomationEditor({
  automation,
  canWrite,
  writeBlockedReason,
  onCallRest,
  onCallApi,
  onClose,
  onSaved,
}: HaAutomationEditorProps) {
  const { t } = useI18n();
  const [loaded, setLoaded] = useState<Loaded>({ status: 'loading' });
  const [alias, setAlias] = useState('');
  const [description, setDescription] = useState('');
  const [mode, setMode] = useState<AutomationMode>('single');
  const [body, setBody] = useState('');
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);
  // The id it got when it was moved into automations.yaml, for this opening.
  const [movedId, setMovedId] = useState<{ for: EditedHaAutomation; id: string } | null>(null);
  const configId = (movedId && movedId.for === automation ? movedId.id : null) ?? automation?.configId ?? null;

  useEffect(() => {
    if (!automation) return undefined;
    if (!configId) {
      setLoaded({ status: 'yaml-only' });
      return undefined;
    }
    let cancelled = false;
    setLoaded({ status: 'loading' });
    setSaveError(null);
    if (!onCallRest) {
      setLoaded({ status: 'failed', message: t('automations.write.channelUnavailable') });
      return undefined;
    }
    onCallRest<unknown>('GET', `${CONFIG_PATH}/${configId}`).then(
      (answer) => {
        if (cancelled) return;
        const config = parseAutomationConfig(answer);
        if (!config) {
          setLoaded({ status: 'failed', message: t('automations.haEdit.loadFailed') });
          return;
        }
        setAlias(typeof config.alias === 'string' ? config.alias : '');
        setDescription(typeof config.description === 'string' ? config.description : '');
        setMode(automationMode(config));
        setBody(automationBodyText(config));
        setLoaded({ status: 'ready', config });
      },
      (error: unknown) => {
        if (cancelled) return;
        if (isMissingConfigError(error)) {
          setLoaded({ status: 'yaml-only' });
          return;
        }
        setLoaded({ status: 'failed', message: `${t('automations.haEdit.loadFailed')} ${errorText(error)}` });
      },
    );
    return () => {
      cancelled = true;
    };
  }, [automation, configId, onCallRest, t]);

  const save = async () => {
    if (loaded.status !== 'ready' || !configId || !onCallRest) return;
    const result = applyAutomationEdit(loaded.config, { alias, description, mode, body });
    if ('error' in result) {
      setSaveError(t(ERROR_KEYS[result.error]));
      return;
    }
    setSaving(true);
    setSaveError(null);
    try {
      await onCallRest('POST', `${CONFIG_PATH}/${configId}`, result.config);
      onSaved();
      onClose();
    } catch (error) {
      setSaveError(t('automations.haEdit.error.save', { message: errorText(error) }));
    } finally {
      setSaving(false);
    }
  };

  // Home Assistant's editor cannot open a YAML-only automation by its id
  // either; its read-only view takes the entity id instead.
  const entityId = automation?.entityId ?? null;
  const haEditorHref =
    loaded.status === 'yaml-only' && entityId
      ? `/config/automation/show/${encodeURIComponent(entityId)}`
      : configId
        ? `/config/automation/edit/${encodeURIComponent(configId)}`
        : null;

  const summary = loaded.status === 'ready' ? summarizeAutomation(loaded.config) : null;
  const overview: Array<{ title: TranslationKey; lines: string[] }> = summary
    ? [
        { title: 'automations.haEdit.triggers', lines: summary.triggers },
        { title: 'automations.haEdit.conditions', lines: summary.conditions },
        { title: 'automations.haEdit.actions', lines: summary.actions },
      ]
    : [];

  return (
    <DetailSheet
      open={automation !== null}
      onClose={onClose}
      title={t('automations.haEdit.title')}
      subtitle={automation?.name}
      icon={Pencil}
      tone="cool"
      closeLabel={t('automations.builder.close')}
    >
      <div className="cx-ha-automation" data-testid="ha-automation-editor">
        {loaded.status === 'loading' ? <p className="cx-automations-notice">{t('automations.haEdit.loading')}</p> : null}
        {loaded.status === 'failed' ? (
          <p className="cx-automations-notice" data-tone="danger" role="alert">
            {loaded.message}
          </p>
        ) : null}
        {loaded.status === 'yaml-only' && automation ? (
          <HaAutomationMove
            entityId={automation.entityId ?? null}
            canWrite={canWrite}
            onCallApi={onCallApi}
            onMoved={(id) => {
              setMovedId({ for: automation, id });
              onSaved();
            }}
          />
        ) : null}
        {loaded.status === 'ready' ? (
          <>
            <label className="cx-ha-automation__field">
              <span>{t('automations.haEdit.name')}</span>
              <input className="ui-input" value={alias} onChange={(event) => setAlias(event.target.value)} />
            </label>
            <label className="cx-ha-automation__field">
              <span>{t('automations.haEdit.description')}</span>
              <textarea className="ui-input" rows={2} value={description} onChange={(event) => setDescription(event.target.value)} />
            </label>
            <label className="cx-ha-automation__field">
              <span>{t('automations.haEdit.mode')}</span>
              <select className="ui-input" value={mode} onChange={(event) => setMode(event.target.value as AutomationMode)}>
                {AUTOMATION_MODES.map((value) => (
                  <option key={value} value={value}>
                    {t(`automations.haEdit.mode.${value}`)}
                  </option>
                ))}
              </select>
            </label>

            <dl className="cx-ha-automation__overview">
              {overview.map((group) => (
                <div key={group.title}>
                  <dt>{t(group.title)}</dt>
                  {group.lines.length > 0 ? (
                    group.lines.map((line, index) => <dd key={`${index}:${line}`}>{line}</dd>)
                  ) : (
                    <dd className="cx-ha-automation__none">{t('automations.haEdit.none')}</dd>
                  )}
                </div>
              ))}
            </dl>

            <details className="cx-ha-automation__advanced">
              <summary>{t('automations.haEdit.advanced')}</summary>
              <p className="cx-ha-automation__hint">{t('automations.haEdit.advancedHint')}</p>
              <textarea
                className="ui-input cx-ha-automation__code"
                rows={14}
                spellCheck={false}
                value={body}
                onChange={(event) => setBody(event.target.value)}
                aria-label={t('automations.haEdit.advanced')}
              />
            </details>

            {saveError ? (
              <p className="cx-automations-notice" data-tone="danger" role="alert">
                {saveError}
              </p>
            ) : null}
            {writeBlockedReason ? <p className="cx-automations-notice">{writeBlockedReason}</p> : null}

            <div className="cx-ha-automation__actions">
              <button type="button" className="ui-button ui-button-primary" onClick={() => void save()} disabled={!canWrite || saving}>
                {saving ? t('automations.haEdit.saving') : t('automations.haEdit.save')}
              </button>
              <button type="button" className="ui-button" onClick={onClose}>
                {t('automations.haEdit.cancel')}
              </button>
            </div>
          </>
        ) : null}
        {haEditorHref ? (
          <a className="cx-ha-automation__link" href={haEditorHref} target="_blank" rel="noopener noreferrer">
            <ExternalLink size={16} aria-hidden="true" />
            {t(loaded.status === 'yaml-only' ? 'automations.haEdit.showInHa' : 'automations.haEdit.openInHa')}
          </a>
        ) : null}
      </div>
    </DetailSheet>
  );
}
