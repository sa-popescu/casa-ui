// Home Assistant's registry events on the direct connection, for those who
// asked to hear about them.
import { useCallback, type RefObject } from 'react';
import type { Connection } from 'home-assistant-js-websocket';
import { HA_REGISTRY_EVENT_TYPES, HA_REGISTRY_KINDS, type HaRegistryKind } from '../../services/haRegistryService';
import type { LiveConnectionRef } from './liveConnectionTypes';

// One Home Assistant event on this connection; refused where the connection
// cannot subscribe (an older library, a test double).
export function subscribeConnectionEvent(connection: Connection, eventType: string, onEvent: () => void) {
  if (typeof connection.subscribeEvents !== 'function') {
    return Promise.reject(new Error('Event subscriptions are not available on this connection.'));
  }
  return connection.subscribeEvents(onEvent, eventType);
}

export function useRegistryEvents({
  connectionRef,
  registryListenersRef,
  registryUnsubscribesRef,
}: {
  connectionRef: LiveConnectionRef;
  registryListenersRef: RefObject<Set<(kind: HaRegistryKind) => void>>;
  registryUnsubscribesRef: RefObject<Array<() => void> | null>;
}) {
  const stopRegistryEvents = useCallback(() => {
    registryUnsubscribesRef.current?.forEach((unsubscribe) => unsubscribe());
    registryUnsubscribesRef.current = null;
  }, [
    // From the connection hook: they never change, and are listed for the lint rule only.
    registryUnsubscribesRef,
  ]);

  // Home Assistant's registry events on this connection, for as long as
  // someone listens. The library renews them itself after a reconnect.
  const startRegistryEvents = useCallback((connection: Connection) => {
    if (registryUnsubscribesRef.current || registryListenersRef.current.size === 0) return;
    const unsubscribes: Array<() => void> = [];
    registryUnsubscribesRef.current = unsubscribes;
    HA_REGISTRY_KINDS.forEach((kind) => {
      void subscribeConnectionEvent(connection, HA_REGISTRY_EVENT_TYPES[kind], () => {
        registryListenersRef.current.forEach((listener) => listener(kind));
      })
        .then((unsubscribe) => {
          if (registryUnsubscribesRef.current === unsubscribes) {
            unsubscribes.push(() => void unsubscribe().catch(() => undefined));
          } else {
            void unsubscribe().catch(() => undefined);
          }
        })
        .catch((subscribeError: unknown) => {
          // A user Home Assistant does not let read this event; the registry
          // service keeps what it loaded.
          console.warn('[CasaUI:registry] event subscription refused', HA_REGISTRY_EVENT_TYPES[kind], subscribeError);
        });
    });
  }, [
    // From the connection hook: they never change, and are listed for the lint rule only.
    registryUnsubscribesRef, registryListenersRef,
  ]);

  const subscribeRegistryEvents = useCallback(
    (listener: (kind: HaRegistryKind) => void) => {
      registryListenersRef.current.add(listener);
      if (connectionRef.current) startRegistryEvents(connectionRef.current);
      return () => {
        registryListenersRef.current.delete(listener);
        if (registryListenersRef.current.size === 0) stopRegistryEvents();
      };
    },
    [
      startRegistryEvents, stopRegistryEvents,
      // From the connection hook: they never change, and are listed for the lint rule only.
      registryListenersRef, connectionRef,
    ],
  );

  return { startRegistryEvents, stopRegistryEvents, subscribeRegistryEvents };
}
