import ExcelJS from 'exceljs';
import { DomainError } from '@vantor/domain-kit';
import type { ImportColumnDto } from '@vantor/contracts';
import type { RawRow } from '../../../../platform/datahub/importer.js';

/**
 * Reading & writing .xlsx/.csv for the Data Hub (ADR-011). Every cell is read as TEXT so codes and
 * barcodes never lose leading zeros or turn into 8.99E+12.
 */

const norm = (h: string) => h.trim().toLowerCase().replace(/\s+/g, '_');

function cellText(cell: ExcelJS.Cell): string {
  const v = cell.value;
  if (v === null || v === undefined) return '';
  if (v instanceof Date) return v.toISOString().slice(0, 10);
  if (typeof v === 'number') return Number.isInteger(v) ? String(v) : String(v);
  if (typeof v === 'object') {
    if ('result' in v && v.result !== undefined) return v.result instanceof Date ? v.result.toISOString().slice(0, 10) : String(v.result);
    if ('richText' in v) return v.richText.map((t) => t.text).join('');
    if ('text' in v) return String(v.text);
  }
  return String(cell.text ?? v);
}

function mapHeaders(headers: string[], columns: ImportColumnDto[]) {
  const known = new Map(columns.map((c) => [norm(c.header), c.key]));
  const missing = columns.filter((c) => c.required && !headers.map(norm).includes(norm(c.header))).map((c) => c.header);
  if (missing.length) {
    throw new DomainError('CORE_IMPORT_BAD_HEADER', `Kolom wajib tidak ada: ${missing.join(', ')}. Gunakan template dari Data Hub.`);
  }
  return headers.map((h) => known.get(norm(h)) ?? null);
}

function toRows(matrix: string[][], columns: ImportColumnDto[], maxRows: number): RawRow[] {
  const [header = [], ...body] = matrix;
  const keys = mapHeaders(header, columns);
  const rows: RawRow[] = [];
  body.forEach((cells, i) => {
    if (cells.every((c) => !c || !c.trim())) return; // skip blank lines
    const values: Record<string, string> = {};
    keys.forEach((k, j) => {
      if (k) values[k] = (cells[j] ?? '').trim();
    });
    rows.push({ rowNo: i + 2, values });
  });
  if (rows.length === 0) throw new DomainError('CORE_IMPORT_EMPTY', 'File tidak berisi baris data.');
  if (rows.length > maxRows) throw new DomainError('CORE_IMPORT_TOO_MANY_ROWS', `Maksimal ${maxRows} baris per file (file ini ${rows.length} baris). Pecah menjadi beberapa file.`);
  return rows;
}

export async function readXlsx(buffer: Buffer, columns: ImportColumnDto[], maxRows: number): Promise<RawRow[]> {
  const wb = new ExcelJS.Workbook();
  try {
    await wb.xlsx.load(buffer as unknown as ArrayBuffer);
  } catch {
    throw new DomainError('CORE_IMPORT_BAD_FILE', 'File Excel tidak bisa dibaca. Simpan ulang sebagai .xlsx.');
  }
  const ws = wb.getWorksheet('data') ?? wb.worksheets[0];
  if (!ws) throw new DomainError('CORE_IMPORT_EMPTY', 'File tidak punya sheet.');
  const matrix: string[][] = [];
  ws.eachRow({ includeEmpty: true }, (row, n) => {
    const cells: string[] = [];
    for (let c = 1; c <= Math.max(row.cellCount, columns.length); c++) cells.push(cellText(row.getCell(c)));
    matrix[n - 1] = cells;
  });
  return toRows(Array.from(matrix, (r) => r ?? []), columns, maxRows);
}

/** RFC 4180 CSV with auto-detected `,` or `;` (Indonesian Excel uses `;`). */
export function readCsv(buffer: Buffer, columns: ImportColumnDto[], maxRows: number): RawRow[] {
  const text = buffer.toString('utf8').replace(/^﻿/, '');
  const firstLine = text.split(/\r?\n/, 1)[0] ?? '';
  const delim = (firstLine.match(/;/g) ?? []).length > (firstLine.match(/,/g) ?? []).length ? ';' : ',';
  const matrix: string[][] = [];
  let row: string[] = [];
  let field = '';
  let quoted = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i]!;
    if (quoted) {
      if (ch === '"' && text[i + 1] === '"') {
        field += '"';
        i++;
      } else if (ch === '"') quoted = false;
      else field += ch;
    } else if (ch === '"') quoted = true;
    else if (ch === delim) {
      row.push(field);
      field = '';
    } else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && text[i + 1] === '\n') i++;
      row.push(field);
      matrix.push(row);
      row = [];
      field = '';
    } else field += ch;
  }
  if (field || row.length) {
    row.push(field);
    matrix.push(row);
  }
  return toRows(matrix, columns, maxRows);
}

/** Template / export workbook: "data" sheet (text-formatted) + "petunjuk" sheet. */
export async function writeXlsx(label: string, columns: ImportColumnDto[], rows: Record<string, string>[]): Promise<Buffer> {
  const wb = new ExcelJS.Workbook();
  wb.creator = 'Vantor ERP';
  const ws = wb.addWorksheet('data', { views: [{ state: 'frozen', ySplit: 1 }] });
  ws.columns = columns.map((c) => ({ header: c.header, key: c.key, width: Math.max(12, c.header.length + 4, c.example.length + 2), style: { numFmt: '@' } }));
  const header = ws.getRow(1);
  header.font = { bold: true, color: { argb: 'FFFFFFFF' } };
  header.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF0F6E5A' } };
  for (const r of rows) ws.addRow(Object.fromEntries(columns.map((c) => [c.key, r[c.key] ?? ''])));

  const help = wb.addWorksheet('petunjuk');
  help.columns = [
    { header: 'Kolom', key: 'col', width: 24 },
    { header: 'Wajib', key: 'req', width: 8 },
    { header: 'Contoh', key: 'ex', width: 28 },
    { header: 'Catatan', key: 'note', width: 70 },
  ];
  help.getRow(1).font = { bold: true };
  for (const c of columns) help.addRow({ col: c.header, req: c.required ? 'ya' : '', ex: c.example, note: c.note ?? '' });
  help.addRow({});
  help.addRow({ col: `Isi sheet "data" mulai baris 2 (${label}).` });
  help.addRow({ col: 'Satu baris = satu data. Kode yang sudah ada akan diperbarui; kode baru akan dibuat.' });
  help.addRow({ col: 'Impor bersifat semua-atau-tidak: perbaiki semua baris error sebelum menyimpan.' });
  return Buffer.from(await wb.xlsx.writeBuffer());
}

export function writeCsv(columns: ImportColumnDto[], rows: Record<string, string>[]): Buffer {
  const esc = (v: string) => (/[;"\n\r]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v);
  const lines = [columns.map((c) => c.header).join(';'), ...rows.map((r) => columns.map((c) => esc(r[c.key] ?? '')).join(';'))];
  return Buffer.from('﻿' + lines.join('\r\n'), 'utf8'); // BOM + ';' so Excel (id-ID) opens it correctly
}
