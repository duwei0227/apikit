import { expect, it } from 'vitest';
import { handshake } from '@/services/websocket/model';
import { createTemporaryWebSocketRequest } from '@/utils/temporaryRequest';
import { timeline, acceptEvent } from '@/services/websocket/session';

it('isolates sessions, bounds history and ignores terminal duplicates', () => {
  const s = timeline();
  s.sessionId = 'current';
  const event = { sessionId: 'current', type: 'received', text: 'hello', seq: 1 };
  expect(acceptEvent(s, { ...event, sessionId: 'old' })).toBe(false);
  for (let seq = 1; seq <= 1002; seq++) acceptEvent(s, { ...event, seq });
  expect(s.rows.length).toBe(1000);
  expect(s.dropped).toBe(2);
  expect(s.received).toBe(1002);
  acceptEvent(s, { ...event, type: 'closed' });
  expect(acceptEvent(s, event)).toBe(false);
});
it('rejects duplicate credentials and reserved headers', () => {
  const req = createTemporaryWebSocketRequest();
  req.url = 'wss://example.com';
  req.auth.type = 'bearer';
  req.headers = [{ key: 'Authorization', value: 'token', enabled: true }];
  expect(() => handshake(req, (s) => s)).toThrow(/Duplicate/);
  req.headers[0].key = 'Host';
  expect(() => handshake(req, (s) => s)).toThrow(/Reserved/);
});

it('allows an IPv6 handshake while escaping query delimiters', () => {
  const req = createTemporaryWebSocketRequest();
  req.url = 'ws://[::1]:8080/ws';
  req.params = [{ key: 'topic', value: 'a&b', enabled: true }];
  expect(handshake(req, (s) => s).url).toBe('ws://[::1]:8080/ws?topic=a%26b');
});
