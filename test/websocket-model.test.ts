import { expect, it } from 'vitest';
import { createTemporaryWebSocketRequest, createTemporaryRequest } from '@/utils/temporaryRequest';
import { requestDraftFingerprint, prepareRequestForPersistence } from '@/utils/requestDraft';
import { validateProtocol, outgoingText } from '@/services/websocket/model';

it('keeps old HTTP requests readable and rejects unknown protocols', () => {
  expect(() => validateProtocol(createTemporaryRequest())).not.toThrow();
  expect(() => validateProtocol({ kind: 'unknown' })).toThrow();
  expect(() => validateProtocol({ kind: 'websocket', method: 'GET' })).toThrow();
});
it('round trips templates and detects edited drafts', () => {
  const req = createTemporaryWebSocketRequest();
  const before = requestDraftFingerprint(req);
  req.websocket.templates.push({ name: 'test', format: 'Text', text: 'hello' });
  expect(requestDraftFingerprint(req)).not.toBe(before);
  expect(prepareRequestForPersistence(req)).toMatchObject({
    id: req.id,
    kind: 'websocket',
    websocket: req.websocket,
  });
});
it('validates substituted JSON without rounding large integers', () => {
  const message = { format: 'JSON' as const, text: '{"id":{{id}}}' };
  expect(() => outgoingText(message, (x) => x)).toThrow();
  expect(outgoingText(message, (x) => x.replace('{{id}}', '993399339933993399'))).toBe(
    '{"id":993399339933993399}',
  );
});
