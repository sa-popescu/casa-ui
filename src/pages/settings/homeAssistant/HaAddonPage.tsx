// One add-on: start, stop, restart, update and uninstall it, open its web
// interface inside Casa UI, choose how it starts, change its configuration and
// read its log. Its own header, titled with the add-on's name.

import { useEffect, useState } from 'react';
import { ExternalLink } from 'lucide-react';
import { GlassToggle } from '../../../components/ui/GlassToggle';
import { SettingsConfirmDialog } from '../../../components/settings/SettingsConfirmDialog';
import { useI18n } from '../../../i18n/I18nProvider';
import {
  HA_ADDON_ACTION_TYPE,
  HA_ADDON_LOGS_TYPE,
  HA_ADDON_OPTIONS_MAX_CHARS,
  HA_ADDON_OPTIONS_TYPE,
  HA_ADDON_SET_TYPE,
  HA_ADDON_TYPE,
  parseHaAddon,
  parseHaAddonLog,
  type HaAddonAction,
  type HaAddonDetail,
  type HaAddonLog,
} from '../../../services/haAddonsProtocol';
import { isRecord } from '../../../utils/values';
import { SettingsDetailShell } from '../SettingsDetailShell';
import type { SettingsHouse, SettingsNavigate } from '../settingsPageTypes';
import { STATUS_DOT } from '../statusTone';
import { HaAdminFeedbackLine, HaAdminStatusNotice, HaRefreshButton, HaSmallButton } from './HaAdminParts';
import { HaAddonIcon, addonStateKey, addonTone } from './HaAddonParts';
import { haAddonRoute, haSettingsPageRoute } from './haSettingsRoutes';
import { useHaAdminAction, useHaAdminResource } from './useHaAdmin';

/** The configuration as the reader edits it: indented JSON. */
export function formatAddonOptions(options: Record<string, unknown>) {
  return JSON.stringify(options, null, 2);
}

/** The edited text as a configuration, or why it is not one. */
export function readAddonOptions(text: string): { options: Record<string, unknown> } | { error: 'json' | 'object' | 'size' } {
  let value: unknown;
  try {
    value = JSON.parse(text);
  } catch {
    return { error: 'json' };
  }
  if (!isRecord(value)) return { error: 'object' };
  if (JSON.stringify(value).length > HA_ADDON_OPTIONS_MAX_CHARS) return { error: 'size' };
  return { options: value };
}

const DONE_KEYS = {
  start: 'haSettings.addon.done.start',
  stop: 'haSettings.addon.done.stop',
  restart: 'haSettings.addon.done.restart',
  update: 'haSettings.addon.done.update',
  uninstall: 'haSettings.addon.done.uninstall',
} as const satisfies Record<HaAddonAction, string>;

// The Supervisor's log keeps the terminal's colour codes.
// eslint-disable-next-line no-control-regex
const COLOUR_CODES = /\u001b\[[0-9;]*m/g;

const OPTIONS_ERRORS = {
  json: 'haSettings.addon.config.notJson',
  object: 'haSettings.addon.config.notObject',
  size: 'haSettings.addon.config.tooLong',
} as const;

function SectionTitle({ children }: { children: string }) {
  return (
    <h2 className="mb-2 px-1 text-xs font-semibold uppercase tracking-[0.08em] text-[color:var(--ui-text-secondary)]">{children}</h2>
  );
}

function AddonSettings({ addon, house, onSaved }: { addon: HaAddonDetail; house: SettingsHouse; onSaved: () => Promise<void> }) {
  const { t } = useI18n();
  const action = useHaAdminAction(house, t('haSettings.actionFailed'));
  const set = async (key: 'boot' | 'watchdog' | 'auto_update', value: string | boolean) => {
    const answer = await action.run(key, { type: HA_ADDON_SET_TYPE, slug: addon.slug, [key]: value }, null);
    if (answer !== undefined) await onSaved();
  };
  const rows: Array<{ key: 'boot' | 'watchdog' | 'auto_update'; label: string; checked: boolean; value: (on: boolean) => string | boolean }> = [
    { key: 'boot', label: t('haSettings.addon.boot'), checked: addon.boot === 'auto', value: (on) => (on ? 'auto' : 'manual') },
    { key: 'watchdog', label: t('haSettings.addon.watchdog'), checked: addon.watchdog, value: (on) => on },
    { key: 'auto_update', label: t('haSettings.addon.autoUpdate'), checked: addon.autoUpdate, value: (on) => on },
  ];
  return (
    <section>
      <SectionTitle>{t('haSettings.addon.settings')}</SectionTitle>
      <HaAdminFeedbackLine feedback={action.feedback} />
      <ul className="dashboard-content-surface divide-y divide-[color:var(--ui-separator)] overflow-hidden rounded-xl">
        {rows.map((row) => (
          <li key={row.key} className="flex min-h-14 items-center gap-3 px-4 py-2">
            <span className="min-w-0 flex-1 text-sm">{row.label}</span>
            <GlassToggle
              checked={row.checked}
              label={row.label}
              busy={action.busyKey === row.key}
              disabled={action.busyKey !== null || (row.key === 'boot' && addon.boot === null)}
              onChange={(on) => void set(row.key, row.value(on))}
            />
          </li>
        ))}
      </ul>
    </section>
  );
}

function AddonConfig({ addon, house, onSaved }: { addon: HaAddonDetail; house: SettingsHouse; onSaved: () => Promise<void> }) {
  const { t } = useI18n();
  const action = useHaAdminAction(house, t('haSettings.actionFailed'));
  const original = formatAddonOptions(addon.options);
  const [text, setText] = useState(original);
  useEffect(() => setText(original), [original]);
  const changed = text !== original;

  const save = async () => {
    const read = readAddonOptions(text);
    if ('error' in read) {
      action.setFeedback({ tone: 'danger', text: t(OPTIONS_ERRORS[read.error]) });
      return;
    }
    const answer = await action.run(
      'save',
      { type: HA_ADDON_OPTIONS_TYPE, slug: addon.slug, options: read.options },
      t('haSettings.addon.config.saved'),
    );
    if (answer !== undefined) await onSaved();
  };

  return (
    <section>
      <SectionTitle>{t('haSettings.addon.config.title')}</SectionTitle>
      <HaAdminFeedbackLine feedback={action.feedback} />
      <div className="dashboard-content-surface space-y-3 rounded-xl p-3">
        <label className="block">
          <span className="sr-only">{t('haSettings.addon.config.title')}</span>
          <textarea
            value={text}
            onChange={(event) => setText(event.target.value)}
            spellCheck={false}
            autoCapitalize="off"
            autoCorrect="off"
            rows={Math.min(18, Math.max(4, text.split('\n').length + 1))}
            className="block w-full resize-y rounded-lg bg-[color:var(--ui-fill-tertiary)] p-3 font-mono text-xs leading-5 text-[color:var(--ui-text-primary)] outline-none focus-visible:ring-2 focus-visible:ring-[color:var(--ui-focus-ring)]"
          />
        </label>
        <div className="flex flex-wrap items-center gap-2">
          <HaSmallButton busy={action.busyKey === 'save'} disabled={!changed} onClick={() => void save()}>
            {t('haSettings.addon.config.save')}
          </HaSmallButton>
          {changed ? (
            <HaSmallButton onClick={() => setText(original)}>{t('haSettings.addon.config.undo')}</HaSmallButton>
          ) : null}
          <p className="min-w-0 flex-1 text-xs text-[color:var(--ui-text-tertiary)]">{t('haSettings.addon.config.hint')}</p>
        </div>
      </div>
    </section>
  );
}

function AddonLog({ addon, house }: { addon: HaAddonDetail; house: SettingsHouse }) {
  const { t } = useI18n();
  const action = useHaAdminAction(house, t('haSettings.actionFailed'));
  const [log, setLog] = useState<HaAddonLog | null>(null);
  const load = async () => {
    const answer = await action.run('log', { type: HA_ADDON_LOGS_TYPE, slug: addon.slug }, null);
    if (answer !== undefined) setLog(parseHaAddonLog(answer) ?? { log: '', truncated: false });
  };
  return (
    <section>
      <SectionTitle>{t('haSettings.addon.log.title')}</SectionTitle>
      <HaAdminFeedbackLine feedback={action.feedback} />
      {log === null ? (
        <HaSmallButton busy={action.busyKey === 'log'} onClick={() => void load()}>
          {t('haSettings.addon.log.show')}
        </HaSmallButton>
      ) : (
        <div className="dashboard-content-surface space-y-2 rounded-xl p-3">
          <div className="flex items-center gap-2">
            <p className="min-w-0 flex-1 text-xs text-[color:var(--ui-text-tertiary)]">
              {log.truncated ? t('haSettings.addon.log.truncated') : log.log ? '' : t('haSettings.addon.log.empty')}
            </p>
            <HaRefreshButton busy={action.busyKey === 'log'} onClick={() => void load()} />
          </div>
          {log.log ? (
            <pre
              ref={(element) => {
                if (element) element.scrollTop = element.scrollHeight;
              }}
              className="max-h-96 overflow-auto whitespace-pre-wrap break-words rounded-lg bg-[color:var(--ui-fill-tertiary)] p-3 text-[11px] leading-5"
            >
              {log.log.replace(COLOUR_CODES, '')}
            </pre>
          ) : null}
        </div>
      )}
    </section>
  );
}

export function HaAddonPage({ slug, house, onNavigate }: { slug: string; house: SettingsHouse; onNavigate: SettingsNavigate }) {
  const { t } = useI18n();
  const message = { type: HA_ADDON_TYPE, slug };
  const { state, refresh } = useHaAdminResource(house, message, parseHaAddon);
  const action = useHaAdminAction(house, t('haSettings.actionFailed'));
  const [backupFirst, setBackupFirst] = useState(true);
  const [confirmUninstall, setConfirmUninstall] = useState(false);
  const back = () => onNavigate(haSettingsPageRoute('addons'));
  const addon = state.status === 'ready' ? state.value : null;

  const act = async (verb: HaAddonAction) => {
    if (!addon) return;
    const okText = t(DONE_KEYS[verb], { name: addon.name });
    const request: Record<string, unknown> = { type: HA_ADDON_ACTION_TYPE, slug, action: verb };
    if (verb === 'update') request.backup = backupFirst;
    const answer = await action.run(verb, request, okText);
    if (answer === undefined) return;
    if (verb === 'uninstall') back();
    else await refresh();
  };

  const running = addon?.state === 'started' || addon?.state === 'startup';

  return (
    <SettingsDetailShell
      title={addon?.name ?? t('haSettings.addons.title')}
      subtitle={addon ? [addon.version && t('haSettings.addon.version', { version: addon.version }), t(addonStateKey(addon.state))].filter(Boolean).join(' · ') : t('haSettings.addons.subtitle')}
      backLabel={t('haSettings.addons.title')}
      onBack={back}
    >
      {!addon ? (
        state.status === 'ready' ? null : <HaAdminStatusNotice status={state.status} />
      ) : (
        <div className="space-y-6">
          <section className="dashboard-content-surface space-y-4 rounded-xl p-4">
            <div className="flex items-start gap-3">
              <HaAddonIcon slug={addon.slug} hasIcon={addon.hasIcon} size={48} />
              <div className="min-w-0 flex-1">
                <p className="flex items-center gap-2 text-sm font-medium">
                  <span aria-hidden="true" className={`h-2.5 w-2.5 shrink-0 rounded-full ${STATUS_DOT[addonTone(addon.state)]}`} />
                  {t(addonStateKey(addon.state))}
                </p>
                {addon.description ? <p className="mt-1 text-sm text-[color:var(--ui-text-secondary)]">{addon.description}</p> : null}
              </div>
              <HaRefreshButton busy={state.status === 'ready' && state.refreshing} onClick={() => void refresh()} />
            </div>
            <HaAdminFeedbackLine feedback={action.feedback} />
            <div className="flex flex-wrap gap-2">
              {addon.ingress && running ? (
                <button
                  type="button"
                  onClick={() => onNavigate(haAddonRoute(addon.slug, true))}
                  className="ui-control inline-flex min-h-9 items-center gap-1.5 rounded-full px-3.5 text-xs font-semibold"
                >
                  <ExternalLink size={13} aria-hidden="true" />
                  {t('haSettings.addon.openUi')}
                </button>
              ) : null}
              {running ? (
                <>
                  <HaSmallButton busy={action.busyKey === 'restart'} disabled={action.busyKey !== null} onClick={() => void act('restart')}>
                    {t('haSettings.addon.restart')}
                  </HaSmallButton>
                  <HaSmallButton busy={action.busyKey === 'stop'} disabled={action.busyKey !== null} onClick={() => void act('stop')}>
                    {t('haSettings.addon.stop')}
                  </HaSmallButton>
                </>
              ) : (
                <HaSmallButton busy={action.busyKey === 'start'} disabled={action.busyKey !== null} onClick={() => void act('start')}>
                  {t('haSettings.addon.start')}
                </HaSmallButton>
              )}
              {!addon.systemManaged ? (
                <HaSmallButton tone="danger" disabled={action.busyKey !== null} onClick={() => setConfirmUninstall(true)}>
                  {t('haSettings.addon.uninstall')}
                </HaSmallButton>
              ) : null}
            </div>
            {addon.updateAvailable && addon.versionLatest ? (
              <div className="space-y-2 rounded-lg bg-[color:var(--ui-fill-tertiary)] p-3">
                <p className="text-sm">{t('haSettings.addon.updateAvailable', { version: addon.versionLatest })}</p>
                <label className="flex items-center gap-2 text-xs text-[color:var(--ui-text-secondary)]">
                  <input type="checkbox" checked={backupFirst} onChange={(event) => setBackupFirst(event.target.checked)} />
                  {t('haSettings.addon.backupFirst')}
                </label>
                <HaSmallButton busy={action.busyKey === 'update'} disabled={action.busyKey !== null} onClick={() => void act('update')}>
                  {t('haSettings.addon.update')}
                </HaSmallButton>
              </div>
            ) : null}
            {addon.url ? (
              <a href={addon.url} target="_blank" rel="noreferrer" className="inline-block text-xs text-[color:var(--ui-accent-text)] underline">
                {t('haSettings.addon.docs')}
              </a>
            ) : null}
          </section>
          <AddonSettings addon={addon} house={house} onSaved={refresh} />
          <AddonConfig addon={addon} house={house} onSaved={refresh} />
          <AddonLog addon={addon} house={house} />
        </div>
      )}
      <SettingsConfirmDialog
        isOpen={confirmUninstall}
        title={t('haSettings.addon.uninstallTitle', { name: addon?.name ?? '' })}
        description={t('haSettings.addon.uninstallDescription')}
        confirmLabel={t('haSettings.addon.uninstall')}
        tone="danger"
        onCancel={() => setConfirmUninstall(false)}
        onConfirm={() => {
          setConfirmUninstall(false);
          void act('uninstall');
        }}
      />
    </SettingsDetailShell>
  );
}
