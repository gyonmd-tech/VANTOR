import { Injectable, type OnModuleInit } from '@nestjs/common';
import { HR_DAY_STATUSES, LEDGER_KINDS, P, type HrDayStatus } from '@vantor/contracts';
import { z } from 'zod';
import { AssistantToolRegistry, defineTool } from '../../platform/assistant/tool-registry.js';
import { PrismaService } from '../../platform/prisma/prisma.service.js';
import { HrAttendanceService } from './attendance.service.js';
import { HrLeaveService } from './leave.service.js';
import { HrScheduleService, addDays, day, ymd } from './schedule.service.js';
import { selfEmployee } from './self.js';
import { todayWib } from './org.service.js';

const PROBLEM: HrDayStatus[] = ['TERLAMBAT', 'BELUM_ABSEN', 'ALPA', 'LUPA_PULANG', 'PULANG_CEPAT'];
const at = () => new Date().toISOString();

/**
 * Asisten AI tools of HRD & Absensi (ADR-035 §3, spec H11). AI-R03: employee data never goes to the
 * provider — `data` holds counts, dates and the asker's own figures only; names appear solely in
 * the `table`, which is built here and shown under the answer without passing through the model.
 */
@Injectable()
export class HrAssistantTools implements OnModuleInit {
  constructor(
    private readonly registry: AssistantToolRegistry,
    private readonly prisma: PrismaService,
    private readonly attendance: HrAttendanceService,
    private readonly leave: HrLeaveService,
    private readonly schedule: HrScheduleService,
  ) {}

  onModuleInit(): void {
    this.registry.register(
      defineTool({
        name: 'kehadiran_hari_ini',
        description: 'Ringkasan kehadiran karyawan pada satu tanggal (bawaan hari ini): jumlah hadir, terlambat, belum absen, alpa, cuti, libur — total dan per cabang. Nama yang bermasalah tampil di tabel untuk pengguna, tidak dikirim ke model.',
        permission: P.hr.attendance,
        input: z.object({ tanggal: z.iso.date().optional().describe('YYYY-MM-DD; kosong = hari ini'), cabang: z.string().max(16).optional().describe('Kode cabang, mis. TK-BKS; kosong = semua') }),
        step: 'Membaca kehadiran…',
        run: async (a, i) => {
          const date = i.tanggal ?? todayWib();
          const [days, emps, branches] = await Promise.all([
            this.attendance.days(a.companyId, date),
            this.prisma.hrEmployee.findMany({ where: { companyId: a.companyId, active: true }, select: { id: true, name: true, branchId: true } }),
            this.prisma.branch.findMany({ where: { companyId: a.companyId }, select: { id: true, code: true } }),
          ]);
          const code = (id: string) => branches.find((b) => b.id === id)?.code ?? '—';
          const emp = new Map(emps.map((e) => [e.id, e]));
          const rows = days.filter((d) => !i.cabang || code(emp.get(d.employeeId)?.branchId ?? '') === i.cabang.toUpperCase());
          const count = (list: typeof rows) => Object.fromEntries(Object.keys(HR_DAY_STATUSES).map((k) => [k.toLowerCase(), list.filter((d) => d.status === k).length]).filter(([, n]) => n));
          const perBranch = [...new Set(rows.map((d) => code(emp.get(d.employeeId)?.branchId ?? '')))].sort().map((c) => ({ cabang: c, ...count(rows.filter((d) => code(emp.get(d.employeeId)?.branchId ?? '') === c)) }));
          const problems = rows.filter((d) => PROBLEM.includes(d.status));
          return {
            data: { tanggal: date, cabang: i.cabang ?? 'semua', jumlah_karyawan: rows.length, per_status: count(rows), per_cabang: perBranch, perlu_perhatian: problems.length },
            table: {
              title: `Perlu perhatian ${date} (${problems.length})`,
              columns: ['Karyawan', 'Cabang', 'Status', 'Masuk', 'Telat'],
              rows: problems.slice(0, 40).map((d) => [emp.get(d.employeeId)?.name ?? '—', code(emp.get(d.employeeId)?.branchId ?? ''), HR_DAY_STATUSES[d.status], d.inAt ? d.inAt.slice(11, 16) : '—', d.lateMinutes ? `${d.lateMinutes} mnt` : '—']),
            },
            source: { label: 'HRD › Kehadiran', path: '/hrd/kehadiran', dataAt: at() },
          };
        },
      }),
      defineTool({
        name: 'cuti_tim',
        description: 'Cuti tim yang saya pimpin (atasan) dalam rentang tanggal (bawaan hari ini sampai 14 hari ke depan): berapa orang cuti, yang disetujui dan yang menunggu, per tanggal. Nama ada di tabel untuk pengguna saja.',
        permission: P.attendance.team,
        input: z.object({ dari: z.iso.date().optional(), sampai: z.iso.date().optional() }),
        step: 'Membaca cuti tim…',
        run: async (a, i) => {
          const me = await selfEmployee(this.prisma, a);
          const from = i.dari ?? todayWib();
          const to = i.sampai && i.sampai >= from ? i.sampai : addDays(from, 14);
          const team = await this.prisma.hrEmployee.findMany({ where: { companyId: a.companyId, supervisorId: me.id, active: true }, select: { id: true, name: true } });
          const [reqs, types] = await Promise.all([
            this.prisma.hrRequest.findMany({ where: { companyId: a.companyId, kind: 'CUTI', status: { in: ['MENUNGGU', 'DISETUJUI'] }, employeeId: { in: team.map((t) => t.id) }, dateFrom: { lte: day(to) }, dateTo: { gte: day(from) } }, orderBy: { dateFrom: 'asc' } }),
            this.leave.types(a.companyId),
          ]);
          const leaveOf = (r: (typeof reqs)[number]) => (r.payload as { leave: { leaveTypeId: string; days: number } }).leave;
          const perDay: { tanggal: string; orang: number }[] = [];
          for (let d = from; d <= to; d = addDays(d, 1)) {
            const n = reqs.filter((r) => r.status === 'DISETUJUI' && ymd(r.dateFrom!) <= d && ymd(r.dateTo!) >= d).length;
            if (n) perDay.push({ tanggal: d, orang: n });
          }
          return {
            data: { dari: from, sampai: to, anggota_tim: team.length, disetujui: reqs.filter((r) => r.status === 'DISETUJUI').length, menunggu_persetujuan: reqs.filter((r) => r.status === 'MENUNGGU').length, orang_cuti_per_tanggal: perDay },
            table: {
              title: `Cuti tim ${from} – ${to} (${reqs.length})`,
              columns: ['Karyawan', 'Jenis', 'Tanggal', 'Hari', 'Status'],
              rows: reqs.map((r) => [team.find((t) => t.id === r.employeeId)?.name ?? '—', types.find((t) => t.id === leaveOf(r).leaveTypeId)?.name ?? 'Cuti', `${ymd(r.dateFrom!)} – ${ymd(r.dateTo!)}`, String(leaveOf(r).days), r.status === 'DISETUJUI' ? 'Disetujui' : 'Menunggu']),
            },
            source: { label: 'Absensi › Tim saya', path: '/absensi/tim', dataAt: at() },
          };
        },
      }),
      defineTool({
        name: 'saldo_cuti_saya',
        description: 'Sisa cuti tahunan saya dari buku saldo: saldo sekarang, yang sedang menunggu persetujuan, dan sisanya setelah itu.',
        permission: P.attendance.self,
        input: z.object({}),
        step: 'Membaca saldo cuti…',
        run: async (a) => {
          const me = await selfEmployee(this.prisma, a);
          const b = await this.leave.balance(a.companyId, me.id);
          return {
            data: { jenis: 'Cuti tahunan', saldo_hari: b.balance, menunggu_hari: -b.pending, sisa_setelah_menunggu: b.afterPending },
            table: { title: `Buku saldo cuti (${b.entries.length} baris)`, columns: ['Tanggal', 'Jenis', 'Hari', 'Keterangan'], rows: b.entries.slice(-12).map((e) => [e.date, LEDGER_KINDS[e.kind], String(e.amount), e.note]) },
            source: { label: 'Absensi › Data saya', path: '/absensi/saya', dataAt: at() },
          };
        },
      }),
      defineTool({
        name: 'jadwal_saya',
        description: 'Jadwal shift saya yang sudah terbit untuk beberapa hari ke depan (bawaan 7 hari): tanggal, shift, jam kerja, atau libur.',
        permission: P.attendance.self,
        input: z.object({ hari: z.number().int().min(1).max(14).optional().describe('Berapa hari ke depan (1–14)') }),
        step: 'Membaca jadwal…',
        run: async (a, i) => {
          const me = await selfEmployee(this.prisma, a);
          const from = todayWib();
          const to = addDays(from, (i.hari ?? 7) - 1);
          const [rows, shifts, holidays] = await Promise.all([this.schedule.published(a.companyId, [me.id], from, to), this.schedule.shifts(a.companyId), this.schedule.holidays(a.companyId, from, to)]);
          const list: { tanggal: string; shift: string; jam: string | null; libur: string | null }[] = [];
          for (let d = from; d <= to; d = addDays(d, 1)) {
            const s = shifts.find((x) => x.id === rows.find((r) => r.date === d)?.shiftId);
            const h = holidays.find((x) => x.date === d);
            list.push({ tanggal: d, shift: s ? s.name : 'Libur', jam: s ? `${s.start}–${s.end}` : null, libur: h?.name ?? null });
          }
          return {
            data: { dari: from, sampai: to, jadwal: list },
            table: { title: `Jadwal ${from} – ${to}`, columns: ['Tanggal', 'Shift', 'Jam', 'Catatan'], rows: list.map((x) => [x.tanggal, x.shift, x.jam ?? '—', x.libur ?? '']) },
            source: { label: 'Absensi › Jadwal', path: '/absensi/jadwal', dataAt: at() },
          };
        },
      }),
      defineTool({
        name: 'karyawan_kontrak_habis',
        description: 'Karyawan kontrak (PKWT) yang kontraknya habis dalam beberapa hari ke depan (bawaan 30): jumlah total, per cabang, dan per bulan. Nama ada di tabel untuk pengguna saja.',
        permission: P.hr.view,
        input: z.object({ hari: z.number().int().min(1).max(180).optional().describe('Rentang hari ke depan (1–180)') }),
        step: 'Membaca kontrak karyawan…',
        run: async (a, i) => {
          const from = todayWib();
          const to = addDays(from, i.hari ?? 30);
          const [rows, branches, positions] = await Promise.all([
            this.prisma.hrEmployee.findMany({ where: { companyId: a.companyId, active: true, contractEnd: { gte: day(from), lte: day(to) } }, orderBy: { contractEnd: 'asc' }, select: { name: true, branchId: true, positionId: true, contractEnd: true, contractNo: true } }),
            this.prisma.branch.findMany({ where: { companyId: a.companyId }, select: { id: true, code: true } }),
            this.prisma.hrPosition.findMany({ where: { companyId: a.companyId }, select: { id: true, name: true } }),
          ]);
          const code = (id: string) => branches.find((b) => b.id === id)?.code ?? '—';
          const tally = (label: 'cabang' | 'bulan', key: (r: (typeof rows)[number]) => string) =>
            Object.entries(rows.reduce<Record<string, number>>((m, r) => ((m[key(r)] = (m[key(r)] ?? 0) + 1), m), {})).map(([k, n]) => ({ [label]: k, jumlah: n }));
          const daysLeft = (d: Date) => Math.round((d.getTime() - Date.parse(`${from}T00:00:00Z`)) / 86_400_000);
          return {
            data: { dari: from, sampai: to, jumlah: rows.length, per_cabang: tally('cabang', (r) => code(r.branchId)), per_bulan: tally('bulan', (r) => ymd(r.contractEnd!).slice(0, 7)) },
            table: {
              title: `Kontrak habis s.d. ${to} (${rows.length})`,
              columns: ['Karyawan', 'Jabatan', 'Cabang', 'Habis', 'Sisa'],
              rows: rows.map((r) => [r.name, positions.find((p) => p.id === r.positionId)?.name ?? '—', code(r.branchId), ymd(r.contractEnd!), `${daysLeft(r.contractEnd!)} hari`]),
            },
            source: { label: 'HRD › Karyawan', path: '/hrd/karyawan', dataAt: at() },
          };
        },
      }),
    );
  }
}
