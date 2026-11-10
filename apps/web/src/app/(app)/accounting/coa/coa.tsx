'use client';

import { P, REPORT_GROUPS, type AccountDto, type MappingDto, type ReportGroup } from '@vantor/contracts';
import { useId, useState } from 'react';
import { Alert, Badge, Button, Field, Input } from '@/components/ui';
import { Dropdown } from '@/components/dropdown';
import { Modal, Notice, PageHeader, Panel, Tabs } from '@/components/kit';
import { useCan } from '@/features/auth/use-me';
import { useAction } from '@/features/admin/api';
import { accKeys, useAccounts, useMappings } from '@/features/accounting/api';
import { AccountSelect, groupLabel } from '@/features/accounting/ui';
import { api, ApiError } from '@/lib/api';

type Tab = 'coa' | 'mappings';

/** Chart of accounts & automatic-journal mappings (spec m4 C2). */
export function Coa() {
  const [tab, setTab] = useState<Tab>('coa');
  const [editing, setEditing] = useState<AccountDto | 'new' | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const canManage = useCan(P.coa.manage);
  const { data, isLoading, error } = useAccounts();
  const depth = (a: AccountDto): number => (a.parentId ? 1 + depth(data!.find((x) => x.id === a.parentId)!) : 0);
  return (
    <>
      <PageHeader title="Daftar akun" description="Bagan akun berjenjang (acuan SAK EP). Hanya akun rinci yang menerima jurnal; akun induk menjumlahkan." actions={canManage && tab === 'coa' ? <Button onClick={() => setEditing('new')}>+ Akun</Button> : null} />
      <Tabs<Tab> value={tab} onChange={setTab} tabs={[{ key: 'coa', label: 'Bagan akun' }, { key: 'mappings', label: 'Akun jurnal otomatis' }]} />
      {message ? <Notice>{message}</Notice> : null}
      {error ? <Alert>{error.message}</Alert> : null}
      {tab === 'mappings' ? (
        <Mappings canManage={canManage} accounts={data} onSaved={() => setMessage('Pemetaan disimpan.')} />
      ) : isLoading || !data ? (
        <p className="text-sm text-muted">Memuat…</p>
      ) : (
        <div className="overflow-x-auto rounded-tile bg-surface p-1.5">
          <table className="w-full text-sm">
            <thead className="text-left text-xs text-muted">
              <tr>
                <th className="rounded-l-xl bg-surface-2 px-3.5 py-2.5 font-medium">Kode & nama</th>
                <th className="bg-surface-2 px-3.5 py-2.5 font-medium">Kelompok laporan</th>
                <th className="rounded-r-xl bg-surface-2 px-3.5 py-2.5 font-medium">Keterangan</th>
              </tr>
            </thead>
            <tbody>
              {data.map((a) => (
                <tr key={a.id} className={`border-b border-border ${a.isActive ? '' : 'opacity-50'}`}>
                  <td className="px-3.5 py-2" style={{ paddingLeft: `${14 + depth(a) * 20}px` }}>
                    {canManage ? (
                      <button type="button" className={`hover:underline ${a.isPostable ? '' : 'font-semibold'}`} onClick={() => setEditing(a)}>
                        <span className="font-mono text-xs text-muted">{a.code}</span> {a.name}
                      </button>
                    ) : (
                      <span className={a.isPostable ? '' : 'font-semibold'}><span className="font-mono text-xs text-muted">{a.code}</span> {a.name}</span>
                    )}
                  </td>
                  <td className="px-3.5 py-2 text-xs text-muted">{groupLabel(a.reportGroup)}</td>
                  <td className="space-x-1 px-3.5 py-2">
                    {!a.isPostable ? <Badge tone="neutral" dot={false}>Induk</Badge> : null}
                    {a.used ? <Badge tone="info" dot={false}>Dipakai</Badge> : null}
                    {!a.isActive ? <Badge tone="neutral" dot={false}>Nonaktif</Badge> : null}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      <Modal open={!!editing} onClose={() => setEditing(null)} title={editing === 'new' ? 'Akun baru' : 'Ubah akun'}>
        {editing && data ? <AccountForm current={editing === 'new' ? null : editing} accounts={data} onDone={(msg) => { setEditing(null); setMessage(msg); }} /> : null}
      </Modal>
    </>
  );
}

function AccountForm({ current, accounts, onDone }: { current: AccountDto | null; accounts: AccountDto[]; onDone: (msg: string) => void }) {
  const uid = useId();
  const [f, setF] = useState({ code: current?.code ?? '', name: current?.name ?? '', reportGroup: (current?.reportGroup ?? 'OPEX') as ReportGroup, parentId: current?.parentId ?? '', isPostable: current?.isPostable ?? true, isActive: current?.isActive ?? true });
  const [err, setErr] = useState<string | null>(null);
  const save = useAction((body: object) => api<AccountDto>(current ? `/accounting/accounts/${current.id}` : '/accounting/accounts', { method: current ? 'PUT' : 'POST', body }), [accKeys.all]);
  const type = REPORT_GROUPS[f.reportGroup].type;
  const parents = accounts.filter((a) => !a.isPostable && a.id !== current?.id && REPORT_GROUPS[a.reportGroup].type === type);
  return (
    <div className="space-y-3">
      {err ? <Alert>{err}</Alert> : null}
      {current?.used ? <p className="text-xs text-muted">Akun sudah dipakai jurnal: jenis dan status rinci terkunci.</p> : null}
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="Kode" htmlFor={`${uid}-c`} hint="mis. 6-1900 atau 6-1300.01"><Input id={`${uid}-c`} value={f.code} disabled={!!current} onChange={(e) => setF({ ...f, code: e.target.value })} /></Field>
        <Field label="Nama" htmlFor={`${uid}-n`}><Input id={`${uid}-n`} value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} /></Field>
        <Field label="Kelompok laporan" htmlFor={`${uid}-g`}>
          <Dropdown id={`${uid}-g`} value={f.reportGroup} onChange={(v) => setF({ ...f, reportGroup: v as ReportGroup, parentId: '' })} options={Object.entries(REPORT_GROUPS).map(([value, g]) => ({ value, label: g.label }))} />
        </Field>
        <Field label="Induk" htmlFor={`${uid}-p`}>
          <Dropdown id={`${uid}-p`} value={f.parentId} onChange={(v) => setF({ ...f, parentId: v })} options={[{ value: '', label: '(tanpa induk)' }, ...parents.map((a) => ({ value: a.id, label: `${a.code} ${a.name}` }))]} />
        </Field>
      </div>
      <div className="flex flex-wrap gap-4 text-sm">
        <label className="flex items-center gap-2"><input type="checkbox" checked={f.isPostable} disabled={current?.used} onChange={(e) => setF({ ...f, isPostable: e.target.checked })} /> Akun rinci (menerima jurnal)</label>
        <label className="flex items-center gap-2"><input type="checkbox" checked={f.isActive} onChange={(e) => setF({ ...f, isActive: e.target.checked })} /> Aktif</label>
      </div>
      <Button
        disabled={save.isPending}
        onClick={async () => {
          setErr(null);
          try {
            const a = await save.mutateAsync(f);
            onDone(`${a.code} ${a.name} disimpan.`);
          } catch (e) {
            setErr(e instanceof ApiError ? e.message : 'Gagal menyimpan');
          }
        }}
      >
        Simpan
      </Button>
    </div>
  );
}

function Mappings({ canManage, accounts, onSaved }: { canManage: boolean; accounts: AccountDto[] | undefined; onSaved: () => void }) {
  const { data } = useMappings();
  const [draft, setDraft] = useState<Record<string, string>>({});
  const [err, setErr] = useState<string | null>(null);
  const save = useAction((body: object) => api<MappingDto[]>('/accounting/mappings', { method: 'PUT', body }), [accKeys.all]);
  const value = (m: MappingDto) => draft[m.key] ?? m.account?.id ?? '';
  return (
    <Panel title="Akun jurnal otomatis" subtitle="Akun yang dipakai mesin posting untuk jurnal dari penerimaan barang, tagihan, retur, stok, dan pembayaran">
      {err ? <Alert>{err}</Alert> : null}
      <ul className="divide-y divide-border">
        {(data ?? []).map((m) => (
          <li key={m.key} className="grid items-center gap-2 py-2 sm:grid-cols-[1fr_2fr]">
            <span className="text-sm">{m.label}<span className="block font-mono text-xs text-muted">{m.key}</span></span>
            {canManage ? <AccountSelect label={m.label} value={value(m)} onChange={(v) => setDraft({ ...draft, [m.key]: v })} accounts={accounts} /> : <span className="text-sm">{m.account ? `${m.account.code} ${m.account.name}` : <Badge tone="danger">Belum diisi</Badge>}</span>}
          </li>
        ))}
      </ul>
      {canManage ? (
        <div>
          <Button
            disabled={save.isPending || Object.keys(draft).length === 0}
            onClick={async () => {
              setErr(null);
              try {
                await save.mutateAsync({ mappings: Object.entries(draft).map(([key, accountId]) => ({ key, accountId })) });
                setDraft({});
                onSaved();
              } catch (e) {
                setErr(e instanceof ApiError ? e.message : 'Gagal menyimpan');
              }
            }}
          >
            Simpan pemetaan
          </Button>
        </div>
      ) : null}
    </Panel>
  );
}
