import { describe, expect, it } from 'vitest';
import { aiCostIdr, aiSettingsSchema, askSchema, DEFAULT_AI_SETTINGS, isLocalUrl } from './assistant';

describe('Asisten AI — pengaturan & biaya (ADR-035)', () => {
  it('biaya per panggilan dalam Rp dari harga per 1 jt token', () => {
    const opus = { priceIn: '4', priceOut: '20', currency: 'USD' as const, usdRate: 16300 };
    expect(aiCostIdr({ inputTokens: 15_000, outputTokens: 1_000 }, opus)).toBe(1304); // ($0.06 + $0.02) × 16.300
    expect(aiCostIdr({ inputTokens: 50_000, outputTokens: 5_000 }, { ...opus, priceIn: '0', priceOut: '0' })).toBe(0);
    expect(aiCostIdr({ inputTokens: 1_000_000, outputTokens: 0 }, { priceIn: '500', priceOut: '0', currency: 'IDR', usdRate: 16300 })).toBe(500);
  });

  it('penyedia lokal dikenali (tanpa peringatan pihak ketiga)', () => {
    expect(isLocalUrl('http://localhost:11434/v1')).toBe(true);
    expect(isLocalUrl('http://127.0.0.1:8080/v1')).toBe(true);
    expect(isLocalUrl('https://api.example.com/v1')).toBe(false);
    expect(isLocalUrl(null)).toBe(false);
  });

  it('skema pengaturan & pertanyaan', () => {
    const base = { ...DEFAULT_AI_SETTINGS, enabled: true, model: 'model-x', baseUrl: 'https://api.example.com/v1' };
    expect(aiSettingsSchema.safeParse(base).success).toBe(true);
    expect(aiSettingsSchema.safeParse({ ...base, priceIn: '-1' }).success).toBe(false);
    expect(aiSettingsSchema.safeParse({ ...base, baseUrl: 'bukan url' }).success).toBe(false);
    expect(askSchema.safeParse({ question: 'x'.repeat(1001) }).success).toBe(false);
    expect(askSchema.safeParse({ question: '  Omzet minggu ini?  ' })).toMatchObject({ success: true, data: { question: 'Omzet minggu ini?' } });
  });
});
