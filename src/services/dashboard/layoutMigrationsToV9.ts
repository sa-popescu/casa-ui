// Stored layout migrations from version 4 to 9: the heights of light cards
// by on/off state and the minimum size of climate cards, as each release set them.
import { isNumber } from './gridItemModel';
import type { StoredLayout } from './storedLayout';

export function migrateStoredLayoutV4ToV5(layout: StoredLayout): StoredLayout {
  if (layout.version !== 4) {
    return layout;
  }

  const sections = Array.isArray(layout.sections) ? layout.sections : [];
  const widgets = Array.isArray(layout.widgets)
    ? layout.widgets.map((widget) => {
        if (widget.kind !== 'light' || !isNumber(widget.layout?.h)) {
          return widget;
        }

        const currentHeight = Math.max(1, Math.round(widget.layout.h));
        const targetHeight = widget.isOn ? 3 : 2;
        const isLegacyLightHeight = currentHeight >= 1 && currentHeight <= 4;
        if (!isLegacyLightHeight || currentHeight === targetHeight) {
          return widget;
        }

        return {
          ...widget,
          layout: {
            ...widget.layout,
            i: widget.id,
            h: targetHeight,
          },
        };
      })
    : [];

  return {
    version: 5,
    sections,
    widgets,
  };
}

export function migrateStoredLayoutV5ToV6(layout: StoredLayout): StoredLayout {
  if (layout.version !== 5) {
    return layout;
  }

  const sections = Array.isArray(layout.sections) ? layout.sections : [];
  const sectionById = new Map(sections.map((section) => [section.id, section]));
  const widgets = Array.isArray(layout.widgets)
    ? layout.widgets.map((widget) => {
        if (widget.kind !== 'climate' || !isNumber(widget.layout?.w) || !isNumber(widget.layout?.h)) {
          return widget;
        }
        const currentWidth = Math.max(1, Math.round(widget.layout.w));
        const parentSection =
          typeof widget.parentSectionId === 'string' ? sectionById.get(widget.parentSectionId) : undefined;
        const targetWidth =
          parentSection?.kind === 'stack-vertical'
            ? 1
            : Math.max(1, currentWidth);
        const currentHeight = Math.max(1, Math.round(widget.layout.h));
        const targetHeight = Math.max(3, currentHeight);
        if (currentWidth === targetWidth && currentHeight === targetHeight) {
          return widget;
        }
        return {
          ...widget,
          layout: {
            ...widget.layout,
            i: widget.id,
            w: targetWidth,
            h: targetHeight,
          },
        };
      })
    : [];

  return {
    version: 6,
    sections,
    widgets,
  };
}

export function migrateStoredLayoutV6ToV7(layout: StoredLayout): StoredLayout {
  if (layout.version !== 6) {
    return layout;
  }

  const sections = Array.isArray(layout.sections) ? layout.sections : [];
  const sectionById = new Map(sections.map((section) => [section.id, section]));
  const widgets = Array.isArray(layout.widgets)
    ? layout.widgets.map((widget) => {
        if (widget.kind !== 'climate' || !isNumber(widget.layout?.w) || !isNumber(widget.layout?.h)) {
          return widget;
        }
        const currentWidth = Math.max(1, Math.round(widget.layout.w));
        const parentSection =
          typeof widget.parentSectionId === 'string' ? sectionById.get(widget.parentSectionId) : undefined;
        const targetWidth =
          parentSection?.kind === 'stack-vertical'
            ? 1
            : Math.max(1, currentWidth);
        const currentHeight = Math.max(1, Math.round(widget.layout.h));
        const targetHeight = Math.max(3, currentHeight);
        if (currentWidth === targetWidth && currentHeight === targetHeight) {
          return widget;
        }
        return {
          ...widget,
          layout: {
            ...widget.layout,
            i: widget.id,
            w: targetWidth,
            h: targetHeight,
          },
        };
      })
    : [];

  return {
    version: 7,
    sections,
    widgets,
  };
}

export function migrateStoredLayoutV7ToV8(layout: StoredLayout): StoredLayout {
  if (layout.version !== 7) {
    return layout;
  }

  const sections = Array.isArray(layout.sections) ? layout.sections : [];
  const widgets = Array.isArray(layout.widgets)
    ? layout.widgets.map((widget) => {
        if (widget.kind !== 'light' || !isNumber(widget.layout?.h)) {
          return widget;
        }
        const targetHeight = widget.isOn ? 3 : 1;
        const currentHeight = Math.max(1, Math.round(widget.layout.h));
        if (currentHeight === targetHeight) {
          return widget;
        }
        return {
          ...widget,
          layout: {
            ...widget.layout,
            i: widget.id,
            h: targetHeight,
          },
        };
      })
    : [];

  return {
    version: 8,
    sections,
    widgets,
  };
}

export function migrateStoredLayoutV8ToV9(layout: StoredLayout): StoredLayout {
  if (layout.version !== 8) {
    return layout;
  }

  const sections = Array.isArray(layout.sections) ? layout.sections : [];
  const widgets = Array.isArray(layout.widgets)
    ? layout.widgets.map((widget) => {
        if (widget.kind !== 'light' || !isNumber(widget.layout?.h)) {
          return widget;
        }
        const currentHeight = Math.max(1, Math.round(widget.layout.h));
        const targetMinHeight = widget.isOn ? 3 : 2;
        const nextHeight = Math.max(targetMinHeight, currentHeight);
        if (currentHeight === nextHeight) {
          return widget;
        }
        return {
          ...widget,
          layout: {
            ...widget.layout,
            i: widget.id,
            h: nextHeight,
          },
        };
      })
    : [];

  return {
    version: 9,
    sections,
    widgets,
  };
}
