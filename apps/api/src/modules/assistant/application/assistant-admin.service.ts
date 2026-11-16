import { Inject, Injectable, Logger, type OnModuleDestroy, type OnModuleInit } from '@nestjs/common';
import {
  AI_MODEL_PRESETS,
  aiCostIdr,
  type AiSettingsDto,
  type AiSettingsInput,
  type AssistantLogDetailDto,
  type AssistantLogRow,
  type AssistantTestResult,
  type AssistantUsageDto,
  type Paginated,
} from '@vantor/contracts';
import { DomainError, jakartaDateOf } from '@vantor/domain-kit';
import { Prisma } from '../../../generated/prisma/client.js';
import { AppConfig } from '../../../config.js';
import type { Actor } from '../../../platform/auth/actor.js';
import { AuditService } from '../../../platform/audit/audit.service.js';
import { seal } from '../../../platform/crypto/secret-box.js';
import { PrismaService } from '../../../platform/prisma/prisma.service.js';
import { ProviderError } from '../providers/llm.js';
import { testProvider } from '../providers/provider-factory.js';
import { AssistantSettingsService, type LoadedSettings } from './assistant-settings.service.js';
import { AssistantService, LLM_FACTORY, type LlmFactory } from './assistant.service.js';

export const RETENTION_DAYS = 90; // A10
const DAY_MS = 86_400_000;

type LogQuery = { userId?: string; from?: string; to?: string; feedback?: 'down'; page: number; pageSize: number };
type StepRow = { tool: string; input: unknown; summary: string; ok: boolean };

/** Strip the decrypted key: what may leave the server (AI-R06). */
export function publicSettings(s: LoadedSettings): AiSettingsDto {
  const { apiKey: _k, keyUnreadable: _u, ...dto } = s;
  return dto;
}

/** A Jakarta calendar date → the UTC instant of its midnight. */
const jakartaMidnight = (date: string) => new Date(`${date}T00:00:00+07:00`);

/**
 * Administrasi › Asisten AI (ADR-035 §5): settings, connection test, usage, the question log and
 * its 90-day retention. Settings need `assistant.settings.manage`; the log `assistant.log.view` (AI-R07).
 */
@Injectable()
export class AssistantAdminService implements OnModuleInit, OnModuleDestroy {
  private readonly log = new Logger('AssistantAdmin');
  private timer: NodeJS.Timeout | null = null;

  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly config: AppConfig,
    private readonly settings: AssistantSettingsService,
    private readonly assistant: AssistantService,
    @Inject(LLM_FACTORY) private readonly factory: LlmFactory,
  ) {}

  // Retention runs with the background workers (off in tests, which call purgeOld directly).
  onModuleInit(): void {
    if (!this.config.outboxWorker) return;
    const run = () =>
      this.purgeOld()
        .then((n) => n > 0 && this.log.log(`purged ${n} assistant messages older than ${RETENTION_DAYS} days`))
        .catch((err: unknown) => this.log.error({ err }, 'assistant log purge failed'));
    this.timer = setInterval(run, 6 * 3_600_000);
    this.timer.unref();
    setTimeout(run, 60_000).unref();
  }

  onModuleDestroy(): void {
    if (this.timer) clearInterval(this.timer);
  }

  /** Deletes messages older than 90 days and the conversations left empty (A10). */
  async purgeOld(now = new Date()): Promise<number> {
    const before = new Date(now.getTime() - RETENTION_DAYS * DAY_MS);
    const r = await this.prisma.aiMessage.deleteMany({ where: { createdAt: { lt: before } } });
    await this.prisma.aiConversation.deleteMany({ where: { messages: { none: {} }, updatedAt: { lt: before } } });
    return r.count;
  }

  // ── Settings ────────────────────────────────────────────────────────────────

  async getSettings(a: Actor): Promise<AiSettingsDto> {
    return publicSettings(await this.settings.load(a.companyId));
  }

  async saveSettings(a: Actor, input: AiSettingsInput): Promise<AiSettingsDto> {
    if (input.provider === 'openai_compatible' && !input.baseUrl) {
      throw new DomainError('ASSISTANT_SETTINGS_INVALID', 'Alamat server (base URL) wajib diisi untuk penyedia kompatibel OpenAI.');
    }
    const current = await this.prisma.aiSettings.findUnique({ where: { companyId: a.companyId } });
    let apiKeyEnc = current?.apiKeyEnc ?? null;
    if (input.clearKey) apiKeyEnc = null;
    if (input.apiKey) {
      if (!this.config.aiSettingsKey) throw new DomainError('ASSISTANT_SETTINGS_INVALID', 'Server belum punya AI_SETTINGS_KEY, jadi API key belum bisa disimpan. Hubungi pengelola server.');
      apiKeyEnc = seal(input.apiKey, this.config.aiSettingsKey);
    }
    const before = publicSettings(await this.settings.load(a.companyId));
    const data = {
      enabled: input.enabled,
      provider: input.provider,
      baseUrl: input.baseUrl,
      model: input.model,
      apiKeyEnc,
      priceIn: input.priceIn,
      priceOut: input.priceOut,
      currency: input.currency,
      usdRate: input.usdRate,
      perUserDaily: input.perUserDaily,
      companyDailyBudget: input.companyDailyBudget,
      companyDailyQuestions: input.companyDailyQuestions,
      updatedAt: new Date(),
      updatedBy: a.userId,
    };
    await this.prisma.tx(async (tx) => {
      await tx.aiSettings.upsert({ where: { companyId: a.companyId }, create: { companyId: a.companyId, ...data }, update: data });
      const after = { ...before, ...input, apiKey: undefined, clearKey: undefined, keySet: apiKeyEnc !== null };
      // AI-R06: only `keySet` is audited, never the key.
      await this.audit.record(tx, a, { action: current ? 'UPDATE' : 'CREATE', entity: 'core.ai_settings', entityId: a.companyId, before: current ? before : undefined, after });
    });
    return this.getSettings(a);
  }

  /** Tests the settings in the form (before saving): a typed key wins, else the stored one. */
  async test(a: Actor, input: AiSettingsInput): Promise<AssistantTestResult> {
    const stored = await this.settings.load(a.companyId);
    const apiKey = input.apiKey ?? (input.clearKey ? null : stored.apiKey);
    try {
      const p = this.factory({ provider: input.provider, model: input.model, baseUrl: input.baseUrl, apiKey });
      return await testProvider(p);
    } catch (e) {
      return { ok: false, ms: 0, tools: false, message: e instanceof ProviderError ? e.message : 'Pengaturan belum lengkap' };
    }
  }

  // ── Usage (last 30 days) ────────────────────────────────────────────────────

  async usage(a: Actor): Promise<AssistantUsageDto> {
    const today = jakartaDateOf(new Date());
    const since = new Date(jakartaMidnight(today).getTime() - 29 * DAY_MS);
    const rows = await this.prisma.$queryRaw<{ day: string; questions: bigint; input: bigint; output: bigint; cost: Prisma.Decimal; up: bigint; down: bigint }[]>`
      SELECT to_char(created_at AT TIME ZONE 'Asia/Jakarta', 'YYYY-MM-DD') AS day,
             COUNT(*) FILTER (WHERE role = 'user') AS questions,
             COALESCE(SUM(input_tokens), 0) AS input, COALESCE(SUM(output_tokens), 0) AS output,
             COALESCE(SUM(cost_idr), 0) AS cost,
             COUNT(*) FILTER (WHERE feedback = 'up') AS up, COUNT(*) FILTER (WHERE feedback = 'down') AS down
      FROM core.ai_messages WHERE company_id = ${a.companyId}::uuid AND created_at >= ${since}
      GROUP BY 1`;
    const byDay = new Map(rows.map((r) => [r.day, r]));
    const days = Array.from({ length: 30 }, (_, i) => {
      const date = jakartaDateOf(new Date(since.getTime() + i * DAY_MS + 12 * 3_600_000));
      const r = byDay.get(date);
      return { date, questions: Number(r?.questions ?? 0), inputTokens: Number(r?.input ?? 0), outputTokens: Number(r?.output ?? 0), costIdr: Number(r?.cost ?? 0), up: Number(r?.up ?? 0), down: Number(r?.down ?? 0) };
    });
    const users = await this.prisma.$queryRaw<{ user_id: string; name: string; questions: bigint; cost: Prisma.Decimal }[]>`
      SELECT m.user_id, u.full_name AS name, COUNT(*) FILTER (WHERE m.role = 'user') AS questions, COALESCE(SUM(m.cost_idr), 0) AS cost
      FROM core.ai_messages m JOIN core.users u ON u.id = m.user_id
      WHERE m.company_id = ${a.companyId}::uuid AND m.created_at >= ${since}
      GROUP BY 1, 2 ORDER BY questions DESC LIMIT 20`;
    const tokens = { inputTokens: days.reduce((s, d) => s + d.inputTokens, 0), outputTokens: days.reduce((s, d) => s + d.outputTokens, 0) };
    const s = await this.settings.load(a.companyId);
    return {
      days,
      byUser: users.map((u) => ({ userId: u.user_id, name: u.name, questions: Number(u.questions), costIdr: Number(u.cost) })),
      // The same 30 days of tokens priced on each preset: "what would this have cost on model X".
      compare: AI_MODEL_PRESETS.filter((p) => p.model).map((p) => ({ label: p.label, model: p.model, monthlyIdr: aiCostIdr(tokens, { priceIn: p.priceIn, priceOut: p.priceOut, currency: p.currency, usdRate: s.usdRate }) })),
    };
  }

  // ── Question log (AI-R07) ───────────────────────────────────────────────────

  async logs(a: Actor, q: LogQuery): Promise<Paginated<AssistantLogRow>> {
    const where: Prisma.AiMessageWhereInput = {
      companyId: a.companyId,
      role: 'assistant',
      ...(q.userId ? { userId: q.userId } : {}),
      ...(q.feedback ? { feedback: q.feedback } : {}),
      ...(q.from || q.to ? { createdAt: { ...(q.from ? { gte: jakartaMidnight(q.from) } : {}), ...(q.to ? { lt: new Date(jakartaMidnight(q.to).getTime() + DAY_MS) } : {}) } } : {}),
    };
    const [total, answers] = await Promise.all([
      this.prisma.aiMessage.count({ where }),
      this.prisma.aiMessage.findMany({ where, orderBy: { createdAt: 'desc' }, skip: (q.page - 1) * q.pageSize, take: q.pageSize }),
    ]);
    const convIds = [...new Set(answers.map((m) => m.conversationId))];
    const [questions, users] = await Promise.all([
      this.prisma.aiMessage.findMany({ where: { conversationId: { in: convIds }, role: 'user' }, select: { conversationId: true, text: true, createdAt: true }, orderBy: { createdAt: 'asc' } }),
      this.prisma.user.findMany({ where: { id: { in: [...new Set(answers.map((m) => m.userId))] } }, select: { id: true, fullName: true } }),
    ]);
    const name = new Map(users.map((u) => [u.id, u.fullName]));
    /** The question an answer replies to: the latest question of its conversation before it. */
    const questionOf = (convId: string, at: Date) => questions.filter((x) => x.conversationId === convId && x.createdAt <= at).at(-1)?.text ?? '';
    return {
      data: answers.map((m) => ({
        conversationId: m.conversationId,
        messageId: m.id,
        user: name.get(m.userId) ?? '—',
        question: questionOf(m.conversationId, m.createdAt),
        at: m.createdAt.toISOString(),
        provider: m.provider ?? '',
        model: m.model ?? '',
        tools: ((m.steps as StepRow[] | null) ?? []).map((s) => s.tool),
        costIdr: Number(m.costIdr),
        durationMs: m.durationMs,
        feedback: (m.feedback as AssistantLogRow['feedback']) ?? null,
      })),
      meta: { page: q.page, pageSize: q.pageSize, total },
    };
  }

  async logDetail(a: Actor, conversationId: string): Promise<AssistantLogDetailDto> {
    const conversation = await this.assistant.conversationDetail({ companyId: a.companyId, userId: null }, conversationId);
    const c = await this.prisma.aiConversation.findUniqueOrThrow({ where: { id: conversationId }, select: { userId: true } });
    const [user, answers] = await Promise.all([
      this.prisma.user.findUnique({ where: { id: c.userId }, select: { fullName: true } }),
      this.prisma.aiMessage.findMany({ where: { conversationId, role: 'assistant' }, orderBy: { createdAt: 'asc' }, select: { id: true, steps: true } }),
    ]);
    return {
      conversation,
      user: user?.fullName ?? '—',
      steps: answers.flatMap((m) => ((m.steps as StepRow[] | null) ?? []).map((s) => ({ messageId: m.id, ...s }))),
    };
  }

  async deleteLog(a: Actor, conversationId: string): Promise<void> {
    await this.prisma.tx(async (tx) => {
      const c = await tx.aiConversation.findFirst({ where: { id: conversationId, companyId: a.companyId }, select: { id: true, userId: true, title: true } });
      if (!c) throw new DomainError('ASSISTANT_CONVERSATION_NOT_FOUND', 'Percakapan tidak ditemukan.');
      await tx.aiConversation.delete({ where: { id: c.id } });
      await this.audit.record(tx, a, { action: 'DELETE', entity: 'core.ai_conversation', entityId: c.id, before: { userId: c.userId, title: c.title } });
    });
  }
}
