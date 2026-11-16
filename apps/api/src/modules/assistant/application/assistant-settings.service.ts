import { Injectable } from '@nestjs/common';
import { DEFAULT_AI_SETTINGS, isLocalUrl, type AiSettingsDto } from '@vantor/contracts';
import { AppConfig } from '../../../config.js';
import { open } from '../../../platform/crypto/secret-box.js';
import { PrismaService } from '../../../platform/prisma/prisma.service.js';
import type { ProviderConfig } from '../providers/provider-factory.js';

/** Settings as the server uses them: the DTO plus the decrypted key (never leaves this module — AI-R06). */
export type LoadedSettings = AiSettingsDto & { apiKey: string | null; keyUnreadable: boolean };

/** Reads the company's Asisten AI settings (ADR-035 §1); defaults when never saved. */
@Injectable()
export class AssistantSettingsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly config: AppConfig,
  ) {}

  async load(companyId: string): Promise<LoadedSettings> {
    const r = await this.prisma.aiSettings.findUnique({ where: { companyId } });
    if (!r) return { ...DEFAULT_AI_SETTINGS, updatedAt: null, apiKey: null, keyUnreadable: false };
    let apiKey: string | null = null;
    let keyUnreadable = false;
    if (r.apiKeyEnc) {
      try {
        if (!this.config.aiSettingsKey) throw new Error('no key');
        apiKey = open(r.apiKeyEnc, this.config.aiSettingsKey);
      } catch {
        keyUnreadable = true; // AI_SETTINGS_KEY missing or changed: the admin must enter the key again
      }
    }
    return {
      enabled: r.enabled,
      provider: r.provider as AiSettingsDto['provider'],
      baseUrl: r.baseUrl,
      model: r.model,
      keySet: r.apiKeyEnc !== null,
      isLocal: isLocalUrl(r.baseUrl),
      priceIn: r.priceIn.toString(),
      priceOut: r.priceOut.toString(),
      currency: r.currency as AiSettingsDto['currency'],
      usdRate: Number(r.usdRate),
      perUserDaily: r.perUserDaily,
      companyDailyBudget: r.companyDailyBudget.toString(),
      companyDailyQuestions: r.companyDailyQuestions,
      updatedAt: r.updatedAt?.toISOString() ?? null,
      apiKey,
      keyUnreadable,
    };
  }
}

export const providerConfigOf = (s: LoadedSettings): ProviderConfig => ({ provider: s.provider, model: s.model, baseUrl: s.baseUrl, apiKey: s.apiKey });

/** A paid model is limited by a Rupiah budget; a free one by a number of questions (A4). */
export const isPaid = (s: Pick<AiSettingsDto, 'priceIn' | 'priceOut'>): boolean => Number(s.priceIn) > 0 || Number(s.priceOut) > 0;
