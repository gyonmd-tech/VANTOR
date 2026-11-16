import { describe, expect, it } from 'vitest';
import { open, seal } from './secret-box.js';

describe('secret-box (ADR-035: kunci penyedia AI tersimpan terenkripsi)', () => {
  it('bolak-balik, acak tiap kali, tidak memuat teks asli', () => {
    const a = seal('sk-rahasia-123', 'kunci-aplikasi-panjang');
    const b = seal('sk-rahasia-123', 'kunci-aplikasi-panjang');
    expect(a).not.toBe(b);
    expect(a).not.toContain('rahasia');
    expect(open(a, 'kunci-aplikasi-panjang')).toBe('sk-rahasia-123');
  });

  it('kunci aplikasi lain atau data diubah → gagal', () => {
    const a = seal('sk-rahasia-123', 'kunci-aplikasi-panjang');
    expect(() => open(a, 'kunci-lain-yang-panjang')).toThrow();
    const raw = Buffer.from(a, 'base64');
    raw[raw.length - 1] = raw[raw.length - 1]! ^ 1;
    expect(() => open(raw.toString('base64'), 'kunci-aplikasi-panjang')).toThrow();
  });
});
