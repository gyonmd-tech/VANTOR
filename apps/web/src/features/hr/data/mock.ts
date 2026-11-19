import {
  addDays,
  approvalSteps,
  computeAttendanceDay,
  DEFAULT_APPROVAL_RULE,
  shiftWindow,
  correctionRequestSchema,
  decisionSchema,
  employeeDraftSchema,
  distanceMeters,
  fmtHm,
  hm,
  leaveBalance,
  leaveDays,
  leaveRequestSchema,
  maskNik,
  maskPhone,
  maskTail,
  overtimeRequestSchema,
  sensitiveAccess,
  swapRequestSchema,
  type AttendanceDayDto,
  type AttendanceEventDto,
  type HrEmployeeDto,
  type HrRole,
  type HrRequestDto,
} from '@vantor/contracts';
import { buildFixtures, MOCK_ME_NAME, type HrFixtures } from '../mock/fixtures';
import type { AbsensiData, AccessResolution, AgendaItem, HrNotification, AttendancePoint, EmployeeRow, HrSettings, MonthRow, PeriodState, ScheduleDraft, HrdData, LeaveBalanceView, HrRequestFilter, HrRequestRow, TapResult } from './types';

/**
 * Sample-data implementation of both data layers (ADR-039). State lives in memory for the tab:
 * submitting, approving and tapping change it, a reload starts over. Nothing is sent to the API.
 */

const pad = (n: number) => String(n).padStart(2, '0');
export const localToday = (d = new Date()) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const nowMinute = () => {
  const d = new Date();
  return d.getHours() * 60 + d.getMinutes();
};
const later = <T,>(v: T, ms = 60): Promise<T> => new Promise((res) => setTimeout(() => res(structuredClone(v)), ms));

class HrMockStore {
  readonly f: HrFixtures;
  viewerRole: HrRole = 'MANAJER_HRD';
  faceTries = 0;
  draft: ScheduleDraft = { changes: [], publishedAt: null };
  periods = new Map<string, PeriodState>();
  settings: HrSettings = {
    attendance: { graceMinutes: 5, faceMin: 80, requirePhoto: true, allowOutside: true, offlineMaxHours: 24, photoRetentionDays: 90, earliestMinutes: 60 },
    overtime: { maxPerDay: 4, maxPerWeek: 18, minCounted: 30, requireRequest: true },
    approval: { ...DEFAULT_APPROVAL_RULE },
  };
  resolutions: AccessResolution[] = [];

  periodOf(month: string): PeriodState {
    let p = this.periods.get(month);
    if (!p) {
      const ids = [...new Set(this.f.employees.map((e) => e.supervisorId).filter(Boolean) as string[])];
      const leads = ids.map((id, i) => {
        const e = this.emp(id);
        const unit = this.f.departments.find((d) => d.id === e.departmentId)!.name;
        return { id, name: e.name, team: `${unit} · ${this.f.branches.find((b) => b.id === e.branchId)!.code}`, checked: i % 2 === 0 };
      });
      p = { month, closed: false, closedAt: null, leads, confirmedAbsent: [] };
      this.periods.set(month, p);
    }
    return p;
  }
  private seq = 1;

  constructor(today: string) {
    this.f = buildFixtures(today);
  }

  get today() {
    return this.f.today;
  }
  emp(id: string): HrEmployeeDto {
    const e = this.f.employees.find((x) => x.id === id);
    if (!e) throw new Error('Karyawan tidak ditemukan');
    return e;
  }
  byName(name: string) {
    return this.f.employees.find((e) => e.name === name)!;
  }
  // Indexes (rebuilt when rows are added; rows themselves are read live, so in-place edits show).
  private schedIdx: { n: number; map: Map<string, { shiftId: string | null }> } = { n: -1, map: new Map() };
  private evIdx: { n: number; map: Map<string, AttendanceEventDto[]> } = { n: -1, map: new Map() };
  private schedRow(employeeId: string, date: string) {
    if (this.schedIdx.n !== this.f.schedule.length) this.schedIdx = { n: this.f.schedule.length, map: new Map(this.f.schedule.map((r) => [`${r.employeeId}|${r.date}`, r])) };
    return this.schedIdx.map.get(`${employeeId}|${date}`);
  }
  private eventsOf(employeeId: string): AttendanceEventDto[] {
    if (this.evIdx.n !== this.f.events.length) {
      const map = new Map<string, AttendanceEventDto[]>();
      for (const ev of this.f.events) {
        const l = map.get(ev.employeeId);
        if (l) l.push(ev);
        else map.set(ev.employeeId, [ev]);
      }
      this.evIdx = { n: this.f.events.length, map };
    }
    return this.evIdx.map.get(employeeId) ?? [];
  }
  shiftOf(employeeId: string, date: string) {
    const id = this.schedRow(employeeId, date)?.shiftId ?? null;
    return id ? (this.f.shifts.find((s) => s.id === id) ?? null) : null;
  }

  /**
   * Taps belonging to a schedule date. A clock-out in the early morning belongs to the day before
   * when that day's shift ended late (night shift until 09.00, an evening shift with overtime past
   * midnight until 06.00) — "carry-over" taps.
   */
  private carryCutoff(employeeId: string, date: string): number {
    const sh = this.shiftOf(employeeId, date);
    if (!sh || shiftWindow(sh).end < 21 * 60) return 0;
    return sh.code === 'N' ? 9 * 60 : 6 * 60;
  }
  eventsFor(employeeId: string, date: string): { kind: 'IN' | 'OUT'; minute: number; ev: AttendanceEventDto }[] {
    const next = addDays(date, 1);
    const cutPrev = this.carryCutoff(employeeId, addDays(date, -1));
    const cutToday = this.carryCutoff(employeeId, date);
    const out: { kind: 'IN' | 'OUT'; minute: number; ev: AttendanceEventDto }[] = [];
    for (const ev of this.eventsOf(employeeId)) {
      const d = ev.at.slice(0, 10);
      const m = hm(ev.at.slice(11, 16));
      if (d === date && !(ev.kind === 'OUT' && m < cutPrev)) out.push({ kind: ev.kind, minute: m, ev });
      else if (d === next && ev.kind === 'OUT' && m < cutToday) out.push({ kind: ev.kind, minute: m + 1440, ev });
    }
    return out;
  }

  leaveOn(employeeId: string, date: string): 'CUTI' | 'SAKIT' | 'IZIN' | null {
    const q = this.f.requests.find((r) => r.employeeId === employeeId && r.status === 'DISETUJUI' && r.leave && r.leave.from <= date && r.leave.to >= date);
    if (!q?.leave) return null;
    return q.leave.leaveTypeId === 'lt-sakit' ? 'SAKIT' : ['lt-tahunan', 'lt-bersama'].includes(q.leave.leaveTypeId) ? 'CUTI' : 'IZIN';
  }

  day(employeeId: string, date: string): AttendanceDayDto {
    const shift = this.shiftOf(employeeId, date);
    const evs = this.eventsFor(employeeId, date);
    const holiday = this.f.holidays.some((h) => h.date === date);
    const r = computeAttendanceDay({ shift, events: evs, leave: this.leaveOn(employeeId, date), holiday, now: date === this.today ? nowMinute() : date > this.today ? -1 : undefined, graceMinutes: this.settings.attendance.graceMinutes });
    const at = (m: number | null) => (m === null ? null : `${addDays(date, Math.floor(m / 1440))}T${fmtHm(m).replace('.', ':')}:00+07:00`);
    return { employeeId, date, shiftId: shift?.id ?? null, status: r.status, inAt: at(r.inMinute), outAt: at(r.outMinute), lateMinutes: r.lateMinutes, earlyMinutes: r.earlyMinutes, workedMinutes: r.workedMinutes, overtimeMinutes: r.overtimeMinutes };
  }

  masked(e: HrEmployeeDto, role: HrRole): HrEmployeeDto {
    const s = e.sensitive;
    const open = (k: Parameters<typeof sensitiveAccess>[1]) => sensitiveAccess(role, k) === 'OPEN';
    return {
      ...e,
      phone: role === 'KARYAWAN' || role === 'MANAJER_HRD' || role === 'STAF_HRD' ? e.phone : maskPhone(e.phone),
      sensitive: {
        nik: open('NIK') ? s.nik : maskNik(s.nik),
        npwp: s.npwp ? (open('NIK') ? s.npwp : maskTail(s.npwp)) : null,
        bankName: s.bankName,
        bankAccount: open('REKENING') ? s.bankAccount : maskTail(s.bankAccount),
        address: open('NIK') ? s.address : `${s.address.split(',').pop()?.trim() ?? ''} (disamarkan)`,
        ptkp: s.ptkp,
      },
    };
  }

  row(e: HrEmployeeDto, role: HrRole): EmployeeRow {
    const pos = this.f.positions.find((p) => p.id === e.positionId)!;
    const monthStart = `${this.today.slice(0, 7)}-01`;
    let sched = 0;
    let came = 0;
    for (let d = monthStart; d <= this.today; d = addDays(d, 1)) {
      const day = this.day(e.id, d);
      if (['LIBUR', 'CUTI', 'SAKIT', 'IZIN', 'BELUM_MULAI'].includes(day.status)) continue;
      sched++;
      if (!['ALPA', 'BELUM_ABSEN'].includes(day.status)) came++;
    }
    const lb = this.balance(e.id, 'lt-tahunan');
    const months = Math.max(0, Math.floor((Date.parse(this.today) - Date.parse(e.joinDate)) / (30.44 * 86_400_000)));
    return {
      ...this.masked(e, role),
      positionName: pos.name,
      level: pos.level,
      departmentName: this.f.departments.find((d) => d.id === e.departmentId)!.name,
      branchCode: this.f.branches.find((b) => b.id === e.branchId)!.code,
      supervisorName: e.supervisorId ? this.emp(e.supervisorId).name : null,
      tenureMonths: months,
      attendancePct: sched ? Math.round((came / sched) * 100) : null,
      annualLeft: lb.entries.length ? lb.balance : null,
      hasAccount: !!e.userId,
    };
  }

  balance(employeeId: string, leaveTypeId = 'lt-tahunan'): LeaveBalanceView {
    const entries = this.f.ledger.filter((l) => l.employeeId === employeeId && l.leaveTypeId === leaveTypeId).sort((a, b) => a.date.localeCompare(b.date));
    return { entries, ...leaveBalance(entries, this.today) };
  }

  reqRow(q: HrRequestDto): HrRequestRow {
    const e = this.emp(q.employeeId);
    const pos = this.f.positions.find((p) => p.id === e.positionId)!;
    return { ...q, employeeName: e.name, employeeJob: `${pos.name} · ${this.f.branches.find((b) => b.id === e.branchId)!.code}`, waitingFor: q.status === 'MENUNGGU' ? (q.steps.find((s) => s.decision === null) ?? null) : null };
  }

  requests(f: HrRequestFilter = {}): HrRequestRow[] {
    return this.f.requests
      .map((q) => this.reqRow(q))
      .filter((q) => (!f.status || q.status === f.status) && (!f.employeeId || q.employeeId === f.employeeId) && (!f.waitingRole || q.waitingFor?.role === f.waitingRole) && (!f.approverId || q.waitingFor?.approverId === f.approverId))
      .sort((a, b) => a.createdAt.localeCompare(b.createdAt));
  }

  decide(requestId: string, as: 'ATASAN' | 'HR' | 'REKAN', raw: unknown): HrRequestRow {
    const input = decisionSchema.parse(raw);
    const q = this.f.requests.find((r) => r.id === requestId);
    if (!q || q.status !== 'MENUNGGU') throw new Error('Pengajuan ini sudah tidak menunggu jawaban.');
    const step = q.steps.find((s) => s.decision === null);
    if (!step || step.role !== as) throw new Error('Pengajuan ini sedang menunggu orang lain.');
    Object.assign(step, { decision: input.decision, at: new Date().toISOString(), note: input.note ?? null });
    if (input.decision === 'TOLAK') {
      q.status = 'DITOLAK';
      this.f.ledger = this.f.ledger.filter((l) => l.requestId !== q.id);
    } else if (q.steps.every((s) => s.decision === 'SETUJU')) {
      q.status = 'DISETUJUI';
      this.apply(q);
    }
    return this.reqRow(q);
  }

  /** What an approved request changes (ledger, taps, schedule). */
  private apply(q: HrRequestDto) {
    if (q.leave) for (const l of this.f.ledger) if (l.requestId === q.id && l.kind === 'PENDING') Object.assign(l, { kind: 'USE', date: this.today, note: l.note.replace(' (menunggu)', '') });
    if (q.correction) {
      const c = q.correction;
      this.f.events.push({ id: `ev-k${this.seq++}`, employeeId: q.employeeId, at: `${c.date}T${c.time}:00+07:00`, kind: c.kind, source: 'KOREKSI', deviceId: null, distanceM: null, faceScore: null, queued: false, outsideReason: null });
    }
    if (q.data) {
      const e = this.emp(q.employeeId);
      const v = q.data.to;
      if (q.data.field === 'Nomor HP') e.phone = v;
      else if (q.data.field === 'Email') e.email = v;
      else if (q.data.field === 'Alamat') e.sensitive = { ...e.sensitive, address: v };
      else if (q.data.field === 'Rekening gaji') e.sensitive = { ...e.sensitive, bankAccount: v.replace(/\D/g, '') || v };
    }
    if (q.swap) {
      const mine = this.f.schedule.find((s) => s.employeeId === q.employeeId && s.date === q.swap!.date);
      const theirs = this.f.schedule.find((s) => s.employeeId === q.swap!.withEmployeeId && s.date === q.swap!.date);
      if (mine && theirs) [mine.shiftId, theirs.shiftId] = [theirs.shiftId, mine.shiftId];
    }
  }

  newRequest(employeeId: string, kind: HrRequestDto['kind'], body: Partial<HrRequestDto>, days?: number): HrRequestDto {
    const e = this.emp(employeeId);
    const roles = approvalSteps(kind, { days, rule: this.settings.approval });
    const hr = this.f.departments.find((d) => d.id === 'dp-hr')!.headEmployeeId;
    const steps = roles.map((role) => ({ role, approverId: role === 'ATASAN' ? e.supervisorId : role === 'HR' ? hr : (body.swap?.withEmployeeId ?? null), decision: null, at: null, note: null }));
    const q: HrRequestDto = { id: `rq-n${this.seq++}`, kind, employeeId, createdAt: new Date().toISOString(), status: steps.length ? 'MENUNGGU' : 'DISETUJUI', steps, reason: body.reason ?? null, ...body };
    this.f.requests.push(q);
    return q;
  }
}

let store: HrMockStore | null = null;
/** One store per tab (created on first use, in the browser). */
export function hrStore(): HrMockStore {
  if (!store) store = new HrMockStore(localToday());
  return store;
}

export const mockHrd: HrdData = {
  lookups: () => {
    const s = hrStore();
    const { branches, departments, positions, shifts, leaveTypes, holidays, customFields } = s.f;
    return later({ today: s.today, branches, departments, positions, shifts, leaveTypes, holidays, customFields });
  },
  employees: () => {
    const s = hrStore();
    return later(s.f.employees.filter((e) => e.active).map((e) => s.row(e, s.viewerRole)));
  },
  employee: (id) => {
    const s = hrStore();
    return later(s.row(s.emp(id), s.viewerRole));
  },
  createEmployee: async (raw) => {
    const s = hrStore();
    const d = employeeDraftSchema.parse(raw);
    if (s.f.employees.some((e) => e.active && e.sensitive.nik === d.nik)) throw new Error('NIK KTP ini sudah dipakai karyawan aktif.');
    const n = s.f.employees.length + 1 + 14;
    const branch = s.f.branches.find((b) => b.id === d.branchId)!;
    const end = d.employmentType === 'PKWT' ? (d.contractEnd ?? addDays(d.joinDate, 364)) : null;
    const e: HrEmployeeDto = {
      id: `em-n${Date.now()}`,
      code: `EMP-${String(n).padStart(4, '0')}`,
      name: d.name,
      gender: d.gender,
      birthDate: d.birthDate,
      phone: d.phone,
      email: d.email || null,
      branchId: d.branchId,
      departmentId: d.departmentId,
      positionId: d.positionId,
      supervisorId: d.supervisorId,
      employmentType: d.employmentType,
      joinDate: d.joinDate,
      contract: end ? { no: 1, start: d.joinDate, end } : null,
      probationEnd: d.employmentType === 'PKWTT' ? addDays(d.joinDate, 89) : null,
      active: true,
      userId: null,
      methods: d.methods,
      machinePin: d.machinePin ?? null,
      workPatternId: branch.code.startsWith('TK') ? 'toko' : 'kantor',
      sensitive: { nik: d.nik, npwp: null, bankName: '—', bankAccount: '', address: '', ptkp: 'TK/0' },
      custom: raw.custom ?? {},
    };
    s.f.employees.push(e);
    return s.row(e, s.viewerRole);
  },
  createAccount: async (employeeId, username) => {
    const s = hrStore();
    const e = s.emp(employeeId);
    if (e.userId) throw new Error(`${e.name} sudah punya akun.`);
    if (!/^[a-z0-9][a-z0-9._-]{2,63}$/.test(username)) throw new Error('Username: huruf kecil, angka, titik, garis bawah (3–64 karakter).');
    e.userId = `u-${employeeId}`;
    return { userId: e.userId, username, temporaryPassword: 'Vt0123456789ab7' };
  },
  findByNik: async (nik) => {
    const s = hrStore();
    if (nik === '3275016508990003') return { id: 'em-old', name: 'Andini P.', positionName: 'Pramuniaga', branchCode: 'TK-CBT', active: false, leftOn: '2024-03-31' };
    const e = s.f.employees.find((x) => x.sensitive.nik === nik);
    if (!e) return null;
    return { id: e.id, name: e.name, positionName: s.f.positions.find((p) => p.id === e.positionId)!.name, branchCode: s.f.branches.find((b) => b.id === e.branchId)!.code, active: e.active, leftOn: null };
  },
  reveal: async (employeeId, kind, reason) => {
    const s = hrStore();
    const e = s.emp(employeeId);
    const access = sensitiveAccess(s.viewerRole, kind === 'REKENING' ? 'REKENING' : 'NIK');
    if (access === 'MASKED') throw new Error('Peran kamu tidak bisa membuka data ini.');
    if (access === 'REASON' && reason.trim().length < 3) throw new Error('Tulis alasan membuka data ini.');
    const names: Record<HrRole, string> = { MANAJER_HRD: 'Rini Kartika', STAF_HRD: 'Staf HRD', KEUANGAN: 'Staf Keuangan', ATASAN: 'Atasan', ADMIN: 'Admin', KARYAWAN: 'Karyawan' };
    s.f.accessLog.unshift({ id: `al-n${Date.now()}`, at: new Date().toISOString(), actorName: names[s.viewerRole], actorRole: s.viewerRole, kind: kind === 'REKENING' ? 'REKENING' : 'NIK', subject: e.name, reason: reason.trim() || null, from: 'Peramban ini', unusual: null });
    return kind === 'NIK' ? e.sensitive.nik : kind === 'REKENING' ? `${e.sensitive.bankName} ${e.sensitive.bankAccount}` : e.sensitive.address;
  },
  viewerRole: async () => hrStore().viewerRole,
  setViewerRole: async (role) => {
    hrStore().viewerRole = role;
    return role;
  },
  ledger: (employeeId, leaveTypeId) => later(hrStore().balance(employeeId, leaveTypeId)),
  schedule: (from, to, ids) => later(hrStore().f.schedule.filter((x) => x.date >= from && x.date <= to && (!ids || ids.includes(x.employeeId)))),
  days: (date, ids) => {
    const s = hrStore();
    return later((ids ?? s.f.employees.map((e) => e.id)).map((id) => s.day(id, date)));
  },
  daysRange: (from, to, employeeId) => {
    const s = hrStore();
    const out: AttendanceDayDto[] = [];
    for (let d = from; d <= to; d = addDays(d, 1)) out.push(s.day(employeeId, d));
    return later(out);
  },
  scheduleDraft: () => later(hrStore().draft),
  setShift: async (employeeId, date, shiftId) => {
    const s = hrStore();
    let row = s.f.schedule.find((x) => x.employeeId === employeeId && x.date === date);
    if (!row) s.f.schedule.push((row = { employeeId, date, shiftId: null }));
    const prev = s.draft.changes.find((c) => c.employeeId === employeeId && c.date === date);
    if (prev) {
      prev.to = shiftId;
      if (prev.from === prev.to) s.draft.changes = s.draft.changes.filter((c) => c !== prev);
    } else if (row.shiftId !== shiftId) s.draft.changes.push({ employeeId, date, from: row.shiftId, to: shiftId });
    row.shiftId = shiftId;
    return structuredClone(s.draft);
  },
  copyWeek: async (fromMonday, toMonday, ids) => {
    for (const id of ids)
      for (let i = 0; i < 7; i++) {
        const src = hrStore().f.schedule.find((x) => x.employeeId === id && x.date === addDays(fromMonday, i));
        await mockHrd.setShift(id, addDays(toMonday, i), src?.shiftId ?? null);
      }
    return structuredClone(hrStore().draft);
  },
  publishSchedule: async () => {
    const s = hrStore();
    s.draft = { changes: [], publishedAt: new Date().toISOString() };
    return structuredClone(s.draft);
  },
  attendanceSeries: (from, to) => {
    const s = hrStore();
    const out: AttendancePoint[] = [];
    for (let d = from; d <= to && d <= s.today; d = addDays(d, 1)) {
      const p: AttendancePoint = { date: d, scheduled: 0, onTime: 0, late: 0, absent: 0, leave: 0 };
      for (const e of s.f.employees) {
        const day = s.day(e.id, d);
        if (day.status === 'LIBUR' || day.status === 'BELUM_MULAI') continue;
        if (['CUTI', 'SAKIT', 'IZIN'].includes(day.status)) {
          p.leave++;
          continue;
        }
        p.scheduled++;
        if (day.status === 'ALPA' || day.status === 'BELUM_ABSEN') p.absent++;
        else if (day.lateMinutes > 0) p.late++;
        else p.onTime++;
      }
      out.push(p);
    }
    return later(out);
  },
  monthRecap: (month) => {
    const s = hrStore();
    const first = `${month}-01`;
    const last = addDays(addDays(first, 32).slice(0, 7) + '-01', -1);
    const rows: MonthRow[] = s.f.employees
      .filter((e) => e.active)
      .map((e) => {
        const days: AttendanceDayDto[] = [];
        for (let d = first; d <= last; d = addDays(d, 1)) days.push(s.day(e.id, d));
        const past = days.filter((d) => d.date <= s.today);
        const pos = s.f.positions.find((p) => p.id === e.positionId)!;
        return {
          employeeId: e.id,
          name: e.name,
          job: pos.name,
          branchId: e.branchId,
          branchCode: s.f.branches.find((b) => b.id === e.branchId)!.code,
          days,
          totals: {
            present: past.filter((d) => ['HADIR', 'TERLAMBAT', 'PULANG_CEPAT', 'LUPA_PULANG', 'BERLANGSUNG'].includes(d.status)).length,
            lateCount: past.filter((d) => d.lateMinutes > 0).length,
            lateMinutes: past.reduce((a, d) => a + d.lateMinutes, 0),
            absent: past.filter((d) => d.status === 'ALPA').length,
            leave: past.filter((d) => ['CUTI', 'SAKIT', 'IZIN'].includes(d.status)).length,
            overtimeMinutes: past.reduce((a, d) => a + (d.overtimeMinutes >= 30 ? d.overtimeMinutes : 0), 0),
            forgot: past.filter((d) => d.status === 'LUPA_PULANG').length,
          },
        };
      });
    return later(rows, 120);
  },
  fixDay: async (employeeId, date, kind, time, reason) => {
    const s = hrStore();
    if (!/^\d{2}:\d{2}$/.test(time)) throw new Error('Jamnya belum benar — tulis seperti 08.30.');
    if (reason.trim().length < 3) throw new Error('Tulis alasan koreksi');
    const shift = s.shiftOf(employeeId, date);
    const next = shift?.code === 'N' && kind === 'OUT' && hm(time) < 12 * 60 ? addDays(date, 1) : date;
    s.f.events.push({ id: `ev-hr${Date.now()}`, employeeId, at: `${next}T${time}:00+07:00`, kind, source: 'KOREKSI', deviceId: null, distanceM: null, faceScore: null, queued: false, outsideReason: reason.trim() });
  },
  period: (month) => later(hrStore().periodOf(month)),
  setLeadChecked: async (month, leadId, checked) => {
    const p = hrStore().periodOf(month);
    const l = p.leads.find((x) => x.id === leadId);
    if (l) l.checked = checked;
    return structuredClone(p);
  },
  confirmAbsent: async (month, keys) => {
    const p = hrStore().periodOf(month);
    p.confirmedAbsent = [...new Set([...p.confirmedAbsent, ...keys])];
    return structuredClone(p);
  },
  closePeriod: async (month) => {
    const p = hrStore().periodOf(month);
    p.closed = true;
    p.closedAt = new Date().toISOString();
    return structuredClone(p);
  },
  agenda: (days) => {
    const s = hrStore();
    const until = addDays(s.today, days);
    const items: AgendaItem[] = [];
    for (const e of s.f.employees) {
      const bd = `${s.today.slice(0, 4)}${e.birthDate.slice(4)}`;
      if (bd >= s.today && bd <= until) items.push({ date: bd, kind: 'ULTAH', title: `Ulang tahun ${e.name}`, detail: `${s.f.positions.find((p) => p.id === e.positionId)!.name} · ${s.f.branches.find((b) => b.id === e.branchId)!.code}`, employeeId: e.id, urgent: false });
      if (e.contract && e.contract.end >= s.today && e.contract.end <= until) items.push({ date: e.contract.end, kind: 'KONTRAK', title: `Kontrak ${e.name} habis`, detail: `PKWT ke-${e.contract.no} · belum diputuskan`, employeeId: e.id, urgent: true });
      if (e.probationEnd && e.probationEnd >= s.today && e.probationEnd <= until) items.push({ date: e.probationEnd, kind: 'PERCOBAAN', title: `Masa percobaan ${e.name} selesai`, detail: 'minta penilaian atasan', employeeId: e.id, urgent: false });
    }
    for (const h of s.f.holidays) if (h.date >= s.today && h.date <= until) items.push({ date: h.date, kind: 'LIBUR', title: h.name, detail: h.kind === 'CUTI_BERSAMA' ? 'cuti bersama — memotong cuti tahunan' : 'libur nasional', employeeId: null, urgent: false });
    const nextMonth = addDays(`${s.today.slice(0, 7)}-01`, 32).slice(0, 7);
    items.push({ date: `${nextMonth}-01`, kind: 'PERIODE', title: `Tutup periode ${s.today.slice(5, 7)}/${s.today.slice(0, 4)}`, detail: 'selesaikan masalah di rekap dulu', employeeId: null, urgent: false });
    if (!s.f.holidays.some((h) => h.date.startsWith(String(Number(s.today.slice(0, 4)) + 2)))) items.push({ date: `${s.today.slice(0, 4)}-12-31`, kind: 'LIBUR', title: `Kalender libur ${Number(s.today.slice(0, 4)) + 1} perlu dicek`, detail: 'sebelum jadwal Januari', employeeId: null, urgent: true });
    return later(items.filter((i) => i.date <= until).sort((a, b) => a.date.localeCompare(b.date)));
  },
  events: (date) => later(hrStore().f.events.filter((e) => e.at.startsWith(date))),
  requests: (f) => later(hrStore().requests(f)),
  decide: async (id, as, input) => hrStore().decide(id, as, input),
  adjustLeave: async (employeeId, leaveTypeId, amount, note) => {
    const s = hrStore();
    if (!amount || Math.abs(amount) > 30 || Math.round(amount * 2) !== amount * 2) throw new Error('Jumlah hari harus kelipatan 0,5 — misalnya 1 atau 1,5.');
    if (note.trim().length < 5) throw new Error('Tulis alasan penyesuaian — tercatat di buku saldo.');
    s.f.ledger.push({ id: `lg-a${Date.now()}`, employeeId, leaveTypeId, date: s.today, amount, kind: 'ADJUST', note: `Penyesuaian: ${note.trim()}`, by: 'Rini K. · HR', requestId: null });
    return structuredClone(s.balance(employeeId, leaveTypeId));
  },
  recordLeave: async (employeeId, raw) => {
    const s = hrStore();
    const input = leaveRequestSchema.parse(raw);
    const isWork = (d: string) => !!s.shiftOf(employeeId, d) && !s.f.holidays.some((h) => h.date === d);
    const { workDays } = leaveDays(input.from, input.to, isWork, input.halfDay);
    const lt = s.f.leaveTypes.find((t) => t.id === input.leaveTypeId)!;
    const q: HrRequestDto = { id: `rq-hr${Date.now()}`, kind: 'CUTI', employeeId, createdAt: new Date().toISOString(), status: 'DISETUJUI', reason: input.reason ?? null, steps: [{ role: 'HR', approverId: s.f.departments.find((d) => d.id === 'dp-hr')!.headEmployeeId, decision: 'SETUJU', at: new Date().toISOString(), note: 'dicatat HR' }], leave: { leaveTypeId: lt.id, from: input.from, to: input.to, days: workDays, halfDay: input.halfDay ?? false, attachment: null } };
    s.f.requests.push(q);
    if (lt.deductsAnnual) s.f.ledger.push({ id: `lg-r${Date.now()}`, employeeId, leaveTypeId: 'lt-tahunan', date: input.from < s.today ? input.from : s.today, amount: -workDays, kind: 'USE', note: `${lt.name} ${input.from} – ${input.to} (dicatat HR)`, by: 'Rini K. · HR', requestId: q.id });
    return s.reqRow(q);
  },
  remind: async () => undefined,
  devices: () => later(hrStore().f.devices),
  machinePins: () => later(hrStore().f.pins),
  mapPin: async (pin, employeeId) => {
    const p = hrStore().f.pins.find((x) => x.pin === pin);
    if (!p) throw new Error('ID mesin tidak ditemukan');
    p.employeeId = employeeId;
    return structuredClone(p);
  },
  accessLog: () => later(hrStore().f.accessLog),
  accessResolutions: () => later(hrStore().resolutions),
  resolveAccess: async (id, action) => {
    const s = hrStore();
    s.resolutions = [...s.resolutions.filter((r) => r.id !== id), { id, action, at: new Date().toISOString() }];
    return structuredClone(s.resolutions);
  },
  settings: () => later(hrStore().settings),
  saveSettings: async (patch) => {
    const s = hrStore();
    const a = { ...s.settings.attendance, ...patch.attendance };
    const o = { ...s.settings.overtime, ...patch.overtime };
    if (a.graceMinutes < 0 || a.graceMinutes > 60) throw new Error('Toleransi telat 0–60 menit.');
    if (a.faceMin < 50 || a.faceMin > 99) throw new Error('Skor wajah minimal 50–99%.');
    if (o.maxPerDay < 1 || o.maxPerDay > 12 || o.maxPerWeek < o.maxPerDay) throw new Error('Batas lembur tidak masuk akal.');
    s.settings = { attendance: a, overtime: o, approval: { ...s.settings.approval, ...patch.approval } };
    return structuredClone(s.settings);
  },
  updateLeaveType: async (id, patch) => {
    const t = hrStore().f.leaveTypes.find((x) => x.id === id);
    if (!t) throw new Error('Jenis cuti tidak ditemukan');
    if (patch.quotaDays !== undefined && patch.quotaDays !== null && (patch.quotaDays < 0 || patch.quotaDays > 365)) throw new Error('Jatah tidak valid');
    Object.assign(t, patch);
    return structuredClone(t);
  },
  updateBranch: async (id, patch) => {
    const b = hrStore().f.branches.find((x) => x.id === id);
    if (!b) throw new Error('Cabang tidak ditemukan');
    if (patch.radiusM !== undefined && (patch.radiusM < 20 || patch.radiusM > 1000)) throw new Error('Radius 20–1000 m.');
    if (patch.methods && !patch.methods.length) throw new Error('Pilih minimal satu cara absen.');
    Object.assign(b, patch);
    return structuredClone(b);
  },
  addHoliday: async (h) => {
    const s = hrStore();
    if (!h.name.trim()) throw new Error('Isi nama libur');
    if (s.f.holidays.some((x) => x.date === h.date)) throw new Error('Tanggal itu sudah ada di kalender.');
    s.f.holidays = [...s.f.holidays, { ...h, name: h.name.trim() }].sort((a, b) => a.date.localeCompare(b.date));
    return structuredClone(s.f.holidays);
  },
  removeHoliday: async (date) => {
    const s = hrStore();
    s.f.holidays = s.f.holidays.filter((h) => h.date !== date);
    return structuredClone(s.f.holidays);
  },
  updateShift: async (id, patch) => {
    const sh = hrStore().f.shifts.find((x) => x.id === id);
    if (!sh) throw new Error('Shift tidak ditemukan');
    for (const k of ['start', 'end'] as const) if (patch[k] !== undefined && !/^\d{2}:\d{2}$/.test(patch[k]!)) throw new Error('Jamnya belum benar — tulis seperti 08.30.');
    Object.assign(sh, patch);
    return structuredClone(sh);
  },
  createCustomField: async (f) => {
    const s = hrStore();
    if (f.label.trim().length < 2) throw new Error('Isi nama kolom');
    const key = f.label.toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_|_$/g, '');
    if (s.f.customFields.some((x) => x.key === key)) throw new Error('Kolom dengan nama itu sudah ada.');
    const c = { ...f, key, label: f.label.trim(), id: `cf-n${Date.now()}`, archived: false };
    s.f.customFields.push(c);
    return structuredClone(c);
  },
  archiveCustomField: async (id, archived) => {
    const c = hrStore().f.customFields.find((x) => x.id === id);
    if (!c) throw new Error('Kolom tidak ditemukan');
    c.archived = archived;
    return structuredClone(c);
  },
};

const me = () => hrStore().byName(MOCK_ME_NAME);

export const mockAbsensi: AbsensiData = {
  me: () => {
    // The employee always sees their own address; NIK & account stay masked on the phone.
    const r = hrStore().row(me(), 'KARYAWAN');
    return later({ ...r, sensitive: { ...r.sensitive, address: me().sensitive.address } });
  },
  mySchedule: (from, to) => later(hrStore().f.schedule.filter((x) => x.employeeId === me().id && x.date >= from && x.date <= to)),
  myDays: (from, to) => mockHrd.daysRange(from, to, me().id),
  myToday: () => {
    const s = hrStore();
    const m = me();
    return later({ day: s.day(m.id, s.today), events: s.eventsFor(m.id, s.today).map((x) => x.ev), shift: s.shiftOf(m.id, s.today) });
  },
  tap: async (kind, ctx): Promise<TapResult> => {
    const s = hrStore();
    const m = me();
    const branch = s.f.branches.find((b) => b.id === m.branchId)!;
    const dist = ctx.position ? distanceMeters(ctx.position, branch) : null;
    if (dist !== null && dist > branch.radiusM && !ctx.outsideReason) return { ok: false, problem: 'OUTSIDE', distanceM: dist, branchName: branch.name, radiusM: branch.radiusM };
    if (ctx.faceScore !== null && ctx.faceScore < 0.8 && s.faceTries < 2) {
      s.faceTries++;
      return { ok: false, problem: 'FACE', attempt: s.faceTries + 1, maxAttempts: 3 };
    }
    s.faceTries = 0;
    const d = new Date();
    const at = `${localToday(d)}T${pad(d.getHours())}:${pad(d.getMinutes())}:00+07:00`;
    const ev: AttendanceEventDto = { id: `ev-t${Date.now()}`, employeeId: m.id, at, kind, source: 'HP', deviceId: null, distanceM: dist, faceScore: ctx.faceScore, queued: !ctx.online, outsideReason: ctx.outsideReason ?? null };
    s.f.events.push(ev);
    return { ok: true, event: structuredClone(ev), queued: !ctx.online };
  },
  myRequests: () => later(hrStore().requests({ employeeId: me().id }).reverse()),
  submitLeave: async (raw) => {
    const s = hrStore();
    const input = leaveRequestSchema.parse(raw);
    const m = me();
    const isWork = (d: string) => !!s.shiftOf(m.id, d) && !s.f.holidays.some((h) => h.date === d);
    const { workDays } = leaveDays(input.from, input.to, isWork, input.halfDay);
    const lt = s.f.leaveTypes.find((t) => t.id === input.leaveTypeId)!;
    if (lt.deductsAnnual) {
      const b = s.balance(m.id);
      if (b.afterPending - workDays < 0 && !lt.allowNegative) throw new Error(`Sisa cuti kamu ${b.afterPending} hari, pengajuan ini butuh ${workDays}. Pilih tanggal yang lebih sedikit, atau ajukan sisanya sebagai izin.`);
    }
    const q = s.newRequest(m.id, 'CUTI', { reason: input.reason ?? null, leave: { leaveTypeId: lt.id, from: input.from, to: input.to, days: workDays, halfDay: input.halfDay ?? false, attachment: null } }, workDays);
    if (lt.deductsAnnual) s.f.ledger.push({ id: `lg-n${Date.now()}`, employeeId: m.id, leaveTypeId: 'lt-tahunan', date: s.today, amount: -workDays, kind: 'PENDING', note: `Cuti ${input.from} – ${input.to} (menunggu)`, by: m.name, requestId: q.id });
    return s.reqRow(q);
  },
  submitOvertime: async (raw) => {
    const s = hrStore();
    const input = overtimeRequestSchema.parse(raw);
    let minutes = hm(input.end) - hm(input.start);
    if (minutes <= 0) minutes += 1440;
    return s.reqRow(s.newRequest(me().id, 'LEMBUR', { reason: input.reason, overtime: { date: input.date, start: input.start, end: input.end, minutes } }));
  },
  submitSwap: async (raw) => {
    const s = hrStore();
    const input = swapRequestSchema.parse(raw);
    const m = me();
    return s.reqRow(s.newRequest(m.id, 'TUKAR', { reason: input.reason ?? null, swap: { date: input.date, withEmployeeId: input.withEmployeeId, myShiftId: s.shiftOf(m.id, input.date)?.id ?? null, theirShiftId: s.shiftOf(input.withEmployeeId, input.date)?.id ?? null } }));
  },
  submitCorrection: async (raw) => {
    const s = hrStore();
    const input = correctionRequestSchema.parse(raw);
    return s.reqRow(s.newRequest(me().id, 'KOREKSI', { correction: input }));
  },
  submitDataChange: async (field, from, to) => {
    const s = hrStore();
    if (to.trim().length < 3) throw new Error('Isi data barunya dulu.');
    if (to.trim() === from.trim()) throw new Error('Datanya masih sama.');
    return s.reqRow(s.newRequest(me().id, 'DATA', { data: { field, from, to: to.trim() } }));
  },
  myNotifications: async () => {
    const s = hrStore();
    const m = me();
    const out: HrNotification[] = [];
    const LABEL: Record<string, string> = { CUTI: 'Cuti', LEMBUR: 'Lembur', TUKAR: 'Tukar shift', KOREKSI: 'Koreksi absen', DATA: 'Perubahan data' };
    for (const r of s.requests({ employeeId: m.id })) {
      const decided = r.steps.filter((x) => x.decision && x.at);
      const last = decided[decided.length - 1];
      if (r.status === 'DISETUJUI') out.push({ id: `n-${r.id}`, at: last?.at ?? r.createdAt, title: `${LABEL[r.kind]} disetujui 🎉`, body: r.leave ? `${r.leave.days} hari · sisa cuti kamu ${s.balance(m.id).balance} hari.` : 'Sudah berlaku.', tone: 'ok', href: '/absensi/ajukan' });
      else if (r.status === 'DITOLAK') out.push({ id: `n-${r.id}`, at: last?.at ?? r.createdAt, title: `${LABEL[r.kind]} belum bisa disetujui`, body: last?.note ? `“${last.note}” — mau pilih tanggal lain?` : 'Hubungi atasanmu untuk detailnya.', tone: 'bad', href: '/absensi/ajukan' });
      else if (r.waitingFor) {
        const who = r.waitingFor.approverId ? s.emp(r.waitingFor.approverId).name.split(' ')[0] : 'HR';
        out.push({ id: `n-${r.id}`, at: last?.at ?? r.createdAt, title: last ? `${r.waitingFor.role === 'HR' ? 'Atasan sudah setuju' : 'Rekan sudah setuju'} — ${LABEL[r.kind].toLowerCase()}` : `${LABEL[r.kind]} terkirim`, body: `Menunggu ${r.waitingFor.role === 'HR' ? 'HR' : who}. Biasanya dijawab dalam 1 hari.`, tone: 'info', href: '/absensi/ajukan' });
      }
    }
    if (m.contract && m.contract.end >= s.today) out.push({ id: 'n-kontrak', at: `${s.today}T08:00:00+07:00`, title: `Kontrak kamu berakhir ${m.contract.end.slice(8)}/${m.contract.end.slice(5, 7)}`, body: 'HR akan menghubungi kamu minggu ini untuk membicarakan kelanjutannya.', tone: 'warn', href: null });
    // Compare instants, not strings: decisions are stored in UTC (Z), reminders in WIB (+07:00).
    return out.sort((a, b) => Date.parse(b.at) - Date.parse(a.at));
  },
  colleagueDecide: async (requestId, decision) => {
    const s = hrStore();
    const q = s.f.requests.find((r) => r.id === requestId);
    if (!q) throw new Error('Pengajuan tidak ditemukan');
    return s.decide(requestId, 'REKAN', decision === 'TOLAK' ? { decision, note: 'Rekan tidak bisa' } : { decision });
  },
  syncQueued: async () => {
    const s = hrStore();
    const mine = s.f.events.filter((e) => e.employeeId === me().id && e.queued);
    for (const e of mine) e.queued = false;
    return mine.length;
  },
  resetToday: async () => {
    const s = hrStore();
    const id = me().id;
    s.f.events = s.f.events.filter((e) => !(e.employeeId === id && e.at.startsWith(s.today)));
    s.faceTries = 0;
  },
  team: () => {
    const s = hrStore();
    const lead = s.emp(me().supervisorId!);
    const members = s.f.employees.filter((e) => e.supervisorId === lead.id);
    return later({ members: members.map((e) => s.row(e, 'ATASAN')), today: members.map((e) => s.day(e.id, s.today)), waiting: s.requests({ approverId: lead.id, status: 'MENUNGGU' }) });
  },
};
