// Whether the property sheet is open, and the property names being typed in
// it before they are saved. The drafts outlive the sheet, so closing it and
// opening it again keeps what was typed.
import React from 'react';

export function usePropertySheet() {
  const [isPropertyLayerOpen, setIsPropertyLayerOpen] = React.useState(false);
  const [propertyNameDrafts, setPropertyNameDrafts] = React.useState<Record<string, string>>({});
  return {
    isOpen: isPropertyLayerOpen,
    setIsOpen: setIsPropertyLayerOpen,
    nameDrafts: propertyNameDrafts,
    setNameDrafts: setPropertyNameDrafts,
  };
}

export type PropertySheetState = ReturnType<typeof usePropertySheet>;
