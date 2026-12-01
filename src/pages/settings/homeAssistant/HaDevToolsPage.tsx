// Home Assistant's developer tools inside Casa UI: every entity's state and
// attributes, any action run with its data, a template tried out, and the
// server: check the configuration, reload the YAML, restart.

import { useEffect, useMemo, useState } from 'react';
import { Search } from 'lucide-react';
import { SettingsConfirmDialog } from '../../../components/settings/SettingsConfirmDialog';
import { useI18n } from '../../../i18n/I18nProvider';
import type { TranslationKey } from '../../../i18n/translations';
import { HA_ACTION_TYPE, HA_SERVER_TYPE, HA_TEMPLATE_TYPE, parseHaConfigCheck, type HaConfigCheck, type HaServerAction } from '../../../services/haSystemProtocol';
import { isRecord } from '../../../utils/values';
import type { SettingsHouse } from '../settingsPageTypes';
import { HaAdminFeedbackLine, HaSmallButton } from './HaAdminParts';
import { HA_INPUT_CLASS } from './HaItemForm';
import { matchStates, parseActionData } from './haDevTools';
import { useHaAdminAction } from './useHaAdmin';

type Tab = 'states' | 'actions' | 'template' | 'server';
const TABS: Array<{ key: Tab; label: TranslationKey }> = [
  { key: 'states', label: 'haSettings.dev.states' },
  { key: 'actions', label: 'haSettings.dev.actions' },
  { key: 'template', label: 'haSettings.dev.template' },
  { key: 'server', label: 'haSettings.dev.server' },
];
const STATES_LIMIT = 60;
const MONO = 'whitespace-pre-wrap break-all rounded-xl bg-[color:var(--ui-fill-tertiary)] p-3 font-mono text-xs leading-5';
const TEXTAREA = 'ui-input w-full min-w-0 rounded-xl px-3 py-2 font-mono text-xs leading-5 outline-none';

function StatesTab({ house }: { house: SettingsHouse }) {
  const { t } = useI18n();
  const [query, setQuery] = useState('');
  const [open, setOpen] = useState<string | null>(null);
  const { rows, total } = useMemo(() => matchStates(house.states, query, STATES_LIMIT), [house.states, query]);
  return (
    <div className="space-y-3">
      <label className="dashboard-content-surface flex min-h-11 items-center gap-2 rounded-xl px-3">
        <Search size={16} aria-hidden="true" className="text-[color:var(--ui-text-tertiary)]" />
        <span className="sr-only">{t('haSettings.dev.searchStates')}</span>
        <input
          type="search"
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          placeholder={t('haSettings.dev.searchStates')}
          className="min-w-0 flex-1 bg-transparent py-2 text-sm outline-none placeholder:text-[color:var(--ui-text-tertiary)]"
        />
      </label>
      <p className="px-1 text-xs text-[color:var(--ui-text-tertiary)]">{t('haSettings.dev.statesCount', { shown: rows.length, total })}</p>
      <ul className="dashboard-content-surface divide-y divide-[color:var(--ui-separator)] overflow-hidden rounded-xl">
        {rows.map((row) => (
          <li key={row.entityId}>
            <button
              type="button"
              aria-expanded={open === row.entityId}
              onClick={() => setOpen(open === row.entityId ? null : row.entityId)}
              className="flex min-h-12 w-full min-w-0 items-center gap-3 px-4 py-2 text-left transition-colors hover:bg-[color:var(--ui-fill-tertiary)]"
            >
              <span className="min-w-0 flex-1 truncate font-mono text-xs">{row.entityId}</span>
              <span className="max-w-[40%] shrink-0 truncate text-sm font-medium">{row.state}</span>
            </button>
            {open === row.entityId ? <pre className={`${MONO} mx-4 mb-3`}>{JSON.stringify(row.attributes, null, 2)}</pre> : null}
          </li>
        ))}
      </ul>
    </div>
  );
}

function ActionsTab({ house }: { house: SettingsHouse }) {
  const { t } = useI18n();
  const action = useHaAdminAction(house, t('haSettings.actionFailed'));
  const [name, setName] = useState('');
  const [data, setData] = useState('');
  const [response, setResponse] = useState<string | null>(null);
  const [services, setServices] = useState<string[]>([]);

  useEffect(() => {
    let live = true;
    void house
      .callApi?.({ type: 'get_services' }, { reportError: false, throwOnError: true })
      .then((answer) => {
        if (!live || !isRecord(answer)) return;
        const names = Object.entries(answer).flatMap(([domain, list]) => (isRecord(list) ? Object.keys(list).map((service) => `${domain}.${service}`) : []));
        setServices(names.sort());
      })
      .catch(() => undefined);
    return () => {
      live = false;
    };
  }, [house]);

  const run = async () => {
    const match = /^([a-z0-9_]+)\.([a-z0-9_]+)$/.exec(name.trim());
    if (!match) {
      action.setFeedback({ tone: 'danger', text: t('haSettings.dev.badAction') });
      return;
    }
    const parsed = parseActionData(data);
    if ('error' in parsed) {
      action.setFeedback({ tone: 'danger', text: t('haSettings.dev.badData', { line: parsed.error }) });
      return;
    }
    setResponse(null);
    const message: Record<string, unknown> = { type: HA_ACTION_TYPE, domain: match[1], service: match[2] };
    if (Object.keys(parsed.data).length) message.data = parsed.data;
    const answer = await action.run('run', message, t('haSettings.dev.ran', { name: name.trim() }));
    if (isRecord(answer) && answer.response !== null && answer.response !== undefined) setResponse(JSON.stringify(answer.response, null, 2));
  };

  return (
    <form
      className="space-y-3"
      onSubmit={(event) => {
        event.preventDefault();
        void run();
      }}
    >
      <HaAdminFeedbackLine feedback={action.feedback} />
      <label className="block space-y-1.5">
        <span className="block text-xs font-medium text-[color:var(--ui-text-secondary)]">{t('haSettings.dev.action')}</span>
        <input className={HA_INPUT_CLASS} list="ha-dev-services" autoCapitalize="none" placeholder="light.turn_on" value={name} onChange={(event) => setName(event.target.value)} />
        <datalist id="ha-dev-services">
          {services.map((service) => (
            <option key={service} value={service} />
          ))}
        </datalist>
      </label>
      <label className="block space-y-1.5">
        <span className="block text-xs font-medium text-[color:var(--ui-text-secondary)]">{t('haSettings.dev.data')}</span>
        <textarea className={TEXTAREA} rows={5} spellCheck={false} placeholder={'entity_id: light.kitchen\nbrightness_pct: 60'} value={data} onChange={(event) => setData(event.target.value)} />
        <span className="block text-xs text-[color:var(--ui-text-tertiary)]">{t('haSettings.dev.dataHint')}</span>
      </label>
      <HaSmallButton busy={action.busyKey === 'run'} onClick={() => void run()}>
        {t('haSettings.dev.run')}
      </HaSmallButton>
      {response ? <pre className={MONO}>{response}</pre> : null}
    </form>
  );
}

function TemplateTab({ house }: { house: SettingsHouse }) {
  const { t } = useI18n();
  const action = useHaAdminAction(house, t('haSettings.actionFailed'));
  const [template, setTemplate] = useState("{{ states('sun.sun') }}");
  const [result, setResult] = useState<{ ok: boolean; text: string } | null>(null);
  const render = async () => {
    if (!template.trim()) return;
    const answer = await action.run('render', { type: HA_TEMPLATE_TYPE, template }, null);
    if (!isRecord(answer)) return;
    if (answer.ok === true) setResult({ ok: true, text: String(answer.result ?? '') });
    else setResult({ ok: false, text: answer.error === 'timeout' ? t('haSettings.dev.timeout') : String(answer.error ?? '') });
  };
  return (
    <div className="space-y-3">
      <HaAdminFeedbackLine feedback={action.feedback} />
      <label className="block space-y-1.5">
        <span className="block text-xs font-medium text-[color:var(--ui-text-secondary)]">{t('haSettings.dev.template')}</span>
        <textarea className={TEXTAREA} rows={6} spellCheck={false} value={template} maxLength={20_000} onChange={(event) => setTemplate(event.target.value)} />
      </label>
      <HaSmallButton busy={action.busyKey === 'render'} onClick={() => void render()}>
        {t('haSettings.dev.render')}
      </HaSmallButton>
      {result ? (
        <div className="space-y-1">
          <p className="text-xs font-medium text-[color:var(--ui-text-secondary)]">{t(result.ok ? 'haSettings.dev.result' : 'haSettings.dev.templateError')}</p>
          <pre className={`${MONO} ${result.ok ? '' : 'text-[color:var(--ui-danger)]'}`}>{result.text || ' '}</pre>
        </div>
      ) : null}
    </div>
  );
}

function ServerTab({ house }: { house: SettingsHouse }) {
  const { t } = useI18n();
  const action = useHaAdminAction(house, t('haSettings.actionFailed'));
  const [check, setCheck] = useState<HaConfigCheck | null>(null);
  const [confirmRestart, setConfirmRestart] = useState(false);
  const run = async (verb: HaServerAction) => {
    const okText: Record<HaServerAction, string | null> = { check_config: null, reload_all: t('haSettings.dev.reloaded'), restart: null };
    const answer = await action.run(verb, { type: HA_SERVER_TYPE, action: verb }, okText[verb]);
    if (answer === undefined || verb === 'reload_all') return;
    const checked = parseHaConfigCheck(answer);
    setCheck(checked);
    if (verb === 'restart') {
      action.setFeedback(
        isRecord(answer) && answer.ok === true ? { tone: 'ok', text: t('haSettings.dev.restarting') } : { tone: 'danger', text: t('haSettings.dev.notRestarted') },
      );
    }
  };
  return (
    <div className="space-y-3">
      <HaAdminFeedbackLine feedback={action.feedback} />
      <div className="flex flex-wrap gap-2">
        <HaSmallButton busy={action.busyKey === 'check_config'} disabled={action.busyKey !== null} onClick={() => void run('check_config')}>
          {t('haSettings.dev.checkConfig')}
        </HaSmallButton>
        <HaSmallButton busy={action.busyKey === 'reload_all'} disabled={action.busyKey !== null} onClick={() => void run('reload_all')}>
          {t('haSettings.dev.reloadAll')}
        </HaSmallButton>
        <HaSmallButton tone="danger" busy={action.busyKey === 'restart'} disabled={action.busyKey !== null} onClick={() => setConfirmRestart(true)}>
          {t('haSettings.dev.restart')}
        </HaSmallButton>
      </div>
      <p className="text-xs leading-5 text-[color:var(--ui-text-tertiary)]">{t('haSettings.dev.serverHint')}</p>
      {check ? (
        <div className="dashboard-content-surface space-y-2 rounded-xl p-4">
          <p className={`text-sm font-medium ${check.valid ? '' : 'text-[color:var(--ui-danger)]'}`}>{t(check.valid ? 'haSettings.dev.configValid' : 'haSettings.dev.configInvalid')}</p>
          {check.errors.map((error) => (
            <pre key={error} className={`${MONO} text-[color:var(--ui-danger)]`}>
              {error}
            </pre>
          ))}
          {check.warnings.map((warning) => (
            <pre key={warning} className={`${MONO} text-[color:var(--ui-warning)]`}>
              {warning}
            </pre>
          ))}
        </div>
      ) : null}
      <SettingsConfirmDialog
        isOpen={confirmRestart}
        title={t('haSettings.dev.restartTitle')}
        description={t('haSettings.dev.restartDescription')}
        confirmLabel={t('haSettings.dev.restart')}
        tone="danger"
        onCancel={() => setConfirmRestart(false)}
        onConfirm={() => {
          setConfirmRestart(false);
          void run('restart');
        }}
      />
    </div>
  );
}

export function HaDevToolsPage({ house }: { house: SettingsHouse }) {
  const { t } = useI18n();
  const [tab, setTab] = useState<Tab>('states');
  return (
    <div className="space-y-4">
      <div role="tablist" aria-label={t('haSettings.dev.title')} className="flex flex-wrap gap-2">
        {TABS.map((item) => (
          <button
            key={item.key}
            type="button"
            role="tab"
            aria-selected={tab === item.key}
            onClick={() => setTab(item.key)}
            className={`ui-control min-h-9 rounded-full px-3.5 text-xs font-semibold ${tab === item.key ? 'ui-switch-accent-on' : ''}`}
          >
            {t(item.label)}
          </button>
        ))}
      </div>
      {tab === 'states' ? <StatesTab house={house} /> : tab === 'actions' ? <ActionsTab house={house} /> : tab === 'template' ? <TemplateTab house={house} /> : <ServerTab house={house} />}
    </div>
  );
}
