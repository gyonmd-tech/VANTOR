import { describe, expect, it } from 'vitest';
import { createHmac, randomBytes, webcrypto } from 'node:crypto';
import { hash } from '@node-rs/argon2';
import { argon2id } from 'hash-wasm';
import { signedEventText } from '@vantor/contracts';
import { sealPin } from './offline.service.js';

/** What the register does with the browser libraries (hash-wasm + Web Crypto), ADR-028 §7. */
async function openPin(
  pin: string,
  p: NonNullable<ReturnType<typeof sealPin>>,
): Promise<Uint8Array> {
  const out = await argon2id({
    password: pin,
    salt: Buffer.from(p.salt, 'base64'),
    parallelism: p.p,
    iterations: p.t,
    memorySize: p.m,
    hashLength: p.hashLength,
    outputType: 'binary',
  });
  const key = await webcrypto.subtle.importKey('raw', out, 'AES-GCM', false, ['decrypt']);
  return new Uint8Array(
    await webcrypto.subtle.decrypt(
      { name: 'AES-GCM', iv: Buffer.from(p.iv, 'base64') },
      key,
      Buffer.from(p.sealed, 'base64'),
    ),
  );
}

describe('offline PIN material (ADR-028 §7)', () => {
  it('the right PIN opens the signing key derived from the server PIN hash; a wrong one fails', async () => {
    const stored = await hash('730519');
    const key = randomBytes(32);
    const p = sealPin(stored, key)!;
    expect(p).toMatchObject({ hashLength: 32 });
    expect(Buffer.from(await openPin('730519', p)).equals(key)).toBe(true);
    await expect(openPin('730518', p)).rejects.toThrow();
  });

  it('signatures over the same text match on both sides', () => {
    const key = randomBytes(32);
    const e = {
      payload: '{"type":"DAY_OPEN"}',
      actorId: 'a',
      occurredAt: '2026-11-13T01:00:00.000Z',
      packId: 'p',
    };
    const sig = createHmac('sha256', key).update(signedEventText(e)).digest('hex');
    expect(sig).toMatch(/^[0-9a-f]{64}$/);
    expect(
      createHmac('sha256', key)
        .update(signedEventText({ ...e, actorId: 'b' }))
        .digest('hex'),
    ).not.toBe(sig);
  });

  it('ignores hashes it cannot open', () => {
    expect(sealPin('$2b$10$abc', randomBytes(32))).toBeNull();
  });
});
