export interface Row {
  id: number;
  type: 'sent' | 'received' | 'binary' | 'opened' | 'closed' | 'failed';
  text: string;
  size: number;
  bytes: number;
  time: string;
}
export function timeline() {
  return {
    sessionId: '',
    phase: 'Disconnected' as 'Disconnected' | 'Connecting' | 'Connected' | 'Closing',
    rows: [] as Row[],
    sent: 0,
    received: 0,
    dropped: 0,
    bytes: 0,
    nextId: 0,
    started: 0,
    details: '',
  };
}
export type Timeline = ReturnType<typeof timeline>;
export function acceptEvent(s: Timeline, value: unknown) {
  if (!value || typeof value !== 'object' || !s.sessionId) return false;
  const e = value as Record<string, unknown>;
  if (s.sessionId !== e.sessionId || typeof e.text !== 'string') return false;
  const type = e.type;
  if (type === 'opened') {
    if (s.phase !== 'Closing') s.phase = 'Connected';
    s.started = Date.now();
    s.details = JSON.stringify(e.details ?? {}, null, 2);
    s.sent = s.received = 0;
  } else if (type === 'closed' || type === 'failed') {
    s.phase = 'Disconnected';
    s.sessionId = '';
  } else if (type === 'sent') s.sent++;
  else if (type === 'received' || type === 'binary') s.received++;
  else return false;
  const bytes = new TextEncoder().encode(e.text).length;
  s.rows.push({
    id: ++s.nextId,
    type,
    text: e.text,
    bytes,
    size: typeof e.size === 'number' ? e.size : bytes,
    time: new Date().toTimeString().slice(0, 8),
  });
  s.bytes += bytes;
  while (s.rows.length > 1000 || s.bytes > 8 * 1024 * 1024) {
    s.bytes -= s.rows.shift()!.bytes;
    s.dropped++;
  }
  return true;
}
