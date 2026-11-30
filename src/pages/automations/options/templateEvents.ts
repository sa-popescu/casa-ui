/**
 * The suggested triggers of the builder (start by hand, at a time, at
 * sunset or sunrise) and how they are listed beside the live Home Assistant entities.
 */
import type { EventOption, Translate } from '../automationTypes';

/**
 * Suggested triggers shown next to the live Home Assistant entities.
 * They are factories rather than constants because every visible field
 * (label, description and the keywords used by the search box) is localized.
 */
export function createTemplateEvents(t: Translate): EventOption[] {
  return [
    {
      id: 'e0',
      label: t('automations.template.manualStart.label'),
      icon: 'Play',
      description: t('automations.template.manualStart.description'),
      keywords: t('automations.template.manualStart.keywords'),
      group: t('automations.group.manual'),
      triggerType: 'manual_event',
    },
    {
      id: 'e4',
      label: t('automations.template.atTime.label'),
      icon: 'Clock3',
      description: t('automations.template.atTime.description'),
      keywords: t('automations.template.atTime.keywords'),
      group: t('automations.group.schedule'),
      triggerType: 'time',
      defaultTime: '19:00',
    },
    {
      id: 'e3',
      label: t('automations.template.sunset.label'),
      icon: 'Sunset',
      description: t('automations.template.sunset.description'),
      keywords: t('automations.template.sunset.keywords'),
      group: t('automations.group.schedule'),
      triggerConfig: { trigger: 'sun', event: 'sunset' },
    },
    {
      id: 'e5',
      label: t('automations.template.sunrise.label'),
      icon: 'Sunset',
      description: t('automations.template.sunrise.description'),
      keywords: t('automations.template.sunrise.keywords'),
      group: t('automations.group.schedule'),
      triggerConfig: { trigger: 'sun', event: 'sunrise' },
    },
  ];
}

export function withTemplates(haList: EventOption[], templates: EventOption[], keyPrefix: string): EventOption[] {
  const mappedTemplates = templates.map((entry) => ({
    ...entry,
    id: `${keyPrefix}-${entry.id}`,
    source: 'template',
  }));
  return haList.length > 0 ? [...haList, ...mappedTemplates] : mappedTemplates;
}
