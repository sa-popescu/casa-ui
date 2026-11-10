// The messages another device sent to this screen: shown, closed by hand or
// by themselves, and marked as seen.
import { useCallback, useRef, useState, type RefObject } from 'react';
import { DEVICE_SEEN_TYPE, type DeviceCommand } from '../../../services/deviceProtocol';
import type { ShownMessage } from '../DeviceOverlays';
import type { DeviceIdentity } from '../deviceIdentity';
import { playMessageChime } from '../messageChime';
import type { AgentAsk } from './agentTypes';

// Messages on the screen at once: the newest few.
const MAX_SHOWN_MESSAGES = 3;
// How long a message stays, unless it was sent to stay until closed.
const MESSAGE_SHOWN_MS = 12_000;

type MessageCommand = Extract<DeviceCommand, { command: 'message' }>;

export function useShownMessages({ ask, identityRef }: { ask: AgentAsk; identityRef: RefObject<DeviceIdentity> }) {
  const [messages, setMessages] = useState<ShownMessage[]>([]);
  const messageSequence = useRef(0);
  // The timers that take a message away again, by message id.
  const messageTimers = useRef(new Map<number, number>());

  const closeMessage = useCallback((id: number) => {
    window.clearTimeout(messageTimers.current.get(id));
    messageTimers.current.delete(id);
    setMessages((current) => current.filter((message) => message.id !== id));
  }, []);

  const clearMessages = useCallback(() => {
    messageTimers.current.forEach((timer) => window.clearTimeout(timer));
    messageTimers.current.clear();
    setMessages([]);
  }, []);

  const showMessage = useCallback(
    (command: MessageCommand) => {
      // Drawn over every page (DeviceOverlays), not as a toast: the toasts
      // sit under the baby monitor and the screensaver, where a message
      // sent to a wall tablet was never seen.
      messageSequence.current += 1;
      const id = messageSequence.current;
      setMessages((current) =>
        [...current, { id, text: command.text, from: command.from, receipt: command.id }].slice(-MAX_SHOWN_MESSAGES),
      );
      // Silent where the browser does not let the page make sound yet.
      if (command.chime) void playMessageChime();
      // Sent to stay, it waits to be closed; otherwise it goes by itself.
      if (!command.keep) messageTimers.current.set(id, window.setTimeout(() => closeMessage(id), MESSAGE_SHOWN_MS));
    },
    [closeMessage],
  );

  // Someone tapped "Seen": the message goes and its sender is told.
  const seeMessage = useCallback(
    (id: number, receipt: string) => {
      closeMessage(id);
      void ask({ type: DEVICE_SEEN_TYPE, device_id: identityRef.current.id, message_id: receipt }).catch(() => undefined);
    },
    [ask, closeMessage, identityRef],
  );

  return { messages, showMessage, closeMessage, clearMessages, seeMessage, messageTimers };
}
