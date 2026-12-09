import { Injectable, type OnModuleInit } from '@nestjs/common';
import { P, RUN_STATUS_LABEL, type PayRunStatus, type RunTotalsDto } from '@vantor/contracts';
import { z } from 'zod';
import { AssistantToolRegistry, defineTool } from '../../platform/assistant/tool-registry.js';
import { PrismaService } from '../../platform/prisma/prisma.service.js';
import { runLabel } from './runs.service.js';
import { PayrollSlipsService } from './slips.service.js';
import { PayrollLoansService } from './loans.service.js';
import { PayrollIrregularService } from './irregular.service.js';

const ymd = (d: Date) => d.toISOString().slice(0, 10);
const at = () => new Date().toISOString();

/**
 * Asisten AI tools of Penggajian (spec P12, AI-R03): only aggregates go to the model — totals per
 * cycle and per branch, never a name or one person's pay. `slip_saya` tells the asker about their own
 * slips without amounts: those stay behind the slip PIN in Absensi.
 */
@Injectable()
export class PayrollAssistantTools implements OnModuleInit {
  constructor(
    private readonly registry: AssistantToolRegistry,
    private readonly prisma: PrismaService,
    private readonly slips: PayrollSlipsService,
    private readonly loans: PayrollLoansService,
    private readonly irregular: PayrollIrregularService,
  ) {}

  onModuleInit(): void {
    this.registry.register(
      defineTool({
        name: 'biaya_gaji_periode',
        description: 'Total biaya gaji satu siklus bulanan (bawaan: siklus terbaru): jumlah karyawan, bruto, gaji bersih, PPh 21, BPJS karyawan & perusahaan, lembur, total biaya perusahaan, per cabang, dibanding siklus sebelumnya. Hanya agregat, tanpa nama atau gaji per orang.',
        permission: P.payroll.view,
        input: z.object({ bulan: z.string().regex(/^\d{4}-\d{2}$/).optional().describe('YYYY-MM; kosong = siklus bulanan terbaru') }),
        step: 'Menghitung biaya gaji…',
        run: async (a, i) => {
          const runs = await this.prisma.payRun.findMany({ where: { companyId: a.companyId, kind: 'BULANAN', ...(i.bulan ? { periodFrom: { lte: new Date(`${i.bulan}-01T00:00:00Z`) } } : {}) }, orderBy: { periodFrom: 'desc' }, take: 2 });
          const cur = runs[0];
          if (!cur || (i.bulan && ymd(cur.periodFrom).slice(0, 7) !== i.bulan)) return { data: { ditemukan: false, bulan: i.bulan ?? null, catatan: 'Belum ada siklus bulanan untuk periode ini.' }, source: { label: 'HRD › Penggajian', path: '/hrd/penggajian', dataAt: at() } };
          const t = cur.totals as RunTotalsDto;
          const prev = runs[1] ? (runs[1].totals as RunTotalsDto) : null;
          const n = (v: string | undefined) => Math.round(Number(v ?? 0));
          return {
            data: {
              siklus: runLabel(cur.kind, ymd(cur.periodFrom), ymd(cur.periodTo)),
              status: RUN_STATUS_LABEL[cur.status as PayRunStatus],
              jumlah_karyawan: t.people,
              bruto: n(t.gross),
              gaji_bersih: n(t.net),
              pph21: n(t.pph21),
              bpjs_karyawan: n(t.bpjsEmployee),
              bpjs_perusahaan: n(t.bpjsEmployer),
              lembur: n(t.overtime),
              biaya_perusahaan: n(t.employerCost),
              per_cabang: t.byBranch.map((b) => ({ cabang: b.branchCode, karyawan: b.people, bruto: n(b.gross), biaya_perusahaan: n(b.employerCost) })),
              siklus_sebelumnya: prev && runs[1] ? { siklus: runLabel(runs[1].kind, ymd(runs[1].periodFrom), ymd(runs[1].periodTo)), gaji_bersih: n(prev.net), biaya_perusahaan: n(prev.employerCost) } : null,
              mata_uang: 'IDR',
            },
            table: { title: `Biaya gaji per cabang · ${cur.no}`, columns: ['Cabang', 'Karyawan', 'Bruto', 'Biaya perusahaan'], rows: t.byBranch.map((b) => [b.branchCode, String(b.people), `Rp ${n(b.gross).toLocaleString('id-ID')}`, `Rp ${n(b.employerCost).toLocaleString('id-ID')}`]) },
            source: { label: `HRD › Penggajian › ${cur.no}`, path: `/hrd/penggajian/${cur.id}`, dataAt: at() },
          };
        },
      }),
      defineTool({
        name: 'slip_saya',
        description: 'Slip gaji milik penanya: periode terbaru yang sudah dibayar, tanggal dibayar, jumlah slip, dan apakah ada slip baru yang belum dibuka. Tidak memuat nominal — nominal hanya bisa dibuka di Absensi › Slip gaji dengan PIN.',
        permission: P.attendance.self,
        input: z.object({}),
        step: 'Mencari slip gajimu…',
        run: async (a) => {
          const s = await this.slips.list(a);
          const last = s.slips[0];
          return {
            data: { jumlah_slip: s.slips.length, slip_terbaru: last ? { periode: last.label, dibayar: last.paidAt?.slice(0, 10) ?? null, belum_dibuka: last.isNew } : null, slip_baru: s.slips.filter((x) => x.isNew).length, pin_sudah_dibuat: s.hasPin, catatan: 'Nominal gaji dibuka sendiri di Absensi › Slip gaji dengan PIN.' },
            source: { label: 'Absensi › Slip gaji', path: '/absensi/slip', dataAt: at() },
          };
        },
      }),
      defineTool({
        name: 'thr_bonus_ringkas',
        description: 'Ringkasan siklus THR & bonus (terbaru dulu): judul, status, jumlah karyawan, total bruto, PPh 21, dan biaya perusahaan; plus hari raya mendatang yang belum punya siklus THR. Hanya agregat, tanpa nama.',
        permission: P.payroll.view,
        input: z.object({}),
        step: 'Merangkum THR & bonus…',
        run: async (a) => {
          const runs = await this.prisma.payRun.findMany({ where: { companyId: a.companyId, kind: { in: ['THR', 'BONUS'] } }, orderBy: { periodTo: 'desc' }, take: 8 });
          const proposals = await this.irregular.thrProposals(a);
          const n = (v: string | undefined) => Math.round(Number(v ?? 0));
          return {
            data: {
              siklus: runs.map((r) => {
                const t = r.totals as RunTotalsDto;
                return { jenis: r.kind, judul: runLabel(r.kind, ymd(r.periodFrom), ymd(r.periodTo), r.meta), status: RUN_STATUS_LABEL[r.status as PayRunStatus], tanggal_bayar: ymd(r.periodTo), karyawan: t.people ?? 0, bruto: n(t.gross), pph21: n(t.pph21), biaya_perusahaan: n(t.employerCost) };
              }),
              thr_mendatang: proposals.filter((p) => !p.runId).map((p) => ({ hari_raya: p.holidayName, tanggal: p.holidayDate, bayar_paling_lambat: p.payDate, karyawan_berhak: p.people, agama_belum_diisi: p.missingReligion })),
              mata_uang: 'IDR',
            },
            source: { label: 'HRD › Penggajian', path: '/hrd/penggajian', dataAt: at() },
          };
        },
      }),
      defineTool({
        name: 'sisa_pinjaman_saya',
        description: 'Kasbon/pinjaman milik penanya: status, sisa, cicilan berikutnya dan bulannya, berapa cicilan lagi, serta batas pengajuan baru. Hanya data penanya sendiri.',
        permission: P.attendance.self,
        input: z.object({}),
        step: 'Mengecek pinjamanmu…',
        run: async (a) => {
          const m = await this.loans.mine(a);
          const open = m.loans.filter((l) => !['LUNAS', 'DITOLAK', 'DIBATALKAN'].includes(l.status));
          return {
            data: {
              pinjaman_aktif: open.map((l) => {
                const next = l.installments.find((i) => i.status === 'JADWAL');
                return { jenis: l.kind === 'KASBON' ? 'kasbon' : 'pinjaman', status: l.status, jumlah: Math.round(Number(l.amount ?? 0)), sisa: Math.round(Number(l.outstanding ?? 0)), cicilan_berikutnya: next ? { bulan: next.dueMonth, jumlah: Math.round(Number(next.amount ?? 0)) } : null, cicilan_tersisa: l.installments.filter((i) => i.status === 'JADWAL').length };
              }),
              batas_baru: m.limits ? { kasbon_maks: Math.round(Number(m.limits.kasbonMax)), pinjaman_maks: Math.round(Number(m.limits.loanMax)), tenor_maks_bulan: m.limits.maxTenor, sisa_jatah_kasbon_tahun_ini: m.limits.kasbonLeft } : null,
              mata_uang: 'IDR',
            },
            source: { label: 'Absensi › Gaji', path: '/absensi/slip', dataAt: at() },
          };
        },
      }),
      defineTool({
        name: 'pinjaman_karyawan',
        description: 'Ringkasan kasbon & pinjaman karyawan untuk HR/Keuangan: jumlah per status, total sisa piutang karyawan, yang siap dicairkan, dan yang milik karyawan keluar. Hanya agregat, tanpa nama.',
        permission: P.payroll.view,
        input: z.object({}),
        step: 'Merangkum pinjaman karyawan…',
        run: async (a) => {
          const all = await this.loans.list(a);
          const leavers = await this.loans.leaversOpen(a);
          const count = (s: string) => all.filter((l) => l.status === s).length;
          const masked = all.some((l) => l.amount === null);
          return {
            data: {
              per_status: { diajukan: count('DIAJUKAN'), menunggu_keuangan: count('MENUNGGU_KEUANGAN'), siap_cair: count('DISETUJUI'), proses_cair: count('CAIR_PROSES'), berjalan: count('BERJALAN'), lunas: count('LUNAS') },
              total_sisa_piutang: masked ? null : Math.round(all.filter((l) => l.status === 'BERJALAN').reduce((x, l) => x + Number(l.outstanding ?? 0), 0)),
              pinjaman_karyawan_keluar: leavers.length,
              mata_uang: 'IDR',
            },
            source: { label: 'HRD › Penggajian › Kasbon & pinjaman', path: '/hrd/penggajian/pinjaman', dataAt: at() },
          };
        },
      }),
    );
  }
}
