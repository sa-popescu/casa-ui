// The voice: Home Assistant's voice assistants, which one answers by default,
// and what the voice may control, entity by entity.

import { useMemo, useState } from 'react';
import { ExternalLink, Search } from 'lucide-react';
import { useI18n } from '../../../i18n/I18nProvider';
import { GlassToggle } from '../../../components/ui/GlassToggle';
import { HA_VOICE_EXPOSE_TYPE, HA_VOICE_PREFERRED_TYPE, HA_VOICE_TYPE, parseHaVoice, type HaVoice } from '../../../services/haSystemProtocol';
import type { SettingsHouse, SettingsNavigate } from '../settingsPageTypes';
import { HaAdminFeedbackLine, HaAdminStatusNotice, HaListHeader, HaSmallButton } from './HaAdminParts';
import { openHaEmbeddedPage } from './haEmbeddedOpen';
import { useHaAdminAction, useHaAdminResource } from './useHaAdmin';

const VOICE_MESSAGE = { type: HA_VOICE_TYPE };
const LIST_LIMIT = 80;

export function HaVoicePage({ house, onNavigate }: { house: SettingsHouse; onNavigate: SettingsNavigate }) {
  const { t } = useI18n();
  const { state, refresh } = useHaAdminResource(house, VOICE_MESSAGE, parseHaVoice);
  const action = useHaAdminAction(house, t('haSettings.actionFailed'));
  const [current, setCurrent] = useState<HaVoice | null>(null);
  const [exposedNow, setExposedNow] = useState<Record<string, boolean>>({});
  const [query, setQuery] = useState('');

  const voice = current ?? (state.status === 'ready' ? state.value : null);
  const entities = useMemo(() => {
    if (!voice) return [];
    const words = query.trim().toLocaleLowerCase().split(/\s+/).filter(Boolean);
    return voice.entities.filter((entity) => words.every((word) => `${entity.name} ${entity.entityId}`.toLocaleLowerCase().includes(word)));
  }, [query, voice]);

  if (!voice) return <HaAdminStatusNotice status={state.status === 'ready' ? 'error' : state.status} />;
  const isExposed = (entityId: string, fallback: boolean) => exposedNow[entityId] ?? fallback;
  const exposedCount = voice.entities.filter((entity) => isExposed(entity.entityId, entity.exposed)).length;

  const prefer = async (pipelineId: string, name: string) => {
    const next = parseHaVoice(await action.run(`prefer:${pipelineId}`, { type: HA_VOICE_PREFERRED_TYPE, pipeline_id: pipelineId }, t('haSettings.voice.preferredSet', { name })));
    if (next) setCurrent(next);
  };
  const expose = async (entityIds: string[], on: boolean) => {
    const answer = await action.run(`expose:${entityIds.length === 1 ? entityIds[0] : 'many'}`, { type: HA_VOICE_EXPOSE_TYPE, entity_ids: entityIds, expose: on }, null);
    if (answer !== undefined) setExposedNow((value) => ({ ...value, ...Object.fromEntries(entityIds.map((id) => [id, on])) }));
  };

  return (
    <div className="space-y-4">
      <HaListHeader
        text={t('haSettings.voice.summary', { count: voice.pipelines.length, exposed: exposedCount })}
        busy={state.status === 'ready' && state.refreshing}
        onRefresh={() => {
          setCurrent(null);
          setExposedNow({});
          void refresh();
        }}
      />
      <HaAdminFeedbackLine feedback={action.feedback} />
      <section className="space-y-2">
        <h3 className="px-1 text-sm font-semibold">{t('haSettings.voice.assistants')}</h3>
        {voice.pipelines.length === 0 ? (
          <p className="px-1 text-sm text-[color:var(--ui-text-secondary)]">{t('haSettings.voice.noAssistants')}</p>
        ) : (
          <ul className="dashboard-content-surface divide-y divide-[color:var(--ui-separator)] overflow-hidden rounded-xl">
            {voice.pipelines.map((pipeline) => {
              const preferred = pipeline.id === voice.preferred;
              return (
                <li key={pipeline.id} className="flex min-h-14 min-w-0 items-center gap-3 px-4 py-2.5">
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-sm font-medium">{pipeline.name}</span>
                    <span className="mt-0.5 block truncate text-xs text-[color:var(--ui-text-secondary)]">
                      {[pipeline.language, pipeline.conversationEngine, pipeline.sttEngine, pipeline.ttsEngine].filter(Boolean).join(' · ')}
                    </span>
                  </span>
                  {preferred ? (
                    <span className="shrink-0 text-xs font-semibold text-[color:var(--ui-text-secondary)]">{t('haSettings.voice.preferred')}</span>
                  ) : (
                    <HaSmallButton busy={action.busyKey === `prefer:${pipeline.id}`} onClick={() => void prefer(pipeline.id, pipeline.name)}>
                      {t('haSettings.voice.makePreferred')}
                    </HaSmallButton>
                  )}
                </li>
              );
            })}
          </ul>
        )}
        <HaSmallButton onClick={() => openHaEmbeddedPage('voice', onNavigate)}>
          <ExternalLink size={12} aria-hidden="true" />
          {t('haSettings.voice.editInHa')}
        </HaSmallButton>
      </section>
      <section className="space-y-2">
        <h3 className="px-1 text-sm font-semibold">{t('haSettings.voice.reach')}</h3>
        <p className="px-1 text-xs text-[color:var(--ui-text-tertiary)]">{t('haSettings.voice.reachHint')}</p>
        <label className="dashboard-content-surface flex min-h-11 items-center gap-2 rounded-xl px-3">
          <Search size={16} aria-hidden="true" className="text-[color:var(--ui-text-tertiary)]" />
          <span className="sr-only">{t('haSettings.voice.search')}</span>
          <input
            type="search"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder={t('haSettings.voice.search')}
            className="min-w-0 flex-1 bg-transparent py-2 text-sm outline-none placeholder:text-[color:var(--ui-text-tertiary)]"
          />
        </label>
        {query.trim() && entities.length > 1 ? (
          <div className="flex flex-wrap gap-2">
            <HaSmallButton busy={action.busyKey === 'expose:many'} onClick={() => void expose(entities.slice(0, 500).map((entity) => entity.entityId), true)}>
              {t('haSettings.voice.allOn', { count: Math.min(entities.length, 500) })}
            </HaSmallButton>
            <HaSmallButton busy={action.busyKey === 'expose:many'} onClick={() => void expose(entities.slice(0, 500).map((entity) => entity.entityId), false)}>
              {t('haSettings.voice.allOff', { count: Math.min(entities.length, 500) })}
            </HaSmallButton>
          </div>
        ) : null}
        {entities.length > 0 ? (
          <ul className="dashboard-content-surface divide-y divide-[color:var(--ui-separator)] overflow-hidden rounded-xl">
            {entities.slice(0, LIST_LIMIT).map((entity) => (
              <li key={entity.entityId} className="flex min-h-12 min-w-0 items-center gap-3 px-4 py-2">
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-sm">{entity.name}</span>
                  <span className="block truncate text-xs text-[color:var(--ui-text-tertiary)]">{entity.entityId}</span>
                </span>
                <GlassToggle
                  checked={isExposed(entity.entityId, entity.exposed)}
                  label={entity.name}
                  busy={action.busyKey === `expose:${entity.entityId}`}
                  onChange={(on) => void expose([entity.entityId], on)}
                />
              </li>
            ))}
          </ul>
        ) : (
          <p className="px-1 text-sm text-[color:var(--ui-text-secondary)]">{t('haSettings.voice.none')}</p>
        )}
        {entities.length > LIST_LIMIT ? (
          <p className="px-1 text-xs text-[color:var(--ui-text-tertiary)]">{t('haSettings.addIntegration.more', { count: entities.length - LIST_LIMIT })}</p>
        ) : null}
      </section>
    </div>
  );
}
