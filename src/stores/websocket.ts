import { defineStore } from 'pinia';
import { shallowReactive } from 'vue';
import { Channel, invoke } from '@tauri-apps/api/core';
import { generateId } from '@/utils/id-generator';
import { timeline, acceptEvent, type Timeline } from '@/services/websocket/session';
import type { handshake } from '@/services/websocket/model';

export const useWebSockets = defineStore('websocket', () => {
  const sessions = shallowReactive(new Map<string, Timeline>());
  function attach(id: string) {
    const state = shallowReactive(timeline());

    sessions.set(id, state);
    return state;
  }
  async function connect(requestId: string, options: ReturnType<typeof handshake>) {
    const s = sessions.get(requestId);
    if (!s || s.sessionId) return;
    const sessionId = generateId();
    s.sessionId = sessionId;
    s.phase = 'Connecting';
    s.details = '';
    const onEvent = new Channel<unknown>();
    let pending: unknown[] = [];
    let scheduled = false;
    function flush() {
      scheduled = false;
      let throughSeq = 0;
      for (const event of pending) {
        if (!acceptEvent(s!, event)) continue;
        const seq = (event as Record<string, unknown>).seq;
        if (typeof seq === 'number') throughSeq = seq;
      }
      // Notify Vue once per batch. Eviction from a proxied array would trigger every shifted index.
      if (pending.length) s!.rows = s!.rows.slice();
      pending = [];
      if (throughSeq)
        void invoke('ws_ack', { sessionId, throughSeq }).catch(() => {
          if (sessions.get(requestId)?.sessionId === sessionId) void close(requestId);
        });
    }
    onEvent.onmessage = (event) => {
      if (
        s.sessionId !== sessionId ||
        !event ||
        typeof event !== 'object' ||
        !('requestId' in event) ||
        event.requestId !== requestId
      )
        return;
      pending.push(event);
      if (!scheduled) {
        scheduled = true;
        setTimeout(flush, 16);
      }
    };
    try {
      await invoke('ws_connect', { requestId, sessionId, options, onEvent });
      if ((s.phase as string) === 'Closing' || sessions.get(requestId) !== s)
        await invoke('ws_close', { sessionId });
    } catch {
      acceptEvent(s, { sessionId, type: 'failed', text: 'Could not start the WebSocket session' });
      s.rows = s.rows.slice();
    }
  }
  async function close(id: string) {
    const s = sessions.get(id);
    if (!s?.sessionId) return;
    const sessionId = s.sessionId;
    s.phase = 'Closing';
    try {
      await invoke('ws_close', { sessionId });
    } catch {
      acceptEvent(s, { sessionId, type: 'failed', text: 'Failed to close session' });
      s.rows = s.rows.slice();
    }
  }
  function detach(id: string) {
    void close(id);
    sessions.delete(id);
  }
  async function send(id: string, text: string) {
    const s = sessions.get(id);
    if (s?.phase !== 'Connected') throw Error('Not connected');
    await invoke('ws_send', { sessionId: s.sessionId, text });
  }
  return { sessions, attach, connect, close, detach, send };
});
