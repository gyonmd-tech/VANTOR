'use client';

import clsx from 'clsx';
import { useMemo, useState, type ReactNode } from 'react';
import { RELIGION_LABEL, ATTENDANCE_METHODS, EMPLOYMENT_TYPES, LEDGER_KINDS, REQUEST_KINDS, sensitiveAccess, type HrDayStatus } from '@vantor/contracts';
import { Badge } from '@/components/ui';
import { useAttendanceRange, useCreateAccount, useEmployee, useHrLookups, useHrRequests, useLeaveLedger, useReveal, useViewerRole } from '../../data';
import { avatarColor, dayName, daysBetween, fmtDate, initialsOf, monthName, tenureLabel } from '../../format';
import { DayStatusPill, RequestStatusPill, SidePanel, TabStrip } from '../../ui';
import { IconAlertCircle, IconCheck, IconChevronRight, IconClose, IconLock } from '@/components/icons';

type Tab = 'ringkasan' | 'diri' | 'pekerjaan' | 'dokumen' | 'kehadiran' | 'riwayat';
const TABS: { key: Tab; label: string }[] = [
  { key: 'ringkasan', label: 'Ringkasan' },
  { key: 'diri', label: 'Data diri' },
  { key: 'pekerjaan', label: 'Pekerjaan' },
  { key: 'dokumen', label: 'Kontrak & dokumen' },
  { key: 'kehadiran', label: 'Kehadiran' },
  { key: 'riwayat', label: 'Riwayat' },
];

const HEAT: Partial<Record<HrDayStatus, string>> = {
  HADIR: '#1A8147',
  BERLANGSUNG: '#1A8147',
  PULANG_CEPAT: '#F2B93B',
  TERLAMBAT: '#F2B93B',
  LUPA_PULANG: '#D93A3A',
  ALPA: '#D93A3A',
  BELUM_ABSEN: '#D93A3A',
  CUTI: '#2F6FE4',
  SAKIT: '#2F6FE4',
  IZIN: '#2F6FE4',
};

export function EmployeePanel({ id, position, onPrev, onNext, onClose, onAction }: { id: string; position: string; onPrev?: () => void; onNext?: () => void; onClose: () => void; onAction: (m: string) => void }) {
  const [tab, setTab] = useState<Tab>('ringkasan');
  const account = useCreateAccount();
  const lookups = useHrLookups();
  const today = lookups.data?.today ?? '';
  const emp = useEmployee(id);
  const monthStart = today ? `${today.slice(0, 7)}-01` : '';
  const monthEnd = today ? endOfMonth(today) : '';
  const days = useAttendanceRange(monthStart, monthEnd, id);
  const ledger = useLeaveLedger(id);
  const reqs = useHrRequests({ employeeId: id });
  const e = emp.data;

  const counts = useMemo(() => {
    const d = days.data ?? [];
    return { hadir: d.filter((x) => ['HADIR', 'BERLANGSUNG', 'TERLAMBAT', 'PULANG_CEPAT'].includes(x.status)).length, telat: d.filter((x) => x.lateMinutes > 0).length, alpa: d.filter((x) => x.status === 'ALPA').length };
  }, [days.data]);

  const todayDay = days.data?.find((d) => d.date === today);
  const near = e?.contract && e.contract.end >= today && daysBetween(today, e.contract.end) <= 30;

  const header = (
    <div className="flex flex-col gap-2.5 bg-hr-soft px-[18px] pt-4 pb-3">
      <div className="flex items-center gap-1.5">
        <span className="mr-auto text-xs text-muted">{position}</span>
        <IconBtn label="Sebelumnya" onClick={onPrev}>
          <IconChevronRight size={16} className="rotate-180" />
        </IconBtn>
        <IconBtn label="Berikutnya" onClick={onNext}>
          <IconChevronRight size={16} />
        </IconBtn>
        <IconBtn label="Tutup panel" onClick={onClose} dark>
          <IconClose size={16} />
        </IconBtn>
      </div>
      {e ? (
        <>
          <div className="flex items-center gap-3">
            <span aria-hidden className="flex h-[60px] w-[60px] shrink-0 items-center justify-center rounded-full border-[3px] border-surface text-xl font-semibold" style={{ background: avatarColor(e.name) }}>
              {initialsOf(e.name)}
            </span>
            <div className="min-w-0">
              <h2 className="truncate text-lg font-semibold" data-testid="panel-name">
                {e.name}
              </h2>
              <p className="truncate text-[13px] text-muted">
                {e.positionName} · {e.departmentName} · Level {e.level}
              </p>
              <div className="mt-1.5 flex flex-wrap gap-1.5">
                {todayDay ? <DayStatusPill status={todayDay.status} lateMinutes={todayDay.lateMinutes} /> : null}
                {e.contract ? <Badge tone={near ? 'danger' : 'warning'} dot={false}>{`PKWT ke-${e.contract.no} · habis ${fmtDate(e.contract.end, { short: true, today })}`}</Badge> : <Badge dot={false}>{EMPLOYMENT_TYPES[e.employmentType]}</Badge>}
              </div>
            </div>
          </div>
          <div className="flex gap-1.5">
            {e.contract ? (
              <button type="button" onClick={() => onAction(`Perpanjang kontrak ${e.name} — formulirnya menyusul.`)} className="h-[34px] flex-1 rounded-full bg-primary text-[13px] font-semibold text-primary-foreground transition hover:-translate-y-px hover:shadow-card">
                Perpanjang kontrak
              </button>
            ) : (
              <button type="button" onClick={() => onAction(`Ubah data ${e.name} — formulirnya menyusul.`)} className="h-[34px] flex-1 rounded-full bg-primary text-[13px] font-semibold text-primary-foreground transition hover:-translate-y-px hover:shadow-card">
                Ubah data
              </button>
            )}
            <button type="button" onClick={() => onAction(`Mutasi ${e.name} — formulirnya menyusul.`)} className="h-[34px] rounded-full bg-surface px-3 text-[13px] transition hover:-translate-y-px hover:shadow-card">
              Mutasi
            </button>
            {!e.hasAccount ? (
              <button type="button" disabled={account.isPending} onClick={() => account.mutate({ employeeId: e.id, username: usernameFor(e.name) })} className="h-[34px] rounded-full bg-surface px-3 text-[13px] disabled:opacity-50">
                Buatkan akun
              </button>
            ) : null}
          </div>
          {account.data ? (
            <p role="status" className="mt-2 rounded-xl bg-success-soft px-3 py-2 text-[12.5px] leading-[18px] text-success" data-testid="account-created">
              Akun dibuat: <b className="font-mono">{account.data.username}</b>
              {account.data.temporaryPassword ? (
                <>
                  {' '}
                  · kata sandi sementara <b className="font-mono">{account.data.temporaryPassword}</b>. Berikan ke {e.name.split(' ')[0]}; kata sandi ini hanya tampil sekali.
                </>
              ) : null}
            </p>
          ) : null}
          {account.error ? (
            <p role="alert" className="mt-2 rounded-xl bg-danger-soft px-3 py-2 text-[12.5px] text-danger">
              {(account.error as Error).message}
            </p>
          ) : null}
        </>
      ) : (
        <p className="py-6 text-sm text-muted">Memuat…</p>
      )}
    </div>
  );

  const tabs = <TabStrip<Tab> label="Bagian data karyawan" className="py-2" value={tab} onChange={setTab} tabs={TABS.map((t) => ({ key: t.key, label: t.label }))} />;

  return (
    <>
      <div aria-hidden className="fixed inset-0 z-30 bg-primary/30 xl:hidden" onClick={onClose} />
      <SidePanel label="Data karyawan" header={header} tabs={tabs} className="fixed inset-y-3 right-3 z-40 w-[min(420px,calc(100vw-1.5rem))] xl:static xl:z-auto xl:w-[400px] xl:shrink-0">
        {!e ? null : tab === 'ringkasan' ? (
          <div className="flex flex-col gap-4">
            <dl className="grid grid-cols-[118px_1fr] gap-x-2.5 gap-y-1.5 text-[13px]">
              <Dt>NIK karyawan</Dt>
              <dd className="font-mono text-xs">{e.code}</dd>
              <Dt>Atasan</Dt>
              <dd>{e.supervisorName ?? '—'}</dd>
              <Dt>Cabang · absen</Dt>
              <dd>
                {e.branchCode} · {e.methods.map((m) => ATTENDANCE_METHODS[m]).join(' & ')}
              </dd>
              <Dt>Masuk · masa kerja</Dt>
              <dd>
                {fmtDate(e.joinDate)} · {tenureLabel(e.tenureMonths)}
              </dd>
              <Dt>NIK (KTP)</Dt>
              <dd>
                <Sensitive employeeId={e.id} kind="NIK" value={e.sensitive.nik} />
              </dd>
              <Dt>Rekening · PTKP</Dt>
              <dd>
                <Sensitive employeeId={e.id} kind="REKENING" value={`${e.sensitive.bankName} ${e.sensitive.bankAccount}`} /> · {e.sensitive.ptkp}
              </dd>
            </dl>
            <div>
              <div className="mb-1.5 flex justify-between text-[13px]">
                <span className="font-semibold">Kehadiran {today ? monthName(Number(today.slice(5, 7))) : ''}</span>
                <span className="text-xs text-muted">
                  {counts.hadir} hadir · {counts.telat} telat · {counts.alpa} alpa
                </span>
              </div>
              <Heatmap days={days.data ?? []} today={today} />
            </div>
            <div>
              <p className="mb-1.5 text-[13px] font-semibold">Saldo cuti tahunan</p>
              {ledger.data && ledger.data.entries.length ? (
                <div className="flex items-center gap-2.5 text-[13px]">
                  <span className="h-2 flex-1 overflow-hidden rounded-full bg-surface-2">
                    <span className="block h-2 rounded-full bg-accent-hover" style={{ width: `${Math.min(100, (ledger.data.balance / 12) * 100)}%` }} />
                  </span>
                  <span className="w-28 text-right font-semibold">
                    {ledger.data.balance} hari{ledger.data.pending ? <span className="font-normal text-muted"> ({ledger.data.afterPending} jika disetujui)</span> : null}
                  </span>
                </div>
              ) : (
                <p className="text-xs text-muted">Belum berhak cuti tahunan (masa kerja &lt; 12 bulan).</p>
              )}
            </div>
            <Docs e={e} today={today} />
            <div>
              <p className="mb-1.5 text-[13px] font-semibold">Aktivitas terakhir</p>
              <ul className="flex flex-col gap-1.5 border-l-2 border-surface-2 pl-2.5 text-xs">
                {(reqs.data ?? [])
                  .slice(-4)
                  .reverse()
                  .map((r) => (
                    <li key={r.id}>
                      <span className="font-medium">{REQUEST_KINDS[r.kind]}</span> <RequestStatusPill status={r.status} /> <span className="text-muted">· {fmtDate(r.createdAt.slice(0, 10), { short: true, today })}</span>
                    </li>
                  ))}
                {!reqs.data?.length ? <li className="text-muted">Belum ada pengajuan.</li> : null}
              </ul>
            </div>
          </div>
        ) : tab === 'diri' ? (
          <Rows rows={[['Nama lengkap', e.name], ['Jenis kelamin', e.gender === 'L' ? 'Laki-laki' : 'Perempuan'], ['Tanggal lahir', fmtDate(e.birthDate)], ['No. HP', e.phone], ['Email', e.email ?? '—'], ['Alamat', <Sensitive key="a" employeeId={e.id} kind="ALAMAT" value={e.sensitive.address} />], ['NIK (KTP)', <Sensitive key="n" employeeId={e.id} kind="NIK" value={e.sensitive.nik} />], ['NPWP', e.sensitive.npwp ?? 'belum ada'], ['PTKP', e.sensitive.ptkp], ['Agama', e.religion ? RELIGION_LABEL[e.religion] : 'belum diisi'], ...custom(e, lookups.data?.customFields ?? [], 'DIRI')]} />
        ) : tab === 'pekerjaan' ? (
          <Rows rows={[['Departemen', e.departmentName], ['Jabatan · level', `${e.positionName} · ${e.level}`], ['Cabang', e.branchCode], ['Atasan langsung', e.supervisorName ?? '—'], ['Status', EMPLOYMENT_TYPES[e.employmentType]], ['Tanggal masuk', fmtDate(e.joinDate)], ['Cara absen', e.methods.map((m) => ATTENDANCE_METHODS[m]).join(' & ')], ['ID di mesin', e.machinePin ?? '—'], ['Akun Vantor', e.hasAccount ? 'Sudah punya' : 'Belum'], ...custom(e, lookups.data?.customFields ?? [], 'PEKERJAAN')]} />
        ) : tab === 'dokumen' ? (
          <div className="flex flex-col gap-4">
            {e.contract ? (
              <div className="rounded-card bg-background p-3.5">
                <p className="text-[13px] font-semibold">Kontrak PKWT ke-{e.contract.no}</p>
                <p className="text-xs text-muted">
                  {fmtDate(e.contract.start)} – {fmtDate(e.contract.end)}
                </p>
                <div className="mt-2 h-2 overflow-hidden rounded-full bg-surface-2">
                  <div className={clsx('h-2 rounded-full', near ? 'bg-danger' : 'bg-accent-hover')} style={{ width: `${Math.min(100, Math.max(0, (daysBetween(e.contract.start, today) / Math.max(1, daysBetween(e.contract.start, e.contract.end))) * 100))}%` }} />
                </div>
                <p className={clsx('mt-1.5 text-xs', near ? 'font-semibold text-danger' : 'text-muted')}>{e.contract.end >= today ? `sisa ${daysBetween(today, e.contract.end)} hari` : 'sudah berakhir'}</p>
              </div>
            ) : (
              <p className="text-[13px] text-muted">{e.probationEnd && e.probationEnd >= today ? `Karyawan tetap · masa percobaan sampai ${fmtDate(e.probationEnd)}.` : 'Karyawan tetap — tidak ada tanggal kontrak.'}</p>
            )}
            <Docs e={e} today={today} />
          </div>
        ) : tab === 'kehadiran' ? (
          <div className="flex flex-col gap-3">
            <Heatmap days={days.data ?? []} today={today} />
            <ul className="flex flex-col">
              {(days.data ?? [])
                .filter((d) => d.date <= today && d.status !== 'LIBUR')
                .slice(-10)
                .reverse()
                .map((d) => (
                  <li key={d.date} className="flex items-center gap-3 border-b border-surface-2 py-1.5 text-[13px]">
                    <span className="w-16 text-xs text-muted">
                      {dayName((new Date(`${d.date}T00:00:00Z`).getUTCDay() + 6) % 7)} {Number(d.date.slice(8))}
                    </span>
                    <span className="tabular flex-1 font-mono text-xs">
                      {d.inAt ? d.inAt.slice(11, 16).replace(':', '.') : '—'} → {d.outAt ? d.outAt.slice(11, 16).replace(':', '.') : '—'}
                    </span>
                    <DayStatusPill status={d.status} lateMinutes={d.lateMinutes} />
                  </li>
                ))}
            </ul>
          </div>
        ) : (
          <div className="flex flex-col gap-4">
            <div>
              <p className="mb-1 text-[11px] font-semibold text-muted">BUKU SALDO CUTI TAHUNAN</p>
              <ul>
                {(ledger.data?.entries ?? []).map((l) => (
                  <li key={l.id} className="flex items-start gap-2.5 border-t border-surface-2 py-1.5 text-[12.5px]">
                    <span className="min-w-0 flex-1">
                      <span className="block font-medium">{l.note}</span>
                      <span className="block text-[11px] text-muted">
                        {LEDGER_KINDS[l.kind]} · {fmtDate(l.date, { short: true, today })} · {l.by}
                      </span>
                    </span>
                    <span className={clsx('tabular font-bold', l.amount > 0 ? 'text-success' : l.kind === 'EXPIRE' ? 'text-danger' : '')}>
                      {l.amount > 0 ? '+' : '−'}
                      {Math.abs(l.amount)}
                    </span>
                  </li>
                ))}
                {!ledger.data?.entries.length ? <li className="text-xs text-muted">Belum ada catatan.</li> : null}
              </ul>
            </div>
            <div>
              <p className="mb-1 text-[11px] font-semibold text-muted">PENGAJUAN</p>
              <ul>
                {(reqs.data ?? []).map((r) => (
                  <li key={r.id} className="flex items-center gap-2 border-t border-surface-2 py-1.5 text-[12.5px]">
                    <span className="flex-1">{REQUEST_KINDS[r.kind]}</span>
                    <span className="text-[11px] text-muted">{fmtDate(r.createdAt.slice(0, 10), { short: true, today })}</span>
                    <RequestStatusPill status={r.status} />
                  </li>
                ))}
              </ul>
            </div>
          </div>
        )}
      </SidePanel>
    </>
  );
}

function IconBtn({ label, onClick, dark, children }: { label: string; onClick?: () => void; dark?: boolean; children: ReactNode }) {
  return (
    <button type="button" aria-label={label} disabled={!onClick} onClick={onClick} className={clsx('flex h-[30px] w-[30px] items-center justify-center rounded-full transition hover:brightness-95 disabled:opacity-35', dark ? 'bg-primary text-primary-foreground' : 'bg-surface')}>
      {children}
    </button>
  );
}

const Dt = ({ children }: { children: string }) => <dt className="text-muted">{children}</dt>;

function Rows({ rows }: { rows: [string, React.ReactNode][] }) {
  return (
    <dl className="-mx-2 flex flex-col text-[13px]">
      {rows.map(([k, v]) => (
        <div key={k} className="grid grid-cols-[130px_1fr] gap-x-2.5 rounded-lg px-2 py-1.5 transition-colors duration-150 hover:bg-background">
          <Dt>{k}</Dt>
          <dd className="min-w-0 break-words">{v}</dd>
        </div>
      ))}
    </dl>
  );
}

function custom(e: { custom: Record<string, string | number | boolean | null>; positionId: string }, fields: { key: string; label: string; section: 'DIRI' | 'PEKERJAAN'; archived: boolean; positionIds: string[]; sensitive: boolean; type: string }[], section: 'DIRI' | 'PEKERJAAN'): [string, React.ReactNode][] {
  return fields
    .filter((f) => f.section === section && !f.archived && f.type !== 'DOC' && (!f.positionIds.length || f.positionIds.includes(e.positionId)))
    .map((f) => {
      const v = e.custom[f.key];
      return [
        f.label,
        f.sensitive ? (
          '•••• tersamar'
        ) : v === null || v === undefined ? (
          <span key={f.key} className="text-muted">
            belum diisi
          </span>
        ) : typeof v === 'boolean' ? (
          v ? (
            'Ya'
          ) : (
            'Tidak'
          )
        ) : (
          String(v)
        ),
      ];
    });
}

function Docs({ e, today }: { e: { contract: { end: string; no: number } | null; positionName: string; sensitive: { npwp: string | null } }; today: string }) {
  const items: { name: string; state: 'ok' | 'warn' | 'bad'; note: string }[] = [
    { name: e.sensitive.npwp ? 'KTP · NPWP · KK' : 'KTP · KK', state: e.sensitive.npwp ? 'ok' : 'warn', note: e.sensitive.npwp ? 'lengkap' : 'NPWP belum ada' },
    ...(e.contract ? [{ name: `Kontrak PKWT #${e.contract.no}`, state: (daysBetween(today, e.contract.end) <= 30 ? 'warn' : 'ok') as 'warn' | 'ok', note: `habis ${fmtDate(e.contract.end, { short: true, today })}` }] : []),
    ...(['Kasir', 'Pramuniaga'].includes(e.positionName) ? [{ name: 'Kartu sehat (penjamah pangan)', state: 'bad' as const, note: 'kedaluwarsa' }] : []),
    ...(e.positionName === 'Sopir' ? [{ name: 'SIM B1 Umum', state: 'ok' as const, note: 'berlaku' }] : []),
  ];
  const mark = { ok: [<IconCheck key="ok" size={14} />, 'text-success'], warn: [<IconAlertCircle key="w" size={14} />, 'text-warning'], bad: [<IconClose key="b" size={14} />, 'text-danger'] } as const;
  return (
    <div>
      <p className="mb-1.5 text-[13px] font-semibold">Dokumen</p>
      <ul className="flex flex-col gap-1.5 text-[13px]">
        {items.map((d) => (
          <li key={d.name} className="flex items-center gap-2">
            <span aria-hidden className={clsx('flex w-4 justify-center', mark[d.state][1])}>
              {mark[d.state][0]}
            </span>
            <span className="flex-1">{d.name}</span>
            <span className={clsx('text-xs', d.state === 'ok' ? 'text-muted' : `font-semibold ${mark[d.state][1]}`)}>{d.note}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}

function Heatmap({ days, today }: { days: { date: string; status: HrDayStatus }[]; today: string }) {
  return (
    <div>
      <div className="grid grid-cols-[repeat(16,minmax(0,1fr))] gap-[3px]">
        {days.map((d) => (
          <span key={d.date} title={`${Number(d.date.slice(8))} · ${d.status.toLowerCase().replace('_', ' ')}`} className={clsx('h-3.5 rounded-[3px]', d.date === today && 'ring-2 ring-primary ring-offset-1')} style={{ background: d.date > today ? 'var(--color-background)' : (HEAT[d.status] ?? 'var(--color-surface-2)') }} />
        ))}
      </div>
      <div className="mt-1.5 flex flex-wrap gap-2.5 text-[11px] text-muted">
        {[
          ['#1A8147', 'hadir'],
          ['#F2B93B', 'telat'],
          ['#D93A3A', 'alpa / lupa'],
          ['#2F6FE4', 'cuti'],
          ['var(--color-surface-2)', 'libur'],
        ].map(([c, l]) => (
          <span key={l} className="flex items-center gap-1">
            <span aria-hidden className="h-2 w-2 rounded-sm" style={{ background: c }} />
            {l}
          </span>
        ))}
      </div>
    </div>
  );
}

/** A masked value with an "open" control when the viewer's role allows it (HR-R01; logged). */
function Sensitive({ employeeId, kind, value }: { employeeId: string; kind: 'NIK' | 'REKENING' | 'ALAMAT'; value: string }) {
  const role = useViewerRole();
  const reveal = useReveal();
  const [shown, setShown] = useState<string | null>(null);
  const [asking, setAsking] = useState(false);
  const [reason, setReason] = useState('');
  const access = sensitiveAccess(role.data ?? 'MANAJER_HRD', kind === 'REKENING' ? 'REKENING' : 'NIK');
  const masked = value.includes('•') || value.includes('(disamarkan)');
  if (!masked || shown) return <span className="font-mono text-xs">{shown ?? value}</span>;
  if (access === 'MASKED')
    return (
      <span className="flex flex-wrap items-center gap-1.5">
        <span className="font-mono text-xs">{value}</span>
        <span className="flex items-center gap-1 text-[11px] text-muted">
          <IconLock size={12} /> hanya Manajer HRD
        </span>
      </span>
    );
  return (
    <span className="flex flex-col gap-1">
      <span className="flex flex-wrap items-center gap-1.5">
        <span className="font-mono text-xs">{value}</span>
        <button type="button" onClick={() => (access === 'OPEN' ? reveal.mutate({ employeeId, kind, reason: '' }, { onSuccess: setShown }) : setAsking(true))} className="text-[11px] font-semibold underline">
          Buka
        </button>
      </span>
      {asking ? (
        <form
          className="flex gap-1"
          onSubmit={(ev) => {
            ev.preventDefault();
            reveal.mutate({ employeeId, kind, reason }, { onSuccess: (v) => (setShown(v), setAsking(false)) });
          }}
        >
          <input autoFocus aria-label="Alasan membuka" placeholder="Alasan (tercatat di log)" value={reason} onChange={(ev) => setReason(ev.target.value)} className="h-7 min-w-0 flex-1 rounded-md border border-border bg-surface px-2 text-xs" />
          <button type="submit" className="h-7 rounded-full bg-primary px-2.5 text-[11px] font-semibold text-primary-foreground">
            Buka
          </button>
        </form>
      ) : null}
      {reveal.error ? <span className="text-[11px] text-danger">{(reveal.error as Error).message}</span> : null}
    </span>
  );
}

function endOfMonth(iso: string): string {
  const y = Number(iso.slice(0, 4));
  const m = Number(iso.slice(5, 7));
  const last = new Date(Date.UTC(y, m, 0)).getUTCDate();
  return `${iso.slice(0, 7)}-${String(last).padStart(2, '0')}`;
}

/** A username suggestion from a name: "Dewi Santika" → "dewi.santika". */
function usernameFor(name: string): string {
  const parts = name
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[^a-z\s]/g, '')
    .trim()
    .split(/\s+/);
  return (parts.length > 1 ? `${parts[0]}.${parts[parts.length - 1]}` : (parts[0] ?? 'karyawan')).slice(0, 60);
}
