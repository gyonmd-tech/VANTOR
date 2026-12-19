import { Injectable, type OnModuleInit } from '@nestjs/common';
import { P, RUN_STATUS_LABEL, type PayRunStatus, type RunTotalsDto } from '@vantor/contracts';
import { clock } from '@vantor/domain-kit';
import { z } from 'zod';
import { AssistantToolRegistry, defineTool } from '../../platform/assistant/tool-registry.js';
import { PrismaService } from '../../platform/prisma/prisma.service.js';
import { runLabel } from './runs.service.js';
import { PayrollSlipsService } from './slips.service.js';
import { PayrollLoansService } from './loans.service.js';
import { PayrollIrregularService } from './irregular.service.js';
import { PayrollReportsService, addMonths } from './reports.service.js';
import { PayrollTaxService } from './tax.service.js';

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
    private readonly reports: PayrollReportsService,
    private readonly tax: PayrollTaxService,
  ) {}

  onModuleInit(): void {
    const n = (v: string | null | undefined) => Math.round(Number(v ?? 0));
    const rp = (v: string | null | undefined) => `Rp ${n(v).toLocaleString('id-ID')}`;
    const thisMonth = () => new Date(clock.now().getTime() + 7 * 3_600_000).toISOString().slice(0, 7);
    this.registry.register(
      defineTool({
        name: 'biaya_gaji',
        description:
          'Biaya tenaga kerja (v0.12.4) untuk rentang bulan, per cabang/departemen/golongan: gaji pokok, tunjangan, lembur, THR & bonus, BPJS perusahaan, tunjangan PPh, total, jumlah orang. Kelompok kurang dari 3 orang disamarkan (TX-R06). Hanya agregat.',
        permission: P.payroll.amounts,
        input: z.object({
          dari: z
            .string()
            .regex(/^\d{4}-\d{2}$/)
            .optional()
            .describe('YYYY-MM; kosong = bulan lalu'),
          sampai: z
            .string()
            .regex(/^\d{4}-\d{2}$/)
            .optional(),
          per: z
            .enum(['branch', 'department', 'grade'])
            .default('branch')
            .describe('branch=cabang, department=departemen, grade=golongan'),
        }),
        step: 'Menghitung biaya tenaga kerja…',
        run: async (a, i) => {
          const to = i.sampai ?? i.dari ?? addMonths(thisMonth(), -1);
          const from = i.dari ?? to;
          const r = await this.reports.cost(a, from, to, i.per);
          const rows = r.rows.map((x) => ({
            kelompok: x.label,
            orang: x.people,
            total: x.people < 3 ? null : n(x.amounts?.total),
            lembur: x.people < 3 ? null : n(x.amounts?.overtime),
            thr_bonus: x.people < 3 ? null : n(x.amounts?.bonusThr),
          }));
          return {
            data: {
              dari: from,
              sampai: to,
              per: i.per,
              total: n(r.total.amounts?.total),
              orang: r.total.people,
              kelompok: rows,
              catatan: rows.some((x) => x.total === null) ? 'Kelompok < 3 orang disamarkan.' : null,
              mata_uang: 'IDR',
            },
            table: {
              title: `Biaya tenaga kerja ${from}${from !== to ? ` s.d. ${to}` : ''}`,
              columns: ['Kelompok', 'Orang', 'Total'],
              rows: rows.map((x) => [
                x.kelompok,
                String(x.orang),
                x.total === null ? '—' : rp(String(x.total)),
              ]),
            },
            source: {
              label: 'HRD › Penggajian › Laporan',
              path: '/hrd/penggajian/laporan',
              dataAt: at(),
            },
          };
        },
      }),
      defineTool({
        name: 'pph21_masa',
        description:
          'Total PPh 21 karyawan tetap untuk satu bulan pembayaran (v0.12.4): jumlah karyawan, total penghasilan bruto, total PPh 21, per cabang/NITKU, dan apakah data pajak sudah lengkap untuk diunggah ke Coretax. Tanpa nama.',
        permission: P.payroll.amounts,
        input: z.object({
          bulan: z
            .string()
            .regex(/^\d{4}-\d{2}$/)
            .optional()
            .describe('YYYY-MM; kosong = bulan lalu'),
        }),
        step: 'Menjumlahkan PPh 21…',
        run: async (a, i) => {
          const month = i.bulan ?? addMonths(thisMonth(), -1);
          const [m, iss] = await Promise.all([
            this.tax.pph21Month(a, month),
            this.tax.issues(a, Number(month.slice(0, 4)), month),
          ]);
          return {
            data: {
              bulan: month,
              karyawan: m.totals.people,
              bruto: n(m.totals.gross),
              pph21: n(m.totals.pph21),
              per_cabang: m.byBranch.map((b) => ({
                cabang: b.branchCode,
                nitku_terisi: !!b.nitku,
                karyawan: b.people,
                pph21: n(b.pph21),
              })),
              siap_coretax: iss.ready,
              data_kurang: iss.issues.length,
              mata_uang: 'IDR',
            },
            source: {
              label: 'HRD › Penggajian › Laporan › PPh 21 masa',
              path: '/hrd/penggajian/laporan?tab=pph21',
              dataAt: at(),
            },
          };
        },
      }),
      defineTool({
        name: 'status_1721a1',
        description:
          'Status bukti potong 1721-A1 satu tahun (v0.12.4): berapa yang sudah terbit, berapa pembetulan, berapa yang belum dan alasannya (dijumlah per alasan, tanpa nama).',
        permission: P.payroll.view,
        input: z.object({ tahun: z.number().int().min(2020).max(2100).optional() }),
        step: 'Memeriksa bukti potong 1721-A1…',
        run: async (a, i) => {
          const year = i.tahun ?? Number(thisMonth().slice(0, 4));
          const l = await this.tax.a1List(a, year);
          const reasons = new Map<string, number>();
          for (const p of l.pending)
            for (const r of p.reason.split(', ')) reasons.set(r, (reasons.get(r) ?? 0) + 1);
          return {
            data: {
              tahun: year,
              terbit: l.slips.length,
              pembetulan: l.slips.filter((s) => s.revision > 0).length,
              belum: l.pending.length,
              alasan_belum: [...reasons.entries()].map(([alasan, jumlah]) => ({ alasan, jumlah })),
            },
            source: {
              label: 'HRD › Penggajian › Laporan › 1721-A1',
              path: '/hrd/penggajian/laporan?tab=a1',
              dataAt: at(),
            },
          };
        },
      }),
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
            data: {
              bukti_potong_1721a1: s.taxSlips.map((t) => ({
                tahun: t.year,
                pembetulan: t.revision,
                belum_dibuka: t.isNew,
              })),
              jumlah_slip: s.slips.length,
              slip_terbaru: last
                ? {
                    periode: last.label,
                    dibayar: last.paidAt?.slice(0, 10) ?? null,
                    belum_dibuka: last.isNew,
                  }
                : null,
              slip_baru: s.slips.filter((x) => x.isNew).length,
              pin_sudah_dibuat: s.hasPin,
              catatan: 'Nominal gaji dibuka sendiri di Absensi › Slip gaji dengan PIN.',
            },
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
