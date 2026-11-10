import { Injectable } from '@nestjs/common';
import { DomainError, uuidv7 } from '@vantor/domain-kit';
import { MAPPING_KEYS, REPORT_GROUPS, type AccountDto, type AccountInput, type MappingDto, type MappingKey, type ReportGroup } from '@vantor/contracts';
import { PrismaService } from '../../../platform/prisma/prisma.service.js';
import { AuditService } from '../../../platform/audit/audit.service.js';
import type { Actor } from '../../../platform/auth/actor.js';
import { type Db, refOf } from './support.js';

type Input = AccountInput & { reportGroup: ReportGroup; parentId: string | null; isPostable: boolean; isActive: boolean };

/** Chart of accounts & posting-key mappings (spec C2, ACC-R06). */
@Injectable()
export class CoaService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
  ) {}

  async list(actor: Actor, db: Db = this.prisma): Promise<AccountDto[]> {
    const rows = await db.account.findMany({ where: { companyId: actor.companyId }, orderBy: { code: 'asc' } });
    const used = await db.$queryRaw<{ account_id: string }[]>`SELECT DISTINCT account_id FROM accounting.journal_lines WHERE company_id = ${actor.companyId}::uuid`;
    const usedIds = new Set(used.map((u) => u.account_id));
    return rows.map((r) => ({
      id: r.id,
      code: r.code,
      name: r.name,
      type: r.type as AccountDto['type'],
      reportGroup: r.reportGroup as ReportGroup,
      parentId: r.parentId,
      isPostable: r.isPostable,
      isActive: r.isActive,
      used: usedIds.has(r.id),
    }));
  }

  private async checkParent(db: Db, actor: Actor, parentId: string | null, group: ReportGroup, selfId?: string): Promise<void> {
    if (!parentId) return;
    if (parentId === selfId) throw new DomainError('ACC_ACCOUNT_PARENT_INVALID', 'Akun tidak bisa menjadi induk dirinya sendiri');
    const p = await db.account.findFirst({ where: { id: parentId, companyId: actor.companyId } });
    if (!p) throw new DomainError('ACC_ACCOUNT_PARENT_INVALID', 'Akun induk tidak ditemukan');
    if (p.isPostable) throw new DomainError('ACC_ACCOUNT_PARENT_INVALID', `${p.code} adalah akun rinci, tidak bisa menjadi induk`);
    if (REPORT_GROUPS[p.reportGroup as ReportGroup].type !== REPORT_GROUPS[group].type) throw new DomainError('ACC_ACCOUNT_PARENT_INVALID', 'Jenis akun harus sama dengan induknya');
  }

  create(actor: Actor, dto: Input): Promise<AccountDto> {
    return this.prisma.tx(async (tx) => {
      if (await tx.account.findUnique({ where: { companyId_code: { companyId: actor.companyId, code: dto.code } } })) throw new DomainError('ACC_DUPLICATE_ACCOUNT_CODE', `Kode ${dto.code} sudah dipakai`);
      await this.checkParent(tx, actor, dto.parentId, dto.reportGroup);
      const id = uuidv7();
      await tx.account.create({ data: { id, companyId: actor.companyId, code: dto.code, name: dto.name, type: REPORT_GROUPS[dto.reportGroup].type, reportGroup: dto.reportGroup, parentId: dto.parentId, isPostable: dto.isPostable, isActive: dto.isActive } });
      await this.audit.record(tx, actor, { action: 'CREATE', entity: 'accounting.account', entityId: id, after: { code: dto.code, name: dto.name } });
      return (await this.list(actor, tx)).find((a) => a.id === id)!;
    });
  }

  update(actor: Actor, id: string, dto: Input): Promise<AccountDto> {
    return this.prisma.tx(async (tx) => {
      const cur = (await this.list(actor, tx)).find((a) => a.id === id);
      if (!cur) throw new DomainError('ACC_ACCOUNT_NOT_FOUND', 'Akun tidak ditemukan');
      if (dto.code !== cur.code) throw new DomainError('ACC_ACCOUNT_CODE_LOCKED', 'Kode akun tidak bisa diubah');
      const type = REPORT_GROUPS[dto.reportGroup].type;
      if (cur.used && (type !== cur.type || dto.isPostable !== cur.isPostable)) throw new DomainError('ACC_ACCOUNT_IN_USE', 'Akun sudah dipakai jurnal: jenis dan status rinci tidak bisa diubah');
      if (!dto.isPostable && (await tx.account.count({ where: { parentId: id } })) === 0 && cur.isPostable && cur.used) throw new DomainError('ACC_ACCOUNT_IN_USE', 'Akun sudah dipakai jurnal');
      if (dto.isPostable && (await tx.account.count({ where: { parentId: id } })) > 0) throw new DomainError('ACC_ACCOUNT_PARENT_INVALID', 'Akun yang punya sub-akun tidak bisa menjadi akun rinci');
      await this.checkParent(tx, actor, dto.parentId, dto.reportGroup, id);
      if (!dto.isActive && (await tx.accountMapping.count({ where: { accountId: id } }))) throw new DomainError('ACC_ACCOUNT_IN_USE', 'Akun dipakai pemetaan jurnal otomatis; ganti pemetaannya dulu');
      await tx.account.update({ where: { id }, data: { name: dto.name, type, reportGroup: dto.reportGroup, parentId: dto.parentId, isPostable: dto.isPostable, isActive: dto.isActive } });
      await this.audit.record(tx, actor, { action: 'UPDATE', entity: 'accounting.account', entityId: id, before: { name: cur.name, reportGroup: cur.reportGroup, isActive: cur.isActive }, after: { name: dto.name, reportGroup: dto.reportGroup, isActive: dto.isActive } });
      return (await this.list(actor, tx)).find((a) => a.id === id)!;
    });
  }

  async mappings(actor: Actor, db: Db = this.prisma): Promise<MappingDto[]> {
    const rows = await db.accountMapping.findMany({ where: { companyId: actor.companyId } });
    const accs = await db.account.findMany({ where: { id: { in: rows.map((r) => r.accountId) } } });
    return (Object.keys(MAPPING_KEYS) as MappingKey[]).map((key) => {
      const m = rows.find((r) => r.key === key);
      return { key, label: MAPPING_KEYS[key], account: m ? refOf(accs.find((a) => a.id === m.accountId), m.accountId) : null };
    });
  }

  setMappings(actor: Actor, list: { key: MappingKey; accountId: string }[]): Promise<MappingDto[]> {
    return this.prisma.tx(async (tx) => {
      const accs = await tx.account.findMany({ where: { companyId: actor.companyId, id: { in: list.map((m) => m.accountId) } } });
      for (const m of list) {
        const a = accs.find((x) => x.id === m.accountId);
        if (!a || !a.isPostable || !a.isActive) throw new DomainError('ACC_ACCOUNT_NOT_POSTABLE', `${MAPPING_KEYS[m.key]}: pilih akun rinci yang aktif`);
        await tx.accountMapping.upsert({ where: { companyId_key: { companyId: actor.companyId, key: m.key } }, create: { companyId: actor.companyId, key: m.key, accountId: m.accountId }, update: { accountId: m.accountId } });
      }
      await this.audit.record(tx, actor, { action: 'UPDATE', entity: 'accounting.mapping', after: Object.fromEntries(list.map((m) => [m.key, accs.find((a) => a.id === m.accountId)?.code ?? m.accountId])) });
      return this.mappings(actor, tx);
    });
  }
}
