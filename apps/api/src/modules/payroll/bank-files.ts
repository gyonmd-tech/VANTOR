import { Money } from '@vantor/domain-kit';
import type { BankFormat } from '@vantor/contracts';

export type BankFileRow = { employeeCode: string; name: string; bankName: string | null; account: string; amount: string };
export type BankFile = { filename: string; mime: string; content: string };

/** Bank names → the format family their bulk-transfer upload uses. */
export function bankOf(name: string | null): BankFormat | null {
  const n = (name ?? '').toUpperCase();
  if (n.includes('BCA')) return 'BCA';
  if (n.includes('MANDIRI')) return 'MANDIRI';
  if (n.includes('BRI')) return 'BRI';
  if (n.includes('BNI')) return 'BNI';
  return null;
}

const clean = (s: string, max: number) =>
  s
    .normalize('NFKD')
    .replace(/[^A-Za-z0-9 .\-]/g, '')
    .trim()
    .slice(0, max);
const digits = (s: string) => s.replace(/\D/g, '');
const whole = (amount: string) => Money.of(amount).round().raw.toFixed(0);
const ymd8 = (date: string) => date.replaceAll('-', '');

/**
 * Bulk-transfer upload files for one payment stage (spec Q3 C). Built on download, never stored.
 * Layouts follow each bank's common payroll CSV template; VERIFY against the company's bank channel
 * (KlikBCA Bisnis, Mandiri MCM/Livin' Bisnis, BRI CMS/QLola, BNIDirect) before first use — see TD-70.
 */
export function bankFile(format: BankFormat, e: { runNo: string; stage: number; date: string }, rows: BankFileRow[]): BankFile {
  const remark = clean(`GAJI ${e.runNo}`, 30);
  const total = Money.sum(rows.map((r) => Money.of(r.amount))).round();
  const base = `${e.runNo}-tahap${e.stage}-${format.toLowerCase()}`;
  let lines: string[];
  switch (format) {
    case 'BCA':
      lines = ['No,Nomor Rekening,Nama Penerima,Jumlah,Keterangan', ...rows.map((r, i) => [i + 1, digits(r.account), clean(r.name, 35), whole(r.amount), remark].join(','))];
      break;
    case 'MANDIRI':
      lines = [`P,${ymd8(e.date)},,${rows.length},${whole(total.toString())}`, ...rows.map((r) => [digits(r.account), clean(r.name, 40), '', '', '', 'IDR', whole(r.amount), remark, '', 'IBU', '', '', '', '', '', '', 'N'].join(','))];
      break;
    case 'BRI':
      lines = ['NO;NAMA;REKENING;JUMLAH;KETERANGAN', ...rows.map((r, i) => [i + 1, clean(r.name, 40), digits(r.account), whole(r.amount), remark].join(';'))];
      break;
    case 'BNI':
      lines = [`${ymd8(e.date)},${rows.length},${whole(total.toString())}`, ...rows.map((r) => [digits(r.account), clean(r.name, 40), whole(r.amount), remark, 'IDR'].join(','))];
      break;
    default:
      lines = ['kode,nama,bank,rekening,jumlah', ...rows.map((r) => [r.employeeCode, `"${r.name.replaceAll('"', "'")}"`, r.bankName ?? '', digits(r.account), Money.of(r.amount).toString()].join(','))];
  }
  return { filename: `${base}.csv`, mime: 'text/csv', content: lines.join('\r\n') + '\r\n' };
}
