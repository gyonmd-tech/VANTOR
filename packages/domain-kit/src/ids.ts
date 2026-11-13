/** Injectable clock so domain code stays deterministic in tests (docs/foundation/07 §2). */
export interface Clock {
  now(): Date;
}
export const systemClock: Clock = { now: () => new Date() };

/**
 * UUID v7 (RFC 9562): 48-bit unix ms timestamp + random. Time-ordered, so it indexes well
 * and is safe to expose. `msecs` is injectable for tests.
 */
export function uuidv7(msecs: number = Date.now()): string {
  // Web Crypto: available in Node ≥ 19 and every browser, so the register can use it offline.
  const bytes = globalThis.crypto.getRandomValues(new Uint8Array(16));
  const ts = BigInt(msecs);
  for (let i = 0; i < 6; i++) bytes[i] = Number((ts >> BigInt(8 * (5 - i))) & 0xffn);
  bytes[6] = (bytes[6]! & 0x0f) | 0x70; // version 7
  bytes[8] = (bytes[8]! & 0x3f) | 0x80; // variant 10
  const h = Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`;
}
