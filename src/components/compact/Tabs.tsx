import { useId, useRef, type KeyboardEvent, type ReactNode } from 'react';
import './compact.css';

export type TabOption<T extends string> = {
  value: T;
  label: string;
};

type TabsProps<T extends string> = {
  label: string;
  tabs: readonly TabOption<T>[];
  value: T;
  onChange: (value: T) => void;
  // The selected tab's content, drawn in its tab panel.
  children: ReactNode;
};

// Views of one place, a tab apart (the inbox's Attention and History). A real
// tab list: the arrow keys, Home and End move between tabs and select them,
// only the selected tab is a tab stop, and the panel is named by its tab.
// It looks like the segmented control, which stays for choosing a value.
export function Tabs<T extends string>({ label, tabs, value, onChange, children }: TabsProps<T>) {
  const baseId = useId();
  const tabsRef = useRef<Array<HTMLButtonElement | null>>([]);
  const tabId = (tab: T) => `${baseId}-tab-${tab}`;
  const panelId = `${baseId}-panel`;
  const selectedIndex = Math.max(0, tabs.findIndex((tab) => tab.value === value));

  const select = (index: number) => {
    const next = tabs[index];
    if (!next) return;
    onChange(next.value);
    tabsRef.current[index]?.focus();
  };

  const handleKeyDown = (event: KeyboardEvent<HTMLButtonElement>, index: number) => {
    const last = tabs.length - 1;
    const target = event.key === 'ArrowRight'
      ? (index === last ? 0 : index + 1)
      : event.key === 'ArrowLeft'
        ? (index === 0 ? last : index - 1)
        : event.key === 'Home'
          ? 0
          : event.key === 'End'
            ? last
            : null;
    if (target === null) return;
    event.preventDefault();
    select(target);
  };

  return (
    <>
      <div className="cx-segmented" role="tablist" aria-label={label}>
        {tabs.map((tab, index) => {
          const selected = index === selectedIndex;
          return (
            <button
              key={tab.value}
              ref={(element) => {
                tabsRef.current[index] = element;
              }}
              id={tabId(tab.value)}
              type="button"
              role="tab"
              aria-selected={selected}
              // Only the selected tab's panel is in the document.
              aria-controls={selected ? panelId : undefined}
              tabIndex={selected ? 0 : -1}
              className="cx-segmented__option"
              onClick={() => onChange(tab.value)}
              onKeyDown={(event) => handleKeyDown(event, index)}
            >
              {tab.label}
            </button>
          );
        })}
      </div>
      <div id={panelId} role="tabpanel" aria-labelledby={tabs[selectedIndex] ? tabId(tabs[selectedIndex].value) : undefined}>
        {children}
      </div>
    </>
  );
}
