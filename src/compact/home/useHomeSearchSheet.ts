// Home's search sheet: whether it is open, where the focus goes back to, and
// the keyboard shortcut that opens it.
import { useEffect, useRef, useState } from 'react';
import { shouldOpenSearchFromShortcut } from './searchShortcut';

export function useHomeSearchSheet(isEditingLayout: boolean) {
  const [isSearchOpen, setIsSearchOpen] = useState(false);
  const pageRef = useRef<HTMLDivElement | null>(null);
  const searchButtonRef = useRef<HTMLButtonElement | null>(null);

  // The search sheet gives focus back to whatever had it, and so does a device
  // opened from it. After Ctrl+K from nowhere in particular, that is the
  // search button, not the top of the document.
  const openSearch = () => {
    const active = document.activeElement;
    if (!active || active === document.body) searchButtonRef.current?.focus({ preventScroll: true });
    setIsSearchOpen(true);
  };
  const openSearchRef = useRef(openSearch);
  openSearchRef.current = openSearch;

  // Ctrl+K (Cmd+K on a Mac) opens the search from anywhere on Home.
  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      if (!shouldOpenSearchFromShortcut(event, { isEditing: isEditingLayout, home: pageRef.current })) return;
      event.preventDefault();
      openSearchRef.current();
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isEditingLayout]);

  return { isSearchOpen, setIsSearchOpen, openSearch, pageRef, searchButtonRef };
}
