import { createHash, randomBytes } from 'node:crypto';
import { Injectable } from '@nestjs/common';
import { DomainError, uuidv7 } from '@vantor/domain-kit';
import type { DeviceDto, DeviceInput, DeviceTokenDto, MachineImportInput, MachineIngestDto, MachinePinDto, MachinePushInput, MapPinInput } from '@vantor/contracts';
import { PrismaService, type Tx } from '../../platform/prisma/prisma.service.js';
import { AuditService } from '../../platform/audit/audit.service.js';
import type { Actor } from '../../platform/auth/actor.js';
import { wib } from './attendance.service.js';
import { OutboxService } from '../../platform/outbox/outbox.service.js';
import { HrEvents, systemEvent } from './public/office.facade.js';

const sha256 = (v: string) => createHash('sha256').update(v).digest('hex');
type Punch = { pin: string; at: Date; kind: 'IN' | 'OUT' | null; name?: string };
type DeviceRow = { id: string; companyId: string; code: string; model: string; branchId: string; method: string; tokenHint: string | null; lastSeenAt: Date | null };
const ONLINE_MS = 15 * 60_000;

const toDevice = (d: DeviceRow): DeviceDto => ({
  id: d.id,
  code: d.code,
  model: d.model,
  branchId: d.branchId,
  method: d.method as DeviceDto['method'],
  status: d.method === 'FILE' ? 'FILE' : d.lastSeenAt && Date.now() - d.lastSeenAt.getTime() < ONLINE_MS ? 'ONLINE' : 'OFFLINE',
  lastSeenAt: d.lastSeenAt?.toISOString() ?? null,
  tokenHint: d.tokenHint,
});

/** Machine time: ISO with offset, or `YYYY-MM-DD HH:MM[:SS]` meaning WIB. */
export function parseMachineTime(s: string): Date | null {
  const t = s.trim().replace(' ', 'T');
  const hasZone = /(Z|[+-]\d{2}:?\d{2})$/.test(t);
  const d = new Date(hasZone ? t : `${t.length === 16 ? `${t}:00` : t}+07:00`);
  return Number.isNaN(d.getTime()) ? null : d;
}

/**
 * Parses an export file. CSV: `pin,waktu[,status][,nama]` (header optional; status 0/IN = masuk,
 * 1/OUT = pulang). ZKTeco attlog: `PIN<TAB>YYYY-MM-DD HH:MM:SS<TAB>verify<TAB>status...`.
 */
export function parseMachineFile(format: MachineImportInput['format'], content: string): { punches: Punch[]; rejected: { line: number; reason: string }[] } {
  const punches: Punch[] = [];
  const rejected: { line: number; reason: string }[] = [];
  const kindOf = (v: string | undefined): 'IN' | 'OUT' | null => {
    const x = (v ?? '').trim().toUpperCase();
    if (x === '0' || x === 'IN' || x === 'MASUK' || x === 'C/IN') return 'IN';
    if (x === '1' || x === 'OUT' || x === 'PULANG' || x === 'C/OUT') return 'OUT';
    return null;
  };
  content.split(/\r?\n/).forEach((raw, i) => {
    const line = raw.trim();
    if (!line) return;
    const cols = format === 'ZK_ATTLOG' ? line.split('\t').map((c) => c.trim()) : line.split(/[,;]/).map((c) => c.trim().replace(/^"|"$/g, ''));
    if (i === 0 && format === 'CSV' && !/\d/.test(cols[1] ?? '')) return; // header
    const pin = cols[0] ?? '';
    const at = parseMachineTime(cols[1] ?? '');
    if (!/^[A-Za-z0-9]{1,16}$/.test(pin)) return void rejected.push({ line: i + 1, reason: 'ID mesin kosong atau tidak valid' });
    if (!at) return void rejected.push({ line: i + 1, reason: 'Waktu tidak terbaca' });
    punches.push({ pin, at, kind: kindOf(format === 'ZK_ATTLOG' ? cols[3] : cols[2]), name: format === 'CSV' ? cols[3] : undefined });
  });
  return { punches, rejected };
}

/** Mesin absensi (H5): devices with a token, PIN ↔ employee mapping, receiving API & file import. */
@Injectable()
export class HrMachinesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly outbox: OutboxService,
  ) {}

  async devices(companyId: string): Promise<DeviceDto[]> {
    return (await this.prisma.hrDevice.findMany({ where: { companyId }, orderBy: { code: 'asc' } })).map(toDevice);
  }

  async createDevice(actor: Actor, b: DeviceInput): Promise<DeviceDto & { token: string | null }> {
    const branch = await this.prisma.branch.findFirst({ where: { id: b.branchId, companyId: actor.companyId } });
    if (!branch) throw new DomainError('HR_BRANCH_NOT_FOUND', 'Cabang tidak ditemukan.');
    const token = b.method === 'API' ? randomBytes(24).toString('base64url') : null;
    return this.prisma.tx(async (tx) => {
      if (await tx.hrDevice.findUnique({ where: { companyId_code: { companyId: actor.companyId, code: b.code } } })) throw new DomainError('HR_DEVICE_CODE_CONFLICT', `Kode mesin ${b.code} sudah dipakai.`);
      const row = await tx.hrDevice.create({ data: { id: uuidv7(), companyId: actor.companyId, code: b.code, model: b.model, branchId: b.branchId, method: b.method, tokenHash: token ? sha256(token) : null, tokenHint: token ? token.slice(-4) : null } });
      await this.audit.record(tx, actor, { action: 'CREATE', entity: 'hr.device', entityId: row.id, after: { code: b.code, model: b.model, branchId: b.branchId, method: b.method } });
      return { ...toDevice(row), token };
    });
  }

  /** New token for an API machine; the old one stops working at once. */
  async rotateToken(actor: Actor, id: string): Promise<DeviceTokenDto> {
    const token = randomBytes(24).toString('base64url');
    await this.prisma.tx(async (tx) => {
      const d = await tx.hrDevice.findFirst({ where: { id, companyId: actor.companyId } });
      if (!d) throw new DomainError('HR_DEVICE_NOT_FOUND', 'Mesin tidak ditemukan.');
      if (d.method !== 'API') throw new DomainError('HR_DEVICE_INVALID', 'Mesin ini memakai impor file, tidak butuh token.');
      await tx.hrDevice.update({ where: { id }, data: { tokenHash: sha256(token), tokenHint: token.slice(-4) } });
      await this.audit.record(tx, actor, { action: 'UPDATE', entity: 'hr.device', entityId: id, after: { token: 'ROTATED' } });
    });
    return { deviceId: id, token };
  }

  async pins(companyId: string): Promise<MachinePinDto[]> {
    const [pins, counts, employees] = await Promise.all([
      this.prisma.hrMachinePin.findMany({ where: { companyId }, orderBy: [{ deviceId: 'asc' }, { pin: 'asc' }] }),
      this.prisma.hrMachinePunch.groupBy({ by: ['deviceId', 'pin'], where: { companyId }, _count: { _all: true } }),
      this.prisma.hrEmployee.findMany({ where: { companyId, active: true }, select: { id: true, name: true, machinePin: true } }),
    ]);
    return pins.map((p) => {
      // Suggest the employee whose stored machine PIN or name matches.
      const sug = p.employeeId ? null : (employees.find((e) => e.machinePin === p.pin) ?? (p.nameOnDevice ? employees.find((e) => e.name.toLowerCase().startsWith(p.nameOnDevice.toLowerCase())) : undefined));
      return {
        pin: p.pin,
        deviceId: p.deviceId,
        employeeId: p.employeeId,
        nameOnDevice: p.nameOnDevice,
        records: counts.find((c) => c.deviceId === p.deviceId && c.pin === p.pin)?._count._all ?? 0,
        suggestionId: sug?.id ?? null,
        suggestionWhy: sug ? (sug.machinePin === p.pin ? 'ID mesin sama dengan data karyawan' : 'Nama di mesin mirip') : null,
      };
    });
  }

  /** Maps (or unmaps) a PIN; waiting punches for it become attendance events. */
  async mapPin(actor: Actor, b: MapPinInput): Promise<MachinePinDto> {
    await this.prisma.tx(
      async (tx) => {
        const d = await tx.hrDevice.findFirst({ where: { id: b.deviceId, companyId: actor.companyId } });
        if (!d) throw new DomainError('HR_DEVICE_NOT_FOUND', 'Mesin tidak ditemukan.');
        if (b.employeeId && !(await tx.hrEmployee.findFirst({ where: { id: b.employeeId, companyId: actor.companyId } }))) throw new DomainError('HR_EMPLOYEE_NOT_FOUND', 'Karyawan tidak ditemukan.');
        await tx.hrMachinePin.upsert({ where: { deviceId_pin: { deviceId: b.deviceId, pin: b.pin } }, create: { deviceId: b.deviceId, pin: b.pin, companyId: actor.companyId, employeeId: b.employeeId }, update: { employeeId: b.employeeId } });
        if (b.employeeId) await this.resolve(tx, actor.companyId, b.deviceId, b.pin, b.employeeId);
        await this.audit.record(tx, actor, { action: 'UPDATE', entity: 'hr.machine_pin', entityId: `${d.code}:${b.pin}`, after: { employeeId: b.employeeId } });
      },
      { timeoutMs: 30_000 },
    );
    return (await this.pins(actor.companyId)).find((p) => p.deviceId === b.deviceId && p.pin === b.pin)!;
  }

  /** Turns a mapped PIN's waiting punches into events (closed periods are skipped). */
  private async resolve(tx: Tx, companyId: string, deviceId: string, pin: string, employeeId: string): Promise<number> {
    const waiting = await tx.hrMachinePunch.findMany({ where: { deviceId, pin, eventId: null }, orderBy: { at: 'asc' } });
    let n = 0;
    for (const p of waiting) {
      const date = wib(p.at).date;
      const closed = await tx.hrPeriod.findUnique({ where: { companyId_month: { companyId, month: date.slice(0, 7) } } });
      if (closed?.closedAt) continue;
      // Unknown direction: the opposite of the previous tap within 16 hours (a night shift's
      // clock-out early this morning must not turn today's first tap into "pulang").
      const prev = p.kind ? null : await tx.hrAttendanceEvent.findFirst({ where: { employeeId, at: { gte: new Date(p.at.getTime() - 16 * 3_600_000), lt: p.at } }, orderBy: { at: 'desc' }, select: { kind: true } });
      const kind = (p.kind as 'IN' | 'OUT' | null) ?? (prev?.kind === 'IN' ? 'OUT' : 'IN');
      const id = uuidv7();
      await tx.hrAttendanceEvent.create({ data: { id, companyId, employeeId, at: p.at, kind, source: 'MESIN', deviceId } });
      await tx.hrMachinePunch.update({ where: { deviceId_pin_at: { deviceId, pin, at: p.at } }, data: { eventId: id } });
      n += 1;
    }
    return n;
  }

  private async ingest(companyId: string, deviceId: string, punches: Punch[], live = false): Promise<Omit<MachineIngestDto, 'rejected'>> {
    let added = 0;
    let duplicates = 0;
    const touched = new Set<string>();
    await this.prisma.tx(
      async (tx) => {
        for (const p of punches) {
          const r = await tx.hrMachinePunch.createMany({ data: [{ deviceId, pin: p.pin, at: p.at, companyId, kind: p.kind }], skipDuplicates: true });
          if (r.count) {
            added += 1;
            touched.add(p.pin);
          } else duplicates += 1;
          await tx.hrMachinePin.upsert({ where: { deviceId_pin: { deviceId, pin: p.pin } }, create: { deviceId, pin: p.pin, companyId, nameOnDevice: p.name ?? '' }, update: p.name ? { nameOnDevice: p.name } : {} });
        }
        for (const pin of touched) {
          const m = await tx.hrMachinePin.findUnique({ where: { deviceId_pin: { deviceId, pin } } });
          if (m?.employeeId) await this.resolve(tx, companyId, deviceId, pin, m.employeeId);
        }
        const dev = await tx.hrDevice.update({ where: { id: deviceId }, data: { lastSeenAt: new Date() } });
        // A machine pushing now is live activity for Kantor 3D; a file import is history.
        if (live && added) await this.outbox.add(tx, systemEvent(companyId, HrEvents.AttendanceTapped, { branchId: dev.branchId, aggregate: { type: 'HrDevice', id: deviceId }, summary: { source: 'MESIN', taps: added } }));
      },
      { timeoutMs: 120_000 },
    );
    const unmapped = await this.prisma.hrMachinePunch.count({ where: { deviceId, eventId: null } });
    return { received: punches.length, added, duplicates, unmapped };
  }

  /** Receiving API: the device token is the credential (no user session on a machine). */
  async push(token: string | undefined, b: MachinePushInput): Promise<MachineIngestDto> {
    const d = token ? await this.prisma.hrDevice.findUnique({ where: { tokenHash: sha256(token) } }) : null;
    if (!d || d.method !== 'API') throw new DomainError('HR_DEVICE_TOKEN_FORBIDDEN', 'Token mesin tidak dikenal.');
    // A public route skips the permission guard, so the module switch (ADR-037) is checked here.
    const off = await this.prisma.companyModule.findFirst({ where: { companyId: d.companyId, module: 'hrd', enabled: false } });
    if (off) throw new DomainError('HR_MODULE_OFF_FORBIDDEN', 'Modul HRD sedang dimatikan.');
    const rejected: { line: number; reason: string }[] = [];
    const punches: Punch[] = [];
    (b.records ?? []).forEach((r, i) => {
      const at = parseMachineTime(r.at);
      if (!at) rejected.push({ line: i + 1, reason: 'Waktu tidak terbaca' });
      else punches.push({ pin: r.pin, at, kind: r.kind ?? null, name: r.name });
    });
    return { ...(await this.ingest(d.companyId, d.id, punches, true)), rejected };
  }

  async importFile(actor: Actor, b: MachineImportInput): Promise<MachineIngestDto> {
    const d = await this.prisma.hrDevice.findFirst({ where: { id: b.deviceId, companyId: actor.companyId } });
    if (!d) throw new DomainError('HR_DEVICE_NOT_FOUND', 'Mesin tidak ditemukan.');
    const { punches, rejected } = parseMachineFile(b.format, b.content);
    if (!punches.length) throw new DomainError('HR_IMPORT_EMPTY', rejected.length ? `Tidak ada baris yang terbaca (${rejected.length} baris ditolak).` : 'Filenya kosong.');
    const res = await this.ingest(actor.companyId, d.id, punches);
    await this.prisma.tx((tx) => this.audit.record(tx, actor, { action: 'POST', entity: 'hr.machine_import', entityId: d.id, after: { format: b.format, ...res, rejected: rejected.length } }));
    return { ...res, rejected };
  }

}
