'use client';

import { AP_BUCKETS, JOURNAL_SOURCE_TYPES, PAYMENT_STATUSES, REPORT_GROUPS, VOUCHER_KINDS, type AccountDto, type ReportGroup } from '@vantor/contracts';
import { Badge, type Tone } from '@/components/ui';
import { Dropdown } from '@/components/dropdown';
import { useBranches } from '@/features/admin/api';
import { formatRupiah } from '@/lib/format';
import { useCashAccounts } from './api';

const TONE: Record<string, Tone> = { PENDING_APPROVAL: 'warning', POSTED: 'success', REJECTED: 'danger', OPEN: 'info', PAID: 'ink', CLOSED: 'neutral', REVERSED: 'neutral' };

export function DocStatus({ status }: { status: string }) {
  const label = (PAYMENT_STATUSES as Record<string, string>)[status] ?? { OPEN: 'Belum lunas', PAID: 'Lunas', CLOSED: 'Ditutup', REVERSED: 'Dibalik' }[status] ?? status;
  return <Badge tone={TONE[status] ?? 'neutral'}>{label}</Badge>;
}

export function BucketBadge({ bucket }: { bucket: keyof typeof AP_BUCKETS | null }) {
  if (!bucket) return null;
  const tone: Tone = bucket === 'OVERDUE' ? 'danger' : bucket === 'WEEK' ? 'warning' : 'neutral';
  return <Badge tone={tone}>{AP_BUCKETS[bucket]}</Badge>;
}

export const sourceLabel = (s: string) => (JOURNAL_SOURCE_TYPES as Record<string, string>)[s] ?? s;
export const kindLabel = (k: string) => (VOUCHER_KINDS as Record<string, string>)[k] ?? k;
export const groupLabel = (g: string) => REPORT_GROUPS[g as ReportGroup]?.label ?? g;
export const day = (iso: string) => new Intl.DateTimeFormat('id-ID', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' }).format(new Date(`${iso}T00:00:00Z`));

/** Money cell: right-aligned, negatives in red with parentheses (accounting style). */
export function Amount({ value, strong, blankZero }: { value: string; strong?: boolean; blankZero?: boolean }) {
  const n = Number(value);
  if (blankZero && n === 0) return <span className="text-muted">–</span>;
  const text = n < 0 ? `(${formatRupiah(String(-n))})` : formatRupiah(value);
  return <span className={`tabular whitespace-nowrap ${n < 0 ? 'text-danger' : ''} ${strong ? 'font-semibold' : ''}`}>{text}</span>;
}

/** Leaf-account picker grouped by report section. */
export function AccountSelect({ id, label, value, onChange, accounts, filter, placeholder = 'Pilih akun' }: { id?: string; label?: string; value: string; onChange: (v: string) => void; accounts: AccountDto[] | undefined; filter?: (a: AccountDto) => boolean; placeholder?: string }) {
  const options = (accounts ?? [])
    .filter((a) => a.isPostable && a.isActive && (!filter || filter(a)))
    .map((a) => ({ value: a.id, label: `${a.code} ${a.name}`, group: groupLabel(a.reportGroup) }));
  return <Dropdown id={id} label={label} value={value} onChange={onChange} options={options} placeholder={placeholder} searchable />;
}

export function CashAccountSelect({ id, label, value, onChange, variant = 'field', allowAll, exclude }: { id?: string; label?: string; value: string; onChange: (v: string) => void; variant?: 'field' | 'filter'; allowAll?: boolean; exclude?: string }) {
  const { data } = useCashAccounts();
  const options = [
    ...(allowAll ? [{ value: '', label: 'Semua' }] : []),
    ...(data ?? [])
      // GIRO & Kas Salesman are system accounts (ADR-020): not chosen by hand.
      .filter((c) => c.isActive && c.id !== exclude && (c.kind === 'CASH' || c.kind === 'BANK'))
      .map((c) => ({ value: c.id, label: c.name, description: `${c.code} · ${c.branch.code} · saldo ${formatRupiah(c.balance)}`, group: c.kind === 'BANK' ? 'Bank' : 'Kas' })),
  ];
  return <Dropdown id={id} label={label ?? (id ? undefined : 'Rekening')} variant={variant} prefix={variant === 'filter' ? 'Rekening' : undefined} value={value} onChange={onChange} options={options} placeholder="Pilih rekening" />;
}

export function BranchSelect({ id, label, value, onChange, variant = 'field', allowAll }: { id?: string; label?: string; value: string; onChange: (v: string) => void; variant?: 'field' | 'filter'; allowAll?: boolean }) {
  const { data } = useBranches();
  const options = [...(allowAll ? [{ value: '', label: 'Semua cabang' }] : []), ...(data ?? []).filter((b) => b.isActive).map((b) => ({ value: b.id, label: b.code, description: b.name }))];
  return <Dropdown id={id} label={label ?? (id ? undefined : 'Cabang')} variant={variant} prefix={variant === 'filter' ? 'Cabang' : undefined} value={value} onChange={onChange} options={options} placeholder="Pilih cabang" />;
}

/** CSV download of a table (opens in Excel; ; separator & BOM for Indonesian locale). */
export function downloadCsv(filename: string, rows: (string | number)[][]) {
  const esc = (v: string | number) => {
    const s = String(v);
    // Neutralise formula injection (TD-14) and quote.
    const safe = /^[=+\-@]/.test(s) && !/^-?\d/.test(s) ? `'${s}` : s;
    return `"${safe.replace(/"/g, '""')}"`;
  };
  const csv = '﻿' + rows.map((r) => r.map(esc).join(';')).join('\r\n');
  const url = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }));
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}
