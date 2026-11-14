import { Injectable } from '@nestjs/common';
import { randomBytes } from 'node:crypto';
import { DomainError, uuidv7 } from '@vantor/domain-kit';
import type { DisplayClaimDto, DisplayPairDto, DisplaySnapshot } from '@vantor/contracts';
import { PrismaService } from '../../../platform/prisma/prisma.service.js';
import type { Actor } from '../../../platform/auth/actor.js';
import { PosScope, randomCode, sha256 } from './support.js';
import { PosOfflineService } from './offline.service.js';

const CODE_MINUTES = 10;
const TOKEN_DAYS = 30;

/**
 * A separate customer display (spec m7c C5, ADR-029 §3, POS-R29): the register shows a one-time code
 * as a QR, the tablet claims it for a read-only display token, the register pushes snapshots and the
 * tablet polls the latest one. Snapshots live in memory (one API instance; a restart = next push).
 */
@Injectable()
export class PosDisplayService {
  private readonly last = new Map<string, { version: number; snapshot: DisplaySnapshot }>();

  constructor(
    private readonly prisma: PrismaService,
    private readonly scope: PosScope,
    private readonly offline: PosOfflineService,
  ) {}

  async pair(actor: Actor, terminalId: string | undefined, token: string | undefined): Promise<DisplayPairDto> {
    const t = await this.scope.device(this.prisma, actor, terminalId, token);
    const code = randomCode(6);
    const expires = new Date(Date.now() + CODE_MINUTES * 60_000);
    // One pending code per terminal; paired displays keep working.
    await this.prisma.posDisplayPairing.deleteMany({ where: { terminalId: t.id, pairedAt: null } });
    await this.prisma.posDisplayPairing.create({ data: { id: uuidv7(), companyId: t.companyId, terminalId: t.id, codeHash: sha256(code), codeExpires: expires } });
    return { code, expiresAt: expires.toISOString() };
  }

  async claim(code: string): Promise<DisplayClaimDto> {
    const p = await this.prisma.posDisplayPairing.findFirst({ where: { codeHash: sha256(code.toUpperCase()), pairedAt: null, codeExpires: { gt: new Date() } } });
    if (!p) throw new DomainError('POS_DISPLAY_CODE_INVALID', 'Kode layar tidak dikenal atau kedaluwarsa — minta kode baru di kasir');
    const t = await this.prisma.posTerminal.findUniqueOrThrow({ where: { id: p.terminalId } });
    if (!t.isActive) throw new DomainError('POS_DISPLAY_CODE_INVALID', 'Terminal tidak aktif');
    const token = randomBytes(24).toString('base64url');
    const expiresAt = new Date(Date.now() + TOKEN_DAYS * 86_400_000);
    await this.prisma.posDisplayPairing.update({ where: { id: p.id }, data: { tokenHash: sha256(token), pairedAt: new Date(), expiresAt, codeHash: sha256(randomBytes(16).toString('hex')) } });
    const b = (await this.scope.org.branchContacts(this.prisma, t.companyId, [t.branchId])).get(t.branchId);
    return { token, terminal: { code: t.code, name: t.name }, store: b?.name ?? '', expiresAt: expiresAt.toISOString() };
  }

  /** The register's latest screen (device-authenticated, like the offline sync). */
  async push(terminalId: string | undefined, token: string | undefined, snapshot: DisplaySnapshot): Promise<{ version: number }> {
    const t = await this.offline.terminal(this.prisma, terminalId, token);
    const version = (this.last.get(t.id)?.version ?? 0) + 1;
    this.last.set(t.id, { version, snapshot });
    return { version };
  }

  /** Newer than `since` → the snapshot; otherwise just the version (the tablet keeps its screen). */
  async current(displayToken: string | undefined, since: number): Promise<{ version: number; snapshot: DisplaySnapshot | null; terminal: string }> {
    if (!displayToken) throw new DomainError('POS_DISPLAY_FORBIDDEN', 'Layar belum dipasangkan');
    const p = await this.prisma.posDisplayPairing.findUnique({ where: { tokenHash: sha256(displayToken) } });
    if (!p || !p.expiresAt || p.expiresAt < new Date()) throw new DomainError('POS_DISPLAY_FORBIDDEN', 'Layar perlu dipasangkan ulang');
    const t = await this.prisma.posTerminal.findUnique({ where: { id: p.terminalId }, select: { code: true, isActive: true, deviceTokenHash: true } });
    if (!t?.isActive || !t.deviceTokenHash) throw new DomainError('POS_DISPLAY_FORBIDDEN', 'Terminal sudah dicabut');
    const e = this.last.get(p.terminalId);
    return { version: e?.version ?? 0, snapshot: e && e.version > since ? e.snapshot : null, terminal: t.code };
  }
}
