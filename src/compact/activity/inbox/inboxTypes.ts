// The types of the activity inbox: its tabs, what it is handed, who a
// dismissal reaches, and what the last one hid.
import type { UseActivityFeedInput } from '../../../hooks/useActivityFeed';
import type { HomeAttentionItem } from '../../../components/homeAttention/homeAttentionEngine';
import type { HomeAttentionSnoozePreset } from '../../../components/homeAttention/homeAttentionSuppressions';

export type InboxTab = 'attention' | 'history';

// Who an Ignore or a Snooze reaches: an administrator's choice is saved in
// Home Assistant for the whole household, anyone else's stays on this device
// (homeAttentionSync.ts).
export type AttentionDismissalScope = 'household' | 'device';

export type ActivityInboxProps = {
  open: boolean;
  onClose: () => void;
  initialTab?: InboxTab;
  attention: {
    items: HomeAttentionItem[];
    now: number;
    onOpenItem: (item: HomeAttentionItem) => void;
    onSnooze: (item: HomeAttentionItem, preset: HomeAttentionSnoozePreset) => void;
    onIgnore: (item: HomeAttentionItem) => void;
    // Ignores every item that can be ignored (critical ones stay).
    onIgnoreAll: () => void;
    // Unknown, the inbox does not say who is reached.
    dismissalScope?: AttentionDismissalScope;
  };
  feed: Omit<UseActivityFeedInput, 'isOpen'> & { userNamesById?: Record<string, string> };
};

// What the last Ignore, Ignore all or Snooze hid, so it can be taken back.
export type UndoBatch = { kind: 'ignore' | 'snooze'; ids: string[]; title?: string };
