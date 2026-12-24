import type { Request, WsMessage } from '@/types/models';
import { buildRequestUrl } from '@/utils/urlQuery';

export const MAX_MESSAGE = 4 * 1024 * 1024;
export function validateProtocol(value: unknown) {
  const r = value as Partial<Request> | null;
  if (!r || typeof r !== 'object') throw Error('Invalid request');
  if ((r.kind === undefined || r.kind === 'http') && r.method !== 'WS' && !r.websocket) return;
  const ws = r.websocket;
  if (
    r.kind !== 'websocket' ||
    r.method !== 'WS' ||
    !ws ||
    !Array.isArray(ws.templates) ||
    typeof ws.protocols !== 'string' ||
    !Number.isInteger(ws.timeoutMs) ||
    ![ws.message, ...ws.templates].every(
      (m) => m && ['Text', 'JSON'].includes(m.format) && typeof m.text === 'string',
    ) ||
    !ws.templates.every((m) => typeof m.name === 'string')
  )
    throw Error('Invalid request protocol or WebSocket configuration');
}

function resolved(text: string) {
  if (/\{\{[^{}]+\}\}/.test(text)) throw Error('Unresolved variable');
  return text;
}

export function outgoingText(message: WsMessage, resolve: (s: string) => string) {
  const text = resolved(resolve(message.text));
  if (new TextEncoder().encode(text).length > MAX_MESSAGE) throw Error('Message exceeds 4 MiB');
  if (message.format === 'JSON') {
    try {
      JSON.parse(text);
    } catch {
      throw Error('Invalid JSON');
    }
  }
  return text;
}

export function handshake(r: Request, resolve: (s: string) => string) {
  const ws = r.websocket!;
  const url = buildRequestUrl(r.url, r.params, { transform: (s) => resolved(resolve(s)), autoEncode: false });
  if (!/^wss?:\/\//i.test(url) || url.includes('#')) throw Error('Enter a valid ws:// or wss:// URL');
  // URL normalizes paths without escaping the brackets around IPv6 hosts.
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    throw Error('Invalid WebSocket URL');
  }
  if (parsed.username || parsed.password) throw Error('Use Auth instead of URL credentials');
  const headers = r.headers
    .filter((h) => h.enabled && h.key)
    .map((h) => [resolved(resolve(h.key)).trim(), resolved(resolve(h.value))]);
  if (headers.some(([k]) => /^(host$|upgrade$|connection$|sec-websocket-)/i.test(k)))
    throw Error('Reserved handshake header');
  const auth = r.auth;
  if (auth.type === 'bearer') headers.push(['Authorization', 'Bearer ' + resolved(resolve(auth.token))]);
  if (auth.type === 'basic') {
    const bytes = new TextEncoder().encode(
      resolved(resolve(auth.username)) + ':' + resolved(resolve(auth.password)),
    );
    headers.push(['Authorization', 'Basic ' + btoa(Array.from(bytes, (b) => String.fromCharCode(b)).join(''))]);
  }
  if (headers.filter(([k]) => k.toLowerCase() === 'authorization').length > 1)
    throw Error('Duplicate Authorization');
  const protocols = resolved(resolve(ws.protocols))
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
  if (!Number.isInteger(ws.timeoutMs) || ws.timeoutMs < 1 || ws.timeoutMs > 120000)
    throw Error('Timeout must be 1–120000 ms');
  return { url: parsed.href, headers, protocols, timeoutMs: ws.timeoutMs };
}
