'use client';

import clsx from 'clsx';
import { useId, useState } from 'react';
import type { TaxSettingsDto } from '@vantor/contracts';
import { Button } from '@/components/ui';
import { useSaveTaxSettings, useTaxSettings } from '../data';
import { card, errText } from '../ui';

type Draft = {
  npwp: string;
  signerName: string;
  signerId: string;
  signerTitle: string;
  nitku: Record<string, string>;
  year: number;
  prefix: string;
  lastSeq: number;
};

const toDraft = (s: TaxSettingsDto): Draft => ({
  npwp: s.npwp ?? '',
  signerName: s.signer?.name ?? '',
  signerId: s.signer?.id ?? '',
  signerTitle: s.signer?.title ?? '',
  nitku: Object.fromEntries(s.branches.map((b) => [b.branchId, b.nitku ?? ''])),
  year: s.numbering.year,
  prefix: s.numbering.prefix,
  lastSeq: s.numbering.lastSeq,
});

function Field({
  label,
  hint,
  value,
  onChange,
  disabled,
  inputMode,
  maxLength,
  testId,
}: {
  label: string;
  hint?: string;
  value: string;
  onChange: (v: string) => void;
  disabled: boolean;
  inputMode?: 'numeric';
  maxLength?: number;
  testId?: string;
}) {
  const id = useId();
  return (
    <label htmlFor={id} className="flex flex-col gap-1 text-sm">
      <span className="text-xs text-muted">{label}</span>
      <input
        id={id}
        value={value}
        disabled={disabled}
        inputMode={inputMode}
        maxLength={maxLength}
        onChange={(e) =>
          onChange(inputMode === 'numeric' ? e.target.value.replace(/\D/g, '') : e.target.value)
        }
        className="h-9 rounded-field border border-border bg-surface px-2.5 text-sm disabled:bg-surface-2"
        data-testid={testId}
      />
      {hint ? <span className="text-xs text-muted">{hint}</span> : null}
    </label>
  );
}

/** Struktur & tarif › Pemotong pajak (v0.12.4 R1): NPWP, NITKU per cabang, penandatangan, nomor 1721-A1. */
export function TaxWithholder({ canEdit }: { canEdit: boolean }) {
  const q = useTaxSettings();
  if (!q.data) return <section className={clsx(card, 'p-4 text-sm text-muted')}>Memuat…</section>;
  return <WithholderForm data={q.data} canEdit={canEdit} />;
}

function WithholderForm({ data, canEdit }: { data: TaxSettingsDto; canEdit: boolean }) {
  const q = { data };
  const save = useSaveTaxSettings();
  const [d, setD] = useState<Draft>(() => toDraft(data));
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const set = (p: Partial<Draft>) => (setD({ ...d, ...p }), setMsg(null));
  const submit = () =>
    save.mutate(
      {
        npwp: d.npwp || null,
        signer:
          d.signerName || d.signerId
            ? { name: d.signerName, id: d.signerId, title: d.signerTitle }
            : null,
        branches: q.data.branches.map((b) => ({
          branchId: b.branchId,
          nitku: d.nitku[b.branchId] || null,
        })),
        numbering: { year: d.year, prefix: d.prefix, lastSeq: d.lastSeq },
      },
      {
        onSuccess: () => setMsg({ ok: true, text: 'Tersimpan.' }),
        onError: (e) => setMsg({ ok: false, text: errText(e) }),
      },
    );
  const ro = !canEdit;
  return (
    <div className="flex flex-col gap-3">
      <section className={clsx(card, 'flex flex-col gap-3 p-4')}>
        <div>
          <h2 className="text-base font-medium">Identitas pemotong</h2>
          <p className="text-sm text-muted">
            Dipakai di templat Coretax dan bukti potong 1721-A1. NIK penandatangan disimpan
            tersegel.
          </p>
        </div>
        <div className="grid gap-3 sm:grid-cols-2">
          <Field
            label="NPWP perusahaan (16 digit)"
            value={d.npwp}
            onChange={(v) => set({ npwp: v })}
            disabled={ro}
            inputMode="numeric"
            maxLength={16}
            testId="tax-npwp"
          />
          <span />
          <Field
            label="Nama penandatangan"
            value={d.signerName}
            onChange={(v) => set({ signerName: v })}
            disabled={ro}
            testId="tax-signer-name"
          />
          <Field
            label="NIK/NPWP penandatangan (16 digit)"
            value={d.signerId}
            onChange={(v) => set({ signerId: v })}
            disabled={ro}
            inputMode="numeric"
            maxLength={16}
            testId="tax-signer-id"
          />
          <Field
            label="Jabatan penandatangan"
            value={d.signerTitle}
            onChange={(v) => set({ signerTitle: v })}
            disabled={ro}
          />
        </div>
      </section>
      <section className={clsx(card, 'flex flex-col gap-3 p-4')}>
        <div>
          <h2 className="text-base font-medium">NITKU per cabang</h2>
          <p className="text-sm text-muted">
            Nomor Identitas Tempat Kegiatan Usaha, 22 digit. Kantor pusat biasanya NPWP + 000000.
          </p>
        </div>
        <div className="grid gap-3 sm:grid-cols-2">
          {q.data.branches.map((b) => (
            <Field
              key={b.branchId}
              label={`${b.code} · ${b.name}`}
              value={d.nitku[b.branchId] ?? ''}
              onChange={(v) => set({ nitku: { ...d.nitku, [b.branchId]: v } })}
              disabled={ro}
              inputMode="numeric"
              maxLength={22}
              hint={
                d.nitku[b.branchId] && d.nitku[b.branchId]!.length !== 22
                  ? `${d.nitku[b.branchId]!.length}/22 digit`
                  : undefined
              }
              testId={`tax-nitku-${b.code}`}
            />
          ))}
        </div>
        {canEdit && d.npwp.length === 16 ? (
          <Button
            size="sm"
            variant="secondary"
            className="self-start"
            onClick={() =>
              set({
                nitku: Object.fromEntries(
                  q.data.branches.map((b) => [
                    b.branchId,
                    d.nitku[b.branchId] || `${d.npwp}000000`,
                  ]),
                ),
              })
            }
          >
            Isi yang kosong dengan NPWP + 000000
          </Button>
        ) : null}
      </section>
      <section className={clsx(card, 'flex flex-col gap-3 p-4')}>
        <div>
          <h2 className="text-base font-medium">Nomor bukti potong 1721-A1 tahun {d.year}</h2>
          <p className="text-sm text-muted">
            Berikutnya:{' '}
            <span className="tabular font-medium text-foreground">{`${d.prefix}${String(d.lastSeq + 1).padStart(7, '0')}`}</span>
            . Nomor tidak bisa mundur; awalan terkunci setelah ada yang terbit.
          </p>
        </div>
        <div className="grid gap-3 sm:grid-cols-2">
          <Field
            label="Awalan"
            value={d.prefix}
            onChange={(v) => set({ prefix: v })}
            disabled={ro}
            maxLength={16}
          />
          <Field
            label="Nomor terakhir terpakai"
            value={String(d.lastSeq)}
            onChange={(v) => set({ lastSeq: Number(v || 0) })}
            disabled={ro}
            inputMode="numeric"
          />
        </div>
      </section>
      {canEdit ? (
        <div className="flex items-center gap-3">
          <Button onClick={submit} disabled={save.isPending} data-testid="tax-save">
            {save.isPending ? 'Menyimpan…' : 'Simpan'}
          </Button>
          {msg ? (
            <span
              role={msg.ok ? 'status' : 'alert'}
              className={clsx('text-sm', msg.ok ? 'text-success' : 'text-danger')}
            >
              {msg.text}
            </span>
          ) : null}
        </div>
      ) : (
        <p className="text-sm text-muted">Hanya pengatur penggajian yang bisa mengubah.</p>
      )}
    </div>
  );
}
