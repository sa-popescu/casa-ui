// One setup in progress, Home Assistant's own steps drawn by Casa UI: a form,
// a choice of ways, a page to visit outside, a wait, and the end (added, or
// why not). A step with a field Casa UI does not draw offers Home Assistant's
// own dialog for that integration instead.

import { useCallback, useEffect, useId, useRef, useState, type ReactNode } from 'react';
import { CheckCircle2, ExternalLink, LoaderCircle } from 'lucide-react';
import { GlassToggle } from '../../../components/ui/GlassToggle';
import { useI18n } from '../../../i18n/I18nProvider';
import {
  HA_FLOW_ABORT_TYPE,
  HA_FLOW_START_TYPE,
  HA_FLOW_STEP_TYPE,
  parseHaFlowView,
  type HaFlowField,
  type HaFlowView,
} from '../../../services/haSetupProtocol';
import type { SettingsHouse, SettingsNavigate } from '../settingsPageTypes';
import { HaAdminFeedbackLine, HaSmallButton } from './HaAdminParts';
import { HA_INPUT_CLASS } from './HaItemForm';
import { isInHomeAssistantApp, openInHomeAssistant } from './haEmbeddedOpen';
import { flowUserInput, initialFlowValues, unsupportedFields, type HaFlowValue, type HaFlowValues } from './haFlowValues';
import { haAddIntegrationInHaPath, haAddIntegrationInHaRoute } from './haSettingsRoutes';
import { useHaAdminAction } from './useHaAdmin';

const PROGRESS_POLL_MS = 2000;

export type HaFlowStart = { handler: string } | { flowId: string };

function FlowFieldRow({ field, value, error, onChange }: { field: HaFlowField; value: HaFlowValue | undefined; error?: string; onChange: (next: HaFlowValue) => void }) {
  const { t } = useI18n();
  const id = useId();
  const label = `${field.label}${field.required ? ' *' : ''}`;
  if (field.kind === 'boolean') {
    return (
      <div className="space-y-1">
        <div className="flex min-h-11 items-center gap-3">
          <span className="min-w-0 flex-1 text-sm">{field.label}</span>
          <GlassToggle checked={value === true} label={field.label} onChange={onChange} />
        </div>
        {field.help ? <p className="text-xs text-[color:var(--ui-text-tertiary)]">{field.help}</p> : null}
      </div>
    );
  }
  let control: ReactNode;
  const text = typeof value === 'string' ? value : '';
  if (field.kind === 'unsupported') {
    control = <p className="text-xs text-[color:var(--ui-text-tertiary)]">{t('haSettings.flow.fieldInHa')}</p>;
  } else if (field.kind === 'constant') {
    control = <p className="text-sm">{String(field.default ?? '')}</p>;
  } else if (field.kind === 'select' && !field.custom) {
    control = (
      <select id={id} className={HA_INPUT_CLASS} value={text} onChange={(event) => onChange(event.target.value)}>
        {!field.required || !text ? <option value="">{t('haSettings.form.none')}</option> : null}
        {field.options.map((option) => (
          <option key={option.value} value={option.value}>
            {option.label}
          </option>
        ))}
      </select>
    );
  } else if (field.kind === 'multiselect') {
    const selected = new Set(Array.isArray(value) ? value : []);
    control = (
      <div className="flex flex-wrap gap-2" role="group" aria-labelledby={`${id}-label`}>
        {field.options.map((option) => {
          const on = selected.has(option.value);
          return (
            <button
              key={option.value}
              type="button"
              aria-pressed={on}
              onClick={() => {
                const next = new Set(selected);
                if (on) next.delete(option.value);
                else next.add(option.value);
                onChange([...next]);
              }}
              className={`ui-control min-h-9 rounded-full px-3 text-xs font-semibold ${on ? 'ui-switch-accent-on' : ''}`}
            >
              {option.label}
            </button>
          );
        })}
      </div>
    );
  } else if (field.kind === 'textarea') {
    control = (
      <textarea id={id} rows={4} value={text} onChange={(event) => onChange(event.target.value)} className="ui-input w-full min-w-0 rounded-xl px-3 py-2 text-sm outline-none" />
    );
  } else {
    const listId = field.kind === 'select' ? `${id}-choices` : undefined;
    control = (
      <>
        <input
          id={id}
          className={HA_INPUT_CLASS}
          type={field.kind === 'password' ? 'password' : field.inputType === 'email' || field.inputType === 'url' || field.inputType === 'tel' ? field.inputType : 'text'}
          inputMode={field.kind === 'number' ? 'decimal' : undefined}
          autoComplete={field.kind === 'password' ? 'new-password' : 'off'}
          list={listId}
          value={text}
          onChange={(event) => onChange(event.target.value)}
        />
        {listId ? (
          <datalist id={listId}>
            {field.options.map((option) => (
              <option key={option.value} value={option.value}>
                {option.label}
              </option>
            ))}
          </datalist>
        ) : null}
      </>
    );
  }
  return (
    <div className="space-y-1.5">
      <label id={`${id}-label`} htmlFor={id} className="block text-xs font-medium text-[color:var(--ui-text-secondary)]">
        {label}
        {field.unit ? ` (${field.unit})` : ''}
      </label>
      {control}
      {field.help ? <p className="text-xs text-[color:var(--ui-text-tertiary)]">{field.help}</p> : null}
      {error ? <p className="text-xs text-[color:var(--ui-danger)]">{error}</p> : null}
    </div>
  );
}

function FlowForm({ view, busy, onSubmit, onCancel }: { view: HaFlowView; busy: boolean; onSubmit: (input: Record<string, unknown>) => void; onCancel: () => void }) {
  const { t } = useI18n();
  const [values, setValues] = useState<HaFlowValues>(() => initialFlowValues(view.fields));
  const [problem, setProblem] = useState<string | null>(null);
  const setValue = (name: string, next: HaFlowValue, section?: string) =>
    setValues((current) => {
      if (!section) return { ...current, [name]: next };
      const inner = current[section];
      return { ...current, [section]: { ...(typeof inner === 'object' && !Array.isArray(inner) ? inner : {}), [name]: next } };
    });
  return (
    <form
      className="space-y-3"
      onSubmit={(event) => {
        event.preventDefault();
        const built = flowUserInput(view.fields, values);
        if ('problem' in built) {
          setProblem(t(built.kind === 'missing' ? 'haSettings.flow.missing' : 'haSettings.form.invalid', { field: built.problem.label }));
          return;
        }
        setProblem(null);
        onSubmit(built.input);
      }}
    >
      {view.errors.base ? <p className="text-sm text-[color:var(--ui-danger)]">{view.errors.base}</p> : null}
      {view.fields.map((field) =>
        field.kind === 'section' ? (
          <details key={field.name} open={!field.collapsed} className="space-y-3 rounded-xl bg-[color:var(--ui-fill-tertiary)] px-3 py-2">
            <summary className="min-h-9 cursor-pointer py-2 text-sm font-medium">{field.label}</summary>
            {field.help ? <p className="text-xs text-[color:var(--ui-text-tertiary)]">{field.help}</p> : null}
            {field.fields.map((child) => {
              const inner = values[field.name];
              return (
                <FlowFieldRow
                  key={child.name}
                  field={child}
                  value={typeof inner === 'object' && !Array.isArray(inner) ? inner[child.name] : undefined}
                  error={view.errors[child.name]}
                  onChange={(next) => setValue(child.name, next, field.name)}
                />
              );
            })}
          </details>
        ) : (
          <FlowFieldRow
            key={field.name}
            field={field}
            value={values[field.name] as HaFlowValue | undefined}
            error={view.errors[field.name]}
            onChange={(next) => setValue(field.name, next)}
          />
        ),
      )}
      {problem ? <p className="text-sm text-[color:var(--ui-danger)]">{problem}</p> : null}
      <div className="flex flex-wrap gap-2">
        <button type="submit" disabled={busy} className="ui-control inline-flex min-h-11 items-center gap-2 rounded-full px-4 text-sm font-semibold disabled:opacity-50">
          {busy ? <LoaderCircle size={14} aria-hidden="true" className="animate-spin" /> : null}
          {t(view.fields.length === 0 ? 'haSettings.flow.continue' : 'haSettings.flow.submit')}
        </button>
        <HaSmallButton onClick={onCancel}>{t('haSettings.form.cancel')}</HaSmallButton>
      </div>
    </form>
  );
}

export function HaFlowPanel({
  house,
  start,
  onNavigate,
  onEnded,
}: {
  house: SettingsHouse;
  start: HaFlowStart;
  onNavigate: SettingsNavigate;
  /** The setup is over: added (true), or stopped or refused (false). */
  onEnded: (added: boolean) => void;
}) {
  const { t, locale } = useI18n();
  const action = useHaAdminAction(house, t('haSettings.actionFailed'));
  const [view, setView] = useState<HaFlowView | null>(null);
  const [failed, setFailed] = useState(false);
  const startKey = 'handler' in start ? `h:${start.handler}` : `f:${start.flowId}`;
  const viewRef = useRef<HaFlowView | null>(null);
  viewRef.current = view;
  const runRef = useRef(action.run);
  runRef.current = action.run;

  const show = useCallback((answer: unknown) => {
    if (answer === undefined) return false;
    const next = parseHaFlowView(answer);
    if (!next) {
      setFailed(true);
      return false;
    }
    setView(next);
    return true;
  }, []);

  useEffect(() => {
    let live = true;
    const [kind, id] = [startKey.slice(0, 1), startKey.slice(2)];
    const message = kind === 'h' ? { type: HA_FLOW_START_TYPE, handler: id, language: locale } : { type: HA_FLOW_STEP_TYPE, flow_id: id, language: locale };
    void runRef.current('step', message, null).then((answer) => {
      if (!live) return;
      if (answer === undefined) setFailed(true);
      else show(answer);
    });
    return () => {
      live = false;
    };
  }, [locale, show, startKey]);

  const step = useCallback(
    async (input?: Record<string, unknown>) => {
      const current = viewRef.current;
      if (!current) return;
      const message: Record<string, unknown> = { type: HA_FLOW_STEP_TYPE, flow_id: current.flowId, language: locale };
      if (input) message.user_input = input;
      show(await runRef.current('step', message, null));
    },
    [locale, show],
  );

  // A wait (or a page visited outside that has come back): ask again until it moves on.
  useEffect(() => {
    if (!view) return undefined;
    if (view.kind === 'progress_done' || view.kind === 'external_done') {
      void step();
      return undefined;
    }
    if (view.kind !== 'progress') return undefined;
    const timer = window.setTimeout(() => void step(), PROGRESS_POLL_MS);
    return () => window.clearTimeout(timer);
  }, [step, view]);

  const cancel = () => {
    const current = viewRef.current;
    if (current && !['abort', 'create_entry'].includes(current.kind)) {
      void house.callApi?.({ type: HA_FLOW_ABORT_TYPE, flow_id: current.flowId }, { reportError: false }).catch(() => undefined);
    }
    onEnded(false);
  };

  const openInHa = () => {
    const handler = viewRef.current?.handler ?? ('handler' in start ? start.handler : '');
    const current = viewRef.current;
    if (current) void house.callApi?.({ type: HA_FLOW_ABORT_TYPE, flow_id: current.flowId }, { reportError: false }).catch(() => undefined);
    if (isInHomeAssistantApp()) openInHomeAssistant(haAddIntegrationInHaPath(handler));
    else onNavigate(haAddIntegrationInHaRoute(handler));
  };

  const busy = action.busyKey === 'step';
  let body: ReactNode;
  if (!view) {
    body = failed ? (
      <div className="space-y-3">
        <HaAdminFeedbackLine feedback={action.feedback ?? { tone: 'danger', text: t('haSettings.actionFailed') }} />
        <div className="flex flex-wrap gap-2">
          {'handler' in start ? <HaSmallButton onClick={openInHa}>{t('haSettings.flow.openInHa')}</HaSmallButton> : null}
          <HaSmallButton onClick={() => onEnded(false)}>{t('haSettings.flow.close')}</HaSmallButton>
        </div>
      </div>
    ) : (
      <p className="flex items-center gap-2 text-sm text-[color:var(--ui-text-secondary)]" aria-live="polite">
        <LoaderCircle size={16} aria-hidden="true" className="animate-spin" />
        {t('haSettings.flow.starting')}
      </p>
    );
  } else if (view.kind === 'form') {
    const unsupported = unsupportedFields(view.fields);
    body = (
      <div className="space-y-3">
        {unsupported.length > 0 ? (
          <div className="space-y-2 rounded-xl bg-[color:var(--ui-fill-tertiary)] px-3 py-3">
            <p className="text-sm">{t('haSettings.flow.needsHa', { fields: unsupported.map((field) => field.label).join(', ') })}</p>
            <HaSmallButton onClick={openInHa}>
              <ExternalLink size={12} aria-hidden="true" />
              {t('haSettings.flow.openInHa')}
            </HaSmallButton>
          </div>
        ) : null}
        <HaAdminFeedbackLine feedback={action.feedback} />
        <FlowForm key={`${view.stepId}:${JSON.stringify(view.errors)}`} view={view} busy={busy} onSubmit={(input) => void step(input)} onCancel={cancel} />
      </div>
    );
  } else if (view.kind === 'menu') {
    body = (
      <div className="space-y-2">
        <HaAdminFeedbackLine feedback={action.feedback} />
        {view.menu.map((option) => (
          <button
            key={option.value}
            type="button"
            disabled={busy}
            onClick={() => void step({ next_step_id: option.value })}
            className="ui-control flex min-h-11 w-full items-center rounded-xl px-4 text-left text-sm font-medium disabled:opacity-50"
          >
            {option.label}
          </button>
        ))}
        <HaSmallButton onClick={cancel}>{t('haSettings.form.cancel')}</HaSmallButton>
      </div>
    );
  } else if (view.kind === 'external') {
    body = (
      <div className="space-y-3">
        <p className="text-sm text-[color:var(--ui-text-secondary)]">{t('haSettings.flow.externalHint')}</p>
        <div className="flex flex-wrap gap-2">
          {view.url ? (
            <a href={view.url} target="_blank" rel="noopener noreferrer" className="ui-control inline-flex min-h-11 items-center gap-2 rounded-full px-4 text-sm font-semibold">
              <ExternalLink size={14} aria-hidden="true" />
              {t('haSettings.flow.openExternal')}
            </a>
          ) : null}
          <HaSmallButton busy={busy} onClick={() => void step()}>
            {t('haSettings.flow.externalDone')}
          </HaSmallButton>
          <HaSmallButton onClick={cancel}>{t('haSettings.form.cancel')}</HaSmallButton>
        </div>
      </div>
    );
  } else if (view.kind === 'abort') {
    body = (
      <div className="space-y-3">
        <p className="text-sm">{view.description || t('haSettings.flow.aborted')}</p>
        <HaSmallButton onClick={() => onEnded(false)}>{t('haSettings.flow.close')}</HaSmallButton>
      </div>
    );
  } else if (view.kind === 'create_entry') {
    body = (
      <div className="space-y-3">
        <p className="flex items-center gap-2 text-sm font-medium">
          <CheckCircle2 size={16} aria-hidden="true" className="text-[color:var(--ui-success)]" />
          {t('haSettings.flow.added', { name: view.entryTitle || view.name })}
        </p>
        <HaSmallButton onClick={() => onEnded(true)}>{t('haSettings.flow.done')}</HaSmallButton>
      </div>
    );
  } else {
    body = (
      <div className="space-y-3">
        <p className="flex items-center gap-2 text-sm text-[color:var(--ui-text-secondary)]" aria-live="polite">
          <LoaderCircle size={16} aria-hidden="true" className="animate-spin" />
          {t('haSettings.flow.working')}
        </p>
        <HaSmallButton onClick={cancel}>{t('haSettings.form.cancel')}</HaSmallButton>
      </div>
    );
  }

  const heading = view?.title || view?.name || ('handler' in start ? start.handler : '');
  const description = view && !['abort', 'create_entry'].includes(view.kind) ? view.description : view?.kind === 'create_entry' ? view.description : null;
  return (
    <section className="dashboard-content-surface space-y-3 rounded-xl p-4" aria-label={heading}>
      {heading ? <h3 className="text-base font-semibold">{heading}</h3> : null}
      {view && view.title && view.name && view.title !== view.name ? <p className="-mt-2 text-xs text-[color:var(--ui-text-tertiary)]">{view.name}</p> : null}
      {description ? <p className="whitespace-pre-line text-sm leading-6 text-[color:var(--ui-text-secondary)]">{description}</p> : null}
      {body}
    </section>
  );
}
