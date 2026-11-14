'use client';

import { zodResolver } from '@hookform/resolvers/zod';
import { P, SETTINGS_SCHEMAS, type SettingDto, type SettingKey } from '@vantor/contracts';
import { useId, useState } from 'react';
import { useForm } from 'react-hook-form';
import type { z } from 'zod';
import { Alert, Button, Card, Field, Input } from '@/components/ui';
import { Checkbox, Notice, PageHeader } from '@/components/kit';
import { useCan } from '@/features/auth/use-me';
import { keys, settingOf, useAction, useSettings } from '@/features/admin/api';
import { api } from '@/lib/api';
import { applyApiError } from '@/lib/form-errors';
import { formatDateTime } from '@/lib/format';

export function Settings() {
  const { data, isLoading, error } = useSettings();
  const canManage = useCan(P.setting.manage);
  const profile = settingOf(data, 'company.profile');
  const tax = settingOf(data, 'tax');
  const sales = settingOf(data, 'sales');
  const distribution = settingOf(data, 'distribution');
  const pos = settingOf(data, 'pos');
  return (
    <>
      <PageHeader title="Pengaturan" description="Profil perusahaan, pajak, penjualan, distribusi, dan kasir toko. Setiap perubahan tercatat di audit log." />
      {error ? <Alert>{error.message}</Alert> : null}
      {isLoading ? <p className="text-sm text-muted">Memuat…</p> : null}
      {profile ? <ProfileForm key={`profile-${profile.version}`} setting={profile} readOnly={!canManage} /> : null}
      {tax ? <TaxForm key={`tax-${tax.version}`} setting={tax} readOnly={!canManage} /> : null}
      {sales ? <SalesForm key={`sales-${sales.version}`} setting={sales} readOnly={!canManage} /> : null}
      {distribution ? <DistributionForm key={`dist-${distribution.version}`} setting={distribution} readOnly={!canManage} /> : null}
      {pos ? <PosForm key={`pos-${pos.version}`} setting={pos} readOnly={!canManage} /> : null}
    </>
  );
}

/** Saves one settings key with optimistic locking (version). */
function useSaveSetting<K extends SettingKey>(key: K) {
  return useAction((body: { value: unknown; version: number }) => api(`/settings/${key}`, { method: 'PUT', body }), [keys.settings]);
}

function Footer({ setting, readOnly, submitting, saved }: { setting: SettingDto; readOnly: boolean; submitting: boolean; saved: boolean }) {
  return (
    <div className="flex flex-wrap items-center gap-3 border-t border-border pt-4">
      {!readOnly ? (
        <Button type="submit" disabled={submitting}>
          Simpan
        </Button>
      ) : (
        <span className="text-sm text-muted">Anda hanya punya akses lihat.</span>
      )}
      <span className="text-xs text-muted">{setting.updatedAt ? `Terakhir diubah ${formatDateTime(setting.updatedAt)}` : 'Masih nilai bawaan'}</span>
      {saved ? <Notice>Tersimpan.</Notice> : null}
    </div>
  );
}

type ProfileIn = z.input<(typeof SETTINGS_SCHEMAS)['company.profile']>;
type ProfileOut = z.output<(typeof SETTINGS_SCHEMAS)['company.profile']>;

function ProfileForm({ setting, readOnly }: { setting: SettingDto<'company.profile'>; readOnly: boolean }) {
  const uid = useId();
  const [formError, setFormError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);
  const form = useForm<ProfileIn, unknown, ProfileOut>({ resolver: zodResolver(SETTINGS_SCHEMAS['company.profile']), defaultValues: setting.value });
  const save = useSaveSetting('company.profile');
  const e = form.formState.errors;
  const submit = form.handleSubmit(async (value) => {
    setFormError(null);
    setSaved(false);
    try {
      await save.mutateAsync({ value, version: setting.version });
      setSaved(true);
    } catch (err) {
      applyApiError(err, form.setError, setFormError);
    }
  });
  return (
    <Card className="p-5">
      <form onSubmit={submit} className="space-y-4" noValidate>
        <h2 className="font-semibold">Profil perusahaan</h2>
        {formError ? <Alert>{formError}</Alert> : null}
        <fieldset disabled={readOnly} className="grid gap-3 sm:grid-cols-2">
          <Field label="Nama legal" htmlFor={`${uid}-legal`} error={e.legalName?.message}>
            <Input id={`${uid}-legal`} {...form.register('legalName')} />
          </Field>
          <Field label="Nama dagang" htmlFor={`${uid}-trade`} error={e.tradeName?.message}>
            <Input id={`${uid}-trade`} {...form.register('tradeName')} />
          </Field>
          <Field label="NPWP" htmlFor={`${uid}-npwp`} error={e.npwp?.message} hint="15–16 digit tanpa titik">
            <Input id={`${uid}-npwp`} inputMode="numeric" {...form.register('npwp')} />
          </Field>
          <Field label="Telepon" htmlFor={`${uid}-phone`} error={e.phone?.message}>
            <Input id={`${uid}-phone`} inputMode="tel" {...form.register('phone')} />
          </Field>
          <Field label="Email" htmlFor={`${uid}-email`} error={e.email?.message}>
            <Input id={`${uid}-email`} type="email" {...form.register('email')} />
          </Field>
          <Field label="Alamat" htmlFor={`${uid}-address`} error={e.address?.message}>
            <Input id={`${uid}-address`} {...form.register('address')} />
          </Field>
        </fieldset>
        <Footer setting={setting} readOnly={readOnly} submitting={form.formState.isSubmitting} saved={saved} />
      </form>
    </Card>
  );
}

type TaxIn = z.input<(typeof SETTINGS_SCHEMAS)['tax']>;
type TaxOut = z.output<(typeof SETTINGS_SCHEMAS)['tax']>;

function TaxForm({ setting, readOnly }: { setting: SettingDto<'tax'>; readOnly: boolean }) {
  const uid = useId();
  const [formError, setFormError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);
  const form = useForm<TaxIn, unknown, TaxOut>({ resolver: zodResolver(SETTINGS_SCHEMAS.tax), defaultValues: setting.value });
  const save = useSaveSetting('tax');
  const submit = form.handleSubmit(async (value) => {
    setFormError(null);
    setSaved(false);
    try {
      await save.mutateAsync({ value, version: setting.version });
      setSaved(true);
    } catch (err) {
      applyApiError(err, form.setError, setFormError);
    }
  });
  return (
    <Card className="p-5">
      <form onSubmit={submit} className="space-y-4" noValidate>
        <h2 className="font-semibold">Pajak</h2>
        <p className="text-sm text-muted">Dipakai saat menghitung PPN di faktur dan transaksi kasir (mulai M5/M7).</p>
        {formError ? <Alert>{formError}</Alert> : null}
        <fieldset disabled={readOnly} className="space-y-3">
          <Field label="Tarif PPN (%)" htmlFor={`${uid}-vat`} error={form.formState.errors.vatRate?.message}>
            <Input id={`${uid}-vat`} inputMode="decimal" className="max-w-32 tabular text-right" {...form.register('vatRate')} />
          </Field>
          <Checkbox label="Perusahaan berstatus PKP (Pengusaha Kena Pajak)" {...form.register('isPkp')} />
          <Checkbox label="Harga jual sudah termasuk PPN" {...form.register('pricesIncludeVat')} />
        </fieldset>
        <Footer setting={setting} readOnly={readOnly} submitting={form.formState.isSubmitting} saved={saved} />
      </form>
    </Card>
  );
}

type DistIn = z.input<(typeof SETTINGS_SCHEMAS)['distribution']>;
type DistOut = z.output<(typeof SETTINGS_SCHEMAS)['distribution']>;

/** M6: trip expenses at or above this amount need the operations manager (DST-R10). */
function DistributionForm({ setting, readOnly }: { setting: SettingDto<'distribution'>; readOnly: boolean }) {
  const uid = useId();
  const [formError, setFormError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);
  const form = useForm<DistIn, unknown, DistOut>({ resolver: zodResolver(SETTINGS_SCHEMAS.distribution), defaultValues: setting.value });
  const save = useSaveSetting('distribution');
  const submit = form.handleSubmit(async (value) => {
    setFormError(null);
    setSaved(false);
    try {
      await save.mutateAsync({ value, version: setting.version });
      setSaved(true);
    } catch (err) {
      applyApiError(err, form.setError, setFormError);
    }
  });
  return (
    <Card className="p-5">
      <form onSubmit={submit} className="space-y-4" noValidate>
        <h2 className="font-semibold">Distribusi</h2>
        <p className="text-sm text-muted">Biaya perjalanan (BBM, tol & parkir, lainnya) senilai batas ini atau lebih perlu approval Manajer Operasional sebelum trip bisa ditutup.</p>
        {formError ? <Alert>{formError}</Alert> : null}
        <fieldset disabled={readOnly} className="grid gap-3 sm:grid-cols-3">
          <Field label="Batas biaya perlu approval (Rp)" htmlFor={`${uid}-m`} error={form.formState.errors.expenseApprovalMin?.message}>
            <Input id={`${uid}-m`} inputMode="decimal" className="tabular text-right" {...form.register('expenseApprovalMin')} />
          </Field>
        </fieldset>
        <Footer setting={setting} readOnly={readOnly} submitting={form.formState.isSubmitting} saved={saved} />
      </form>
    </Card>
  );
}

type SalesIn = z.input<(typeof SETTINGS_SCHEMAS)['sales']>;
type SalesOut = z.output<(typeof SETTINGS_SCHEMAS)['sales']>;

/** M5: discount authority per role (SAL-R04) and the overdue threshold for SO approval (SAL-R03). */
function SalesForm({ setting, readOnly }: { setting: SettingDto<'sales'>; readOnly: boolean }) {
  const uid = useId();
  const [formError, setFormError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);
  const form = useForm<SalesIn, unknown, SalesOut>({ resolver: zodResolver(SETTINGS_SCHEMAS.sales), defaultValues: setting.value });
  const save = useSaveSetting('sales');
  const errs = form.formState.errors;
  const submit = form.handleSubmit(async (value) => {
    setFormError(null);
    setSaved(false);
    try {
      await save.mutateAsync({ value, version: setting.version });
      setSaved(true);
    } catch (err) {
      applyApiError(err, form.setError, setFormError);
    }
  });
  return (
    <Card className="p-5">
      <form onSubmit={submit} className="space-y-4" noValidate>
        <h2 className="font-semibold">Penjualan</h2>
        <p className="text-sm text-muted">Diskon manual di atas batas atau pelanggan dengan tunggakan lebih lama dari batas hari membuat sales order perlu approval Manajer Penjualan.</p>
        {formError ? <Alert>{formError}</Alert> : null}
        <fieldset disabled={readOnly} className="grid gap-3 sm:grid-cols-3">
          <Field label="Batas diskon salesman (%)" htmlFor={`${uid}-s`} error={errs.maxDiscountSalesman?.message}>
            <Input id={`${uid}-s`} inputMode="decimal" className="tabular text-right" {...form.register('maxDiscountSalesman')} />
          </Field>
          <Field label="Batas diskon admin sales (%)" htmlFor={`${uid}-a`} error={errs.maxDiscountAdmin?.message}>
            <Input id={`${uid}-a`} inputMode="decimal" className="tabular text-right" {...form.register('maxDiscountAdmin')} />
          </Field>
          <Field label="Tunggakan perlu approval (> hari)" htmlFor={`${uid}-o`} error={errs.overdueDays?.message}>
            <Input id={`${uid}-o`} type="number" min={0} className="tabular text-right" {...form.register('overdueDays')} />
          </Field>
        </fieldset>
        <Footer setting={setting} readOnly={readOnly} submitting={form.formState.isSubmitting} saved={saved} />
      </form>
    </Card>
  );
}

type PosIn = z.input<(typeof SETTINGS_SCHEMAS)['pos']>;
type PosOut = z.output<(typeof SETTINGS_SCHEMAS)['pos']>;
type PosNum = Exclude<keyof PosIn, 'weighedPrefix' | 'weighedValue'>;
const POS_GROUPS: { title: string; note: string; fields: [PosNum, string][] }[] = [
  { title: 'Wewenang & laci', note: 'Batas diskon kasir/Kepala Toko, selisih laci, dan kapan uang laci perlu diambil.', fields: [['maxDiscountCashier', 'Diskon kasir maks. (%)'], ['maxDiscountHead', 'Diskon Kepala Toko maks. (%)'], ['drawerVarianceMax', 'Selisih laci perlu verifikasi (Rp)'], ['cashDropAt', 'Ambil uang laci di atas (Rp)'], ['creditTolerancePct', 'Toleransi limit bon (%)']] },
  { title: 'Retur', note: 'Retur tanpa struk selalu perlu PIN Kepala Toko dan hanya tunai/voucher.', fields: [['returnPinFrom', 'Retur perlu PIN mulai (Rp)'], ['returnDays', 'Batas hari retur dengan struk'], ['voucherDays', 'Masa berlaku voucher (hari)'], ['noReceiptMax', 'Retur tanpa struk maks. (Rp)'], ['noReceiptPerDay', 'Retur tanpa struk per kasir/hari']] },
  { title: 'Kontrol kasir', note: 'Kasir ditandai di Laporan toko › Kontrol kasir bila melewati ambang ini.', fields: [['controlVoidsPerSession', 'Void per sesi'], ['controlNoReceiptPerDay', 'Retur tanpa struk per hari'], ['controlDiscountPct', 'Diskon manual (% penjualan)'], ['controlVarianceRepeat', 'Selisih laci berulang (7 hari)']] },
];

/** M7/M7c: cashier authority, returns, cashier control flags and weighed-item barcodes. */
function PosForm({ setting, readOnly }: { setting: SettingDto<'pos'>; readOnly: boolean }) {
  const uid = useId();
  const [formError, setFormError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);
  const form = useForm<PosIn, unknown, PosOut>({ resolver: zodResolver(SETTINGS_SCHEMAS.pos), defaultValues: setting.value });
  const save = useSaveSetting('pos');
  const errs = form.formState.errors;
  const submit = form.handleSubmit(async (value) => {
    setFormError(null);
    setSaved(false);
    try {
      await save.mutateAsync({ value, version: setting.version });
      setSaved(true);
    } catch (err) {
      applyApiError(err, form.setError, setFormError);
    }
  });
  return (
    <Card className="p-5">
      <form onSubmit={submit} className="space-y-4" noValidate>
        <h2 className="font-semibold">Kasir toko</h2>
        {formError ? <Alert>{formError}</Alert> : null}
        <fieldset disabled={readOnly} className="space-y-5">
          {POS_GROUPS.map((g) => (
            <div key={g.title} className="space-y-2">
              <h3 className="text-sm font-medium">{g.title}</h3>
              <p className="text-sm text-muted">{g.note}</p>
              <div className="grid gap-3 sm:grid-cols-3">
                {g.fields.map(([k, label]) => (
                  <Field key={k} label={label} htmlFor={`${uid}-${k}`} error={errs[k]?.message}>
                    <Input id={`${uid}-${k}`} inputMode="decimal" className="tabular text-right" {...form.register(k)} />
                  </Field>
                ))}
              </div>
            </div>
          ))}
          <div className="space-y-2">
            <h3 className="text-sm font-medium">Barcode barang timbang</h3>
            <p className="text-sm text-muted">Label EAN-13 dari timbangan: awalan + PLU (barcode produk) + berat/harga + check digit.</p>
            <div className="grid gap-3 sm:grid-cols-4">
              <Field label="Awalan" htmlFor={`${uid}-wp`} error={errs.weighedPrefix?.message}>
                <Input id={`${uid}-wp`} className="tabular text-right" {...form.register('weighedPrefix')} />
              </Field>
              <Field label="Digit PLU" htmlFor={`${uid}-wl`} error={errs.weighedPluLength?.message}>
                <Input id={`${uid}-wl`} type="number" min={4} max={6} className="tabular text-right" {...form.register('weighedPluLength')} />
              </Field>
              <Field label="Isi nilai" htmlFor={`${uid}-wv`}>
                <select id={`${uid}-wv`} className="h-10 w-full rounded-field border border-border bg-surface px-2 text-sm" {...form.register('weighedValue')}>
                  <option value="WEIGHT">Berat</option>
                  <option value="PRICE">Harga</option>
                </select>
              </Field>
              <Field label="Desimal berat" htmlFor={`${uid}-wd`} error={errs.weighedDecimals?.message}>
                <Input id={`${uid}-wd`} type="number" min={0} max={3} className="tabular text-right" {...form.register('weighedDecimals')} />
              </Field>
            </div>
          </div>
        </fieldset>
        <Footer setting={setting} readOnly={readOnly} submitting={form.formState.isSubmitting} saved={saved} />
      </form>
    </Card>
  );
}
