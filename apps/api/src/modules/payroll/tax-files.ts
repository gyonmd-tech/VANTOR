import ExcelJS from 'exceljs';
import { PDFDocument, StandardFonts, rgb, type PDFFont, type PDFPage } from 'pdf-lib';
import { zipSync } from 'fflate';
import { A1_FIELDS, A1_LABEL, type A1DetailDto, type Pph21RowDto } from '@vantor/contracts';

/**
 * v0.12.4 files: Coretax import templates (BPMP monthly, BPA1 yearly) as Excel, a recap Excel, the 1721-A1
 * PDF and a ZIP of all PDFs.
 *
 * Coretax column mapping is DATA (Q9): when DJP changes its template, only these lists change. Column
 * names follow the DJP Excel templates for bulk import (converted to XML with the DJP converter).
 * VERIFY against the latest template on pajak.go.id before a release; the owner confirms with one test
 * import (spec risk).
 */
export const CORETAX_TEMPLATE_VERSION =
  'Coretax 2025 (BPMP & BPA1) — verifikasi dengan templat DJP terbaru';
const TAX_OBJECT_CODE = '21-100-01'; // PPh 21 pegawai tetap

type BpmpRow = Pph21RowDto & { nik: string; position: string; nitku: string };

export const BPMP_COLUMNS: {
  header: string;
  value: (r: BpmpRow, ctx: { month: string; date: string }) => string | number;
}[] = [
  { header: 'TaxPeriodMonth', value: (_r, c) => Number(c.month.slice(5, 7)) },
  { header: 'TaxPeriodYear', value: (_r, c) => Number(c.month.slice(0, 4)) },
  { header: 'CounterpartOpt', value: () => 'Resident' },
  { header: 'CounterpartPassport', value: () => '' },
  { header: 'CounterpartTin', value: (r) => r.nik },
  { header: 'StatusTaxExemption', value: (r) => r.ptkp },
  { header: 'Position', value: (r) => r.position },
  { header: 'TaxCertificate', value: () => 'N/A' },
  { header: 'TaxObjectCode', value: () => TAX_OBJECT_CODE },
  { header: 'Gross', value: (r) => Math.round(Number(r.gross ?? 0)) },
  {
    header: 'Rate',
    value: (r) => (r.annual ? '' : (r.rate.match(/([\d,]+)%/)?.[1]?.replace(',', '.') ?? '')),
  },
  { header: 'IDPlaceOfBusinessActivity', value: (r) => r.nitku },
  { header: 'WithholdingDate', value: (_r, c) => c.date },
];

export const BPA1_COLUMNS: { header: string; value: (d: A1DetailDto) => string | number }[] = [
  { header: 'WorkForSecondEmployer', value: (d) => (Number(d.form.f14) > 0 ? 'Yes' : 'No') },
  { header: 'TaxPeriodMonthStart', value: (d) => d.months.from },
  { header: 'TaxPeriodMonthEnd', value: (d) => d.months.to },
  { header: 'TaxPeriodYear', value: (d) => d.year },
  { header: 'CounterpartOpt', value: () => 'Resident' },
  { header: 'CounterpartPassport', value: () => '' },
  { header: 'CounterpartTin', value: (d) => d.employee.nik },
  { header: 'StatusTaxExemption', value: (d) => d.employee.ptkp },
  { header: 'Position', value: (d) => d.employee.position },
  { header: 'TaxObjectCode', value: () => TAX_OBJECT_CODE },
  { header: 'NumberOfMonths', value: (d) => d.months.to - d.months.from + 1 },
  { header: 'SalaryPensionJhtTht', value: (d) => Number(d.form.f1) },
  { header: 'GrossUpOpt', value: (d) => (Number(d.form.f2) > 0 ? 'Yes' : 'No') },
  { header: 'IncomeTaxBenefit', value: (d) => Number(d.form.f2) },
  { header: 'OtherBenefit', value: (d) => Number(d.form.f3) },
  { header: 'Honorarium', value: (d) => Number(d.form.f4) },
  { header: 'InsurancePaidByEmployer', value: (d) => Number(d.form.f5) },
  { header: 'Natura', value: (d) => Number(d.form.f6) },
  { header: 'TantiemBonusThr', value: (d) => Number(d.form.f7) },
  { header: 'PensionContributionJhtThtFee', value: (d) => Number(d.form.f10) },
  { header: 'Zakat', value: (d) => Number(d.form.f11) },
  { header: 'PrevWhTaxSlip', value: () => '' },
  { header: 'TaxCertificate', value: () => 'N/A' },
  { header: 'Article21IncomeTax', value: (d) => Number(d.form.f20) },
  { header: 'IDPlaceOfBusinessActivity', value: (d) => d.withholder.nitku },
  { header: 'WithholdingDate', value: (d) => d.issuedAt.slice(0, 10) },
];

const XLSX = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
export type DownloadFile = { filename: string; contentType: string; body: Buffer };

async function book(
  sheets: { name: string; headers: string[]; rows: (string | number | null)[][] }[],
  note: string[],
): Promise<Buffer> {
  const wb = new ExcelJS.Workbook();
  for (const s of sheets) {
    const ws = wb.addWorksheet(s.name);
    ws.addRow(s.headers).font = { bold: true };
    for (const r of s.rows) ws.addRow(r);
    ws.columns.forEach((c) => (c.width = 18));
  }
  const info = wb.addWorksheet('Catatan');
  for (const line of note) info.addRow([line]);
  info.getColumn(1).width = 110;
  return Buffer.from(await wb.xlsx.writeBuffer());
}

export async function bpmpXlsx(
  month: string,
  npwp: string,
  rows: BpmpRow[],
  date: string,
): Promise<DownloadFile> {
  const body = await book(
    [
      {
        name: 'DATA',
        headers: BPMP_COLUMNS.map((c) => c.header),
        rows: rows.map((r) => BPMP_COLUMNS.map((c) => c.value(r, { month, date }))),
      },
    ],
    [
      `Bukti potong PPh 21 bulanan (BPMP) masa ${month} — NPWP pemotong ${npwp}.`,
      `Templat: ${CORETAX_TEMPLATE_VERSION}.`,
      'Ubah ke XML dengan konverter DJP, lalu impor di Coretax › eBupot › BPMP › Impor data.',
      'Bulan Desember / bulan keluar memakai hitungan setahun: kolom Rate kosong.',
    ],
  );
  return { filename: `bpmp-${month}.xlsx`, contentType: XLSX, body };
}

export async function bpa1Xlsx(
  year: number,
  npwp: string,
  slips: A1DetailDto[],
): Promise<DownloadFile> {
  const body = await book(
    [
      {
        name: 'DATA',
        headers: BPA1_COLUMNS.map((c) => c.header),
        rows: slips.map((d) => BPA1_COLUMNS.map((c) => c.value(d))),
      },
    ],
    [
      `Bukti potong PPh 21 tahunan (1721-A1 / BPA1) tahun ${year} — NPWP pemotong ${npwp}.`,
      `Templat: ${CORETAX_TEMPLATE_VERSION}.`,
      'Ubah ke XML dengan konverter DJP, lalu impor di Coretax › eBupot › BPA1 › Impor data.',
    ],
  );
  return { filename: `bpa1-${year}.xlsx`, contentType: XLSX, body };
}

/** A plain recap sheet (reports "Unduh Excel"). */
export async function recapXlsx(
  filename: string,
  title: string,
  headers: string[],
  rows: (string | number | null)[][],
): Promise<DownloadFile> {
  const body = await book(
    [{ name: 'Rekap', headers, rows }],
    [title, 'Sumber: siklus gaji yang sudah disetujui (draf tidak ikut).'],
  );
  return { filename, contentType: XLSX, body };
}

// ─── 1721-A1 PDF ───

const rpText = (v: string) => {
  const n = Math.round(Number(v));
  const s = Math.abs(n)
    .toString()
    .replace(/\B(?=(\d{3})+(?!\d))/g, '.');
  return n < 0 ? `(${s})` : s;
};

function text(
  page: PDFPage,
  font: PDFFont,
  s: string,
  x: number,
  y: number,
  size = 9,
  right = false,
): void {
  const clean = s.replace(/[^\x20-\x7E]/g, (c) =>
    c === '−' || c === '–' ? '-' : c === '×' ? 'x' : '',
  );
  const w = right ? font.widthOfTextAtSize(clean, size) : 0;
  page.drawText(clean, { x: x - w, y, size, font, color: rgb(0.1, 0.1, 0.12) });
}

async function a1Page(doc: PDFDocument, d: A1DetailDto): Promise<void> {
  const page = doc.addPage([595, 842]);
  const font = await doc.embedFont(StandardFonts.Helvetica);
  const bold = await doc.embedFont(StandardFonts.HelveticaBold);
  let y = 800;
  text(page, bold, 'BUKTI PEMOTONGAN PAJAK PENGHASILAN PASAL 21', 40, y, 12);
  y -= 15;
  text(page, font, 'BAGI PEGAWAI TETAP ATAU PENERIMA PENSIUN BERKALA (1721-A1)', 40, y, 9);
  y -= 18;
  text(
    page,
    font,
    `Nomor: ${d.no}${d.revision ? `   (Pembetulan ke-${d.revision})` : ''}`,
    40,
    y,
    10,
  );
  text(
    page,
    font,
    `Masa perolehan: ${String(d.months.from).padStart(2, '0')}-${String(d.months.to).padStart(2, '0')} / ${d.year}`,
    555,
    y,
    10,
    true,
  );
  y -= 24;
  text(page, bold, 'Pemotong', 40, y, 10);
  y -= 13;
  for (const [k, v] of [
    ['Nama', d.withholder.name],
    ['NPWP', d.withholder.npwp],
    ['NITKU', d.withholder.nitku],
  ] as const) {
    text(page, font, `${k}`, 40, y);
    text(page, font, `: ${v}`, 130, y);
    y -= 12;
  }
  y -= 8;
  text(page, bold, 'A. Identitas penerima penghasilan', 40, y, 10);
  y -= 13;
  for (const [k, v] of [
    [
      'NIK / NPWP',
      d.employee.nik +
        (d.employee.npwp && d.employee.npwp !== d.employee.nik ? ` / ${d.employee.npwp}` : ''),
    ],
    ['Nama', d.employee.name],
    ['Alamat', d.employee.address || '-'],
    ['Jenis kelamin', d.employee.gender === 'P' ? 'Perempuan' : 'Laki-laki'],
    ['Status PTKP', d.employee.ptkp],
    ['Jabatan', d.employee.position],
  ] as const) {
    text(page, font, k, 40, y);
    text(page, font, `: ${v.slice(0, 90)}`, 130, y);
    y -= 12;
  }
  y -= 8;
  text(page, bold, 'B. Rincian penghasilan dan penghitungan PPh Pasal 21', 40, y, 10);
  text(page, bold, 'Rupiah', 555, y, 9, true);
  y -= 6;
  page.drawLine({
    start: { x: 40, y },
    end: { x: 555, y },
    thickness: 0.5,
    color: rgb(0.6, 0.6, 0.65),
  });
  y -= 12;
  for (const f of A1_FIELDS) {
    const n = f.slice(1);
    const strong = ['f8', 'f12', 'f13', 'f17', 'f20', 'f22'].includes(f);
    if (f === 'f1') {
      text(page, bold, 'Penghasilan bruto', 40, y, 9);
      y -= 12;
    }
    if (f === 'f9') {
      text(page, bold, 'Pengurangan', 40, y, 9);
      y -= 12;
    }
    if (f === 'f13') {
      text(page, bold, 'Penghitungan PPh Pasal 21', 40, y, 9);
      y -= 12;
    }
    text(page, strong ? bold : font, `${n}.`, 48, y);
    text(page, strong ? bold : font, A1_LABEL[f], 68, y);
    text(page, strong ? bold : font, rpText(d.form[f]), 555, y, 9, true);
    y -= 13;
  }
  y -= 14;
  text(page, bold, 'C. Identitas pemotong', 40, y, 10);
  y -= 13;
  text(
    page,
    font,
    `Penandatangan: ${d.withholder.signer.name}${d.withholder.signer.title ? `, ${d.withholder.signer.title}` : ''}`,
    40,
    y,
  );
  y -= 12;
  text(page, font, `NIK/NPWP: ${d.withholder.signer.id}`, 40, y);
  y -= 12;
  text(page, font, `Tanggal: ${d.issuedAt.slice(0, 10)}`, 40, y);
  text(
    page,
    font,
    'Dokumen dibuat Vantor ERP dari siklus gaji yang disetujui. Bukti potong resmi tersedia di Coretax DJP.',
    40,
    40,
    7.5,
  );
}

export async function a1Pdf(d: A1DetailDto): Promise<DownloadFile> {
  const doc = await PDFDocument.create();
  doc.setTitle(`1721-A1 ${d.year} ${d.employee.name}`);
  await a1Page(doc, d);
  return {
    filename: `1721-A1-${d.year}-${d.code}${d.revision ? `-p${d.revision}` : ''}.pdf`,
    contentType: 'application/pdf',
    body: Buffer.from(await doc.save()),
  };
}

export async function a1Zip(year: number, slips: A1DetailDto[]): Promise<DownloadFile> {
  const files: Record<string, Uint8Array> = {};
  for (const d of slips) {
    const f = await a1Pdf(d);
    files[f.filename] = new Uint8Array(f.body);
  }
  return {
    filename: `1721-A1-${year}.zip`,
    contentType: 'application/zip',
    body: Buffer.from(zipSync(files)),
  };
}
