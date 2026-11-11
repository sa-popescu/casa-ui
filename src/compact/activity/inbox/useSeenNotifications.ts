// Tells which of the inbox's notifications were really on screen.
import { useEffect, useRef } from 'react';

// Reports each notification once it has been at least half on screen.
// Without IntersectionObserver every notification drawn counts as seen.
export function useSeenNotifications(onSeen: (id: string) => void) {
  const onSeenRef = useRef(onSeen);
  onSeenRef.current = onSeen;
  const observerRef = useRef<IntersectionObserver | null>(null);
  const idByElement = useRef(new WeakMap<Element, string>());

  useEffect(() => {
    if (typeof IntersectionObserver === 'undefined') return undefined;
    const observer = new IntersectionObserver((entries) => {
      for (const entry of entries) {
        if (!entry.isIntersecting) continue;
        const id = idByElement.current.get(entry.target);
        if (id) onSeenRef.current(id);
        observer.unobserve(entry.target);
      }
    }, { threshold: 0.5 });
    observerRef.current = observer;
    return () => {
      observer.disconnect();
      observerRef.current = null;
    };
  }, []);

  return (id: string) => (element: HTMLLIElement | null) => {
    if (!element) return;
    if (typeof IntersectionObserver === 'undefined') {
      onSeenRef.current(id);
      return;
    }
    idByElement.current.set(element, id);
    observerRef.current?.observe(element);
  };
}
