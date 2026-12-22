import { describe, expect, it } from 'vitest';
import { signWebhook, verifyWebhookSignature } from '../../src/modules/payments/signature.js';

const secret = 'whsec_unit';
const body = '{"id":"evt_1"}';
const now = 1_800_000_000;
const verify = (header: string | undefined, raw = body, at = now) =>
  verifyWebhookSignature(header, Buffer.from(raw), secret, 300, at);

describe('webhook signatures', () => {
  it('accepts a correctly signed body', () => {
    expect(verify(signWebhook(secret, body, now))).toEqual({ ok: true, timestamp: now });
  });

  it('rejects a changed body, a wrong secret and a re-dated signature', () => {
    const header = signWebhook(secret, body, now);
    expect(verify(header, '{"id":"evt_2"}').ok).toBe(false);
    expect(verify(signWebhook('other', body, now)).ok).toBe(false);
    expect(verify(header.replace(`t=${now}`, `t=${now + 1}`)).ok).toBe(false);
  });

  it('rejects timestamps outside the window in either direction', () => {
    expect(verify(signWebhook(secret, body, now - 301)).ok).toBe(false);
    expect(verify(signWebhook(secret, body, now + 301)).ok).toBe(false);
    expect(verify(signWebhook(secret, body, now - 299)).ok).toBe(true);
  });

  it.each([
    undefined,
    '',
    'garbage',
    `t=${now}`,
    `v1=${'a'.repeat(64)}`,
    `t=x,v1=${'a'.repeat(64)}`,
  ])('rejects the malformed header %j', (header) => {
    expect(verify(header).ok).toBe(false);
  });

  it('accepts when any of several v1 signatures matches, as during secret rotation', () => {
    const valid = signWebhook(secret, body, now).split(',')[1];
    expect(verify(`t=${now},v1=${'0'.repeat(64)},${valid}`).ok).toBe(true);
  });
});
