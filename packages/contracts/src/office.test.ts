import { describe, expect, it } from 'vitest';
import { NarratorQueue, OFFICE_ANCHORS, OFFICE_ROLES, OFFICE_ROOMS, OFFICE_SIZE, OFFICE_WALLS, narrate, officeDayTag, officeEventSchema, roomAt, shortRupiah, type OfficeEvent } from './office';
import { P } from './permissions';
import { OFFICE_ACCESSORIES, OFFICE_BOTTOMS, OFFICE_HAIR_COLORS, OFFICE_HAIR_STYLES, OFFICE_LOOK_PRESETS, OFFICE_OUTFITS, OFFICE_SHOES, OFFICE_SKIN_TONES, OFFICE_THEMES, officeCrowdLook, officeLookColors, officeLookCombinations, type OfficeLook } from './office-look';
import { workspacesFor } from './workspaces';

const ev = (kind: OfficeEvent['kind'], over: Partial<OfficeEvent> = {}): OfficeEvent => ({
  id: `${kind}-${over.at ?? ''}`,
  kind,
  at: '2026-03-18T03:20:00.000Z', // 10:20 WIB
  branchCode: null,
  docNo: null,
  n: null,
  amount: null,
  kpi: null,
  ...over,
});

describe('Kantor 3D — tata letak & peran (ADR-033)', () => {
  it('ruangan tidak bertumpuk dan berada di dalam denah', () => {
    for (const r of OFFICE_ROOMS) {
      expect(r.x >= 0 && r.z >= 0 && r.x + r.w <= OFFICE_SIZE.w && r.z + r.d <= OFFICE_SIZE.d, r.id).toBe(true);
    }
    for (const a of OFFICE_ROOMS)
      for (const b of OFFICE_ROOMS) {
        if (a === b) continue;
        const overlap = a.x < b.x + b.w && b.x < a.x + a.w && a.z < b.z + b.d && b.z < a.z + a.d;
        expect(overlap, `${a.id} × ${b.id}`).toBe(false);
      }
  });

  it('setiap peran berdiri di ruangannya sendiri dan menautkan modul berizin', () => {
    expect(OFFICE_ROLES).toHaveLength(11);
    const perms = new Set<string>(Object.values(P).flatMap((g) => Object.values(g) as string[]));
    for (const r of OFFICE_ROLES) {
      expect(roomAt(r.home.x, r.home.z)?.id, r.id).toBe(r.home.room);
      expect(perms.has(r.link.permission), r.id).toBe(true);
      expect(r.link.path.startsWith('/')).toBe(true);
    }
  });

  it('denah 64×32 tertutup penuh oleh ruangan; dinding & titik penting di dalam denah', () => {
    expect(OFFICE_ROOMS.reduce((a, r) => a + r.w * r.d, 0)).toBe(OFFICE_SIZE.w * OFFICE_SIZE.d);
    for (const w of OFFICE_WALLS) expect(w.x >= -0.5 && w.z >= -0.5 && w.x + w.w <= OFFICE_SIZE.w + 0.01 && w.z + w.d <= OFFICE_SIZE.d + 0.01, JSON.stringify(w)).toBe(true);
    for (const [k, a] of Object.entries(OFFICE_ANCHORS)) if (k !== 'gate') expect(roomAt(a.x, a.z), k).not.toBeNull();
    expect(roomAt(OFFICE_ANCHORS['attendance-1'].x, OFFICE_ANCHORS['attendance-1'].z)?.id).toBe('lobi');
    expect(OFFICE_ROOMS.filter((r) => r.isNew).map((r) => r.id).sort()).toEqual(['gym', 'hrd', 'kantin', 'kerja', 'lobi', 'toilet', 'wawancara']);
  });

  it('ruang kerja Kantor 3D dibuka oleh office.view saja', () => {
    expect(workspacesFor([P.office.view]).map((w) => w.id)).toEqual(['kantor']);
    expect(workspacesFor([P.analytics.sales]).map((w) => w.id)).not.toContain('kantor');
  });
});

describe('Kantor 3D — event & narator (Q4 C)', () => {
  it('skema event menolak data yang tidak dikenal bentuknya', () => {
    expect(officeEventSchema.safeParse(ev('GR_POSTED', { docNo: 'GR/DC-CKR/2026/03/00012' })).success).toBe(true);
    expect(officeEventSchema.safeParse({ ...ev('GR_POSTED'), amount: '12,5' }).success).toBe(false);
    expect(officeEventSchema.safeParse({ ...ev('GR_POSTED'), kind: 'CUSTOMER_NAME' }).success).toBe(false);
  });

  it('kalimat bahasa Indonesia dengan jam WIB, peran, dan prioritas', () => {
    expect(narrate(ev('STOCK_BELOW_MIN', { n: 3, branchCode: 'GD-CKR' }))).toEqual({ text: '10:20 3 produk di GD-CKR di bawah minimum. Purchasing menyiapkan PO.', role: 'pur', priority: 3, at: '2026-03-18T03:20:00.000Z' });
    expect(narrate(ev('PO_SUBMITTED', { docNo: 'PO/2026/03/0044', amount: '62500000.00' }))?.text).toBe('10:20 PO PO/2026/03/0044 menunggu persetujuan (Rp 62,5 jt).');
    expect(narrate(ev('TRIP_DEPARTED', { n: 7, docNo: 'TRP/0012' }))?.role).toBe('sop');
    expect(narrate(ev('KPI_SNAPSHOT'))).toBeNull();
    expect(narrate(ev('STORE_SALES_HOUR', { n: 40 }))).toBeNull(); // quiet hour: background only
    expect(narrate(ev('STORE_SALES_HOUR', { n: 95, branchCode: 'TK-CBT' }))?.priority).toBe(0);
  });

  it('rupiah singkat', () => {
    expect(shortRupiah('950000')).toBe('Rp 950 rb');
    expect(shortRupiah('12400000')).toBe('Rp 12,4 jt');
    expect(shortRupiah('1200000000')).toBe('Rp 1,2 M');
    expect(shortRupiah('3000000')).toBe('Rp 3 jt');
  });

  it('pembatas laju: satu kalimat per jeda, yang kritis didahulukan, sisanya dibuang paling tidak penting', () => {
    const q = new NarratorQueue(3000, 3);
    q.offer(ev('SO_CREATED', { at: '2026-03-18T01:00:00.000Z', docNo: 'SO1' }));
    q.offer(ev('GR_POSTED', { at: '2026-03-18T01:05:00.000Z', docNo: 'GR1' }));
    q.offer(ev('SO_CREATED', { at: '2026-03-18T01:06:00.000Z', docNo: 'SO2' }));
    q.offer(ev('STOCK_BELOW_MIN', { at: '2026-03-18T01:07:00.000Z', n: 2 }));
    expect(q.size).toBe(3); // the oldest routine line (SO1) was dropped
    expect(q.take(0)?.priority).toBe(3);
    expect(q.take(1000)).toBeNull(); // too soon
    expect(q.take(3000)?.text).toContain('GR1');
    expect(q.take(6000)?.text).toContain('SO2');
    expect(q.take(9000)).toBeNull();
  });
});

describe('Kantor 3D — hari penting & faktur', () => {
  it('tanda hari', () => {
    expect(officeDayTag('2026-03-20')).toBe('Idulfitri');
    expect(officeDayTag('2026-03-17')).toBe('H-3 Lebaran');
    expect(officeDayTag('2026-03-01')).toBe('Ramadan');
    expect(officeDayTag('2026-01-25')).toBe('Gajian');
    expect(officeDayTag('2026-04-30')).toBe('Gajian');
    expect(officeDayTag('2026-01-14')).toBeNull();
  });

  it('faktur diceritakan Admin Penjualan', () => {
    expect(narrate(ev('INVOICE_POSTED', { docNo: 'INV/2026/03/0101', amount: '4400000.00' }))).toMatchObject({ text: '10:20 Faktur INV/2026/03/0101 terbit (Rp 4,4 jt).', role: 'adp', priority: 1 });
  });
});

describe('Kantor 3D — skin & tema', () => {
  const valid = (l: OfficeLook) =>
    l.skin >= 0 && l.skin < OFFICE_SKIN_TONES.length && l.hairColor >= 0 && l.hairColor < OFFICE_HAIR_COLORS.length && l.hair in OFFICE_HAIR_STYLES && l.outfit in OFFICE_OUTFITS && l.bottom in OFFICE_BOTTOMS && l.shoes in OFFICE_SHOES && l.acc.every((a) => a in OFFICE_ACCESSORIES);

  it('setiap preset, peran, dan kerumunan memakai pilihan yang ada', () => {
    for (const [k, l] of Object.entries(OFFICE_LOOK_PRESETS)) expect(valid(l), k).toBe(true);
    for (const r of OFFICE_ROLES) expect(valid(r.look), r.id).toBe(true);
    for (let n = 0; n < 40; n++) for (const kind of ['office', 'sport', 'guest'] as const) expect(valid(officeCrowdLook(n, kind)), `${kind} ${n}`).toBe(true);
  });

  it('kerumunan beragam dan tetap sama untuk nomor yang sama', () => {
    expect(officeCrowdLook(3)).toEqual(officeCrowdLook(3));
    expect(new Set(Array.from({ length: 12 }, (_, n) => JSON.stringify(officeCrowdLook(n)))).size).toBeGreaterThan(8);
  });

  it('warna potret, jumlah kombinasi, dan lima tema', () => {
    expect(officeLookColors(OFFICE_LOOK_PRESETS.sop).hair).toBe('#2E3A5C');
    expect(officeLookColors(OFFICE_LOOK_PRESETS.kas).shirt).toBe('#1F7A4D');
    expect(officeLookCombinations()).toBeGreaterThan(1e9);
    expect(Object.keys(OFFICE_THEMES)).toEqual(['modern', 'kayu', 'industrial', 'tropis', 'malam']);
  });
});
