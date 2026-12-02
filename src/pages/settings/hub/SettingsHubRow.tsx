// One row of the Settings hub, drawn from its description in hubRowsModel.ts.

import { openHaEmbeddedPage } from '../homeAssistant/haEmbeddedOpen';
import { ProfileAvatar } from '../rows/ProfileAvatar';
import { SettingsListRow } from '../rows/SettingsListRow';
import type { HubRowTarget, HubRowView } from './hubRowsModel';

export type HubRowActions = {
  onNavigate: (path: string) => void;
  onOpenAreaAssistant: () => void;
  onOpenUpdates: () => void;
  /** The profile's own opener; the profile row appears only when there is one. */
  onOpenProfile?: () => void;
  /** Where this Home Assistant keeps a page that moved (the add-ons), by its key. */
  embedPaths?: Record<string, string | undefined>;
};

const doNothing = () => {};

function targetHandler(target: HubRowTarget, actions: HubRowActions): () => void {
  switch (target.kind) {
    case 'route':
      return () => actions.onNavigate(target.path);
    case 'areaAssistant':
      return actions.onOpenAreaAssistant;
    case 'updates':
      return actions.onOpenUpdates;
    case 'profile':
      return actions.onOpenProfile ?? doNothing;
    case 'embed':
      return () => openHaEmbeddedPage(target.key, actions.onNavigate, { path: actions.embedPaths?.[target.key] });
  }
}

/** What opening a row does, for the rows drawn outside this component (search results). */
export function openHubRowTarget(target: HubRowTarget, actions: HubRowActions) {
  targetHandler(target, actions)();
}

export function SettingsHubRow({ view, actions }: { view: HubRowView; actions: HubRowActions }) {
  return (
    <SettingsListRow
      icon={view.icon}
      leading={view.avatar ? <ProfileAvatar name={view.avatar.name} avatarUrl={view.avatar.avatarUrl} /> : undefined}
      title={view.title}
      subtitle={view.subtitle}
      value={view.value}
      tone={view.tone}
      onClick={targetHandler(view.target, actions)}
    />
  );
}
