/**
 * Statutory tables used by the payroll engine (ADR-041 §3). They are DATA with an effective date: the
 * server stores them in `payroll.tax_tables` and a run keeps the version it used, so a past payslip can
 * always be explained after a regulation changes. The defaults below seed a new company.
 *
 * Sources: PP 58/2023 + PMK 168/2023 (TER), UU HPP (Pasal 17 & PTKP), PP 35/2021 (lembur),
 * Perpres 64/2020 (BPJS Kesehatan), PP 44/2015 & PP 45/2015 (BPJS Ketenagakerjaan).
 * Values marked VERIFY must be checked against the latest regulation before a release (spec P4).
 */

/** PTKP status: TK = not married, K = married; the digit = dependants (max 3). */
export type PtkpStatus = 'TK/0' | 'TK/1' | 'TK/2' | 'TK/3' | 'K/0' | 'K/1' | 'K/2' | 'K/3';
export const PTKP_STATUSES: PtkpStatus[] = ['TK/0', 'TK/1', 'TK/2', 'TK/3', 'K/0', 'K/1', 'K/2', 'K/3'];

/** TER category (PP 58/2023 Lampiran): A, B or C, chosen from the PTKP status. */
export type TerCategory = 'A' | 'B' | 'C';

/** One bracket of a TER table: monthly gross up to and including `upTo` (null = no upper limit). */
export type TerBracket = { upTo: number | null; rate: number };

/** JKK rate (employer) by work-risk level, % of wage. */
export type JkkRisk = 'SANGAT_RENDAH' | 'RENDAH' | 'SEDANG' | 'TINGGI' | 'SANGAT_TINGGI';

export type Tariffs = {
  /** Version key and the date it applies from (YYYY-MM-DD). */
  version: string;
  effectiveFrom: string;
  ptkp: { self: number; married: number; perDependant: number; maxDependants: number };
  /** Pasal 17 annual brackets on PKP (rounded down to thousands). */
  pasal17: { upTo: number | null; rate: number }[];
  /** Occupational cost deduction for the annual calculation. */
  biayaJabatan: { rate: number; maxYear: number; maxMonth: number };
  ter: Record<TerCategory, TerBracket[]>;
  /** TER for daily/weekly paid workers (pegawai tidak tetap), on gross per day. */
  terDaily: TerBracket[];
  /** Above this daily gross the daily TER no longer applies (Pasal 17 on the annualised amount). */
  terDailyMax: number;
  /** Surcharge for an employee without NPWP/NIK registration (% of tax), 0 = none. */
  noNpwpSurcharge: number;
  bpjs: {
    kesehatan: { employer: number; employee: number; wageCap: number };
    jht: { employer: number; employee: number };
    jkk: Record<JkkRisk, number>;
    jkm: { employer: number };
    jp: { employer: number; employee: number; wageCap: number };
  };
  overtime: {
    /** Hourly wage = monthly wage ÷ this (PP 35/2021 Pasal 31). */
    hourlyDivisor: number;
    /** Monthly wage of a daily worker = daily wage × this, by work week (6 or 5 days). */
    dailyToMonthly: { 6: number; 5: number };
    /** Fixed components must be at least this share of the total wage, else the base is that share. */
    minFixedShare: number;
  };
};

const T = (upTo: number | null, rate: number): TerBracket => ({ upTo, rate });

/** TER A — PTKP TK/0, TK/1, K/0 (PP 58/2023, Lampiran A). */
const TER_A: TerBracket[] = [
  T(5_400_000, 0), T(5_650_000, 0.25), T(5_950_000, 0.5), T(6_300_000, 0.75), T(6_750_000, 1), T(7_500_000, 1.25), T(8_550_000, 1.5), T(9_650_000, 1.75),
  T(10_050_000, 2), T(10_350_000, 2.25), T(10_700_000, 2.5), T(11_050_000, 3), T(11_600_000, 3.5), T(12_500_000, 4), T(13_750_000, 5), T(15_100_000, 6),
  T(16_950_000, 7), T(19_750_000, 8), T(24_150_000, 9), T(26_450_000, 10), T(28_000_000, 11), T(30_050_000, 12), T(32_400_000, 13), T(35_400_000, 14),
  T(39_100_000, 15), T(43_850_000, 16), T(47_800_000, 17), T(51_400_000, 18), T(56_300_000, 19), T(62_200_000, 20), T(68_600_000, 21), T(77_500_000, 22),
  T(89_000_000, 23), T(103_000_000, 24), T(125_000_000, 25), T(157_000_000, 26), T(206_000_000, 27), T(337_000_000, 28), T(454_000_000, 29), T(550_000_000, 30),
  T(695_000_000, 31), T(910_000_000, 32), T(1_400_000_000, 33), T(null, 34),
];

/** TER B — PTKP TK/2, TK/3, K/1, K/2. */
const TER_B: TerBracket[] = [
  T(6_200_000, 0), T(6_500_000, 0.25), T(6_850_000, 0.5), T(7_300_000, 0.75), T(9_200_000, 1), T(10_750_000, 1.5), T(11_250_000, 2), T(11_600_000, 2.5),
  T(12_600_000, 3), T(13_600_000, 4), T(14_950_000, 5), T(16_400_000, 6), T(18_450_000, 7), T(21_850_000, 8), T(26_000_000, 9), T(27_700_000, 10),
  T(29_350_000, 11), T(31_450_000, 12), T(33_950_000, 13), T(37_100_000, 14), T(41_100_000, 15), T(45_800_000, 16), T(49_500_000, 17), T(53_800_000, 18),
  T(58_500_000, 19), T(64_000_000, 20), T(71_000_000, 21), T(80_000_000, 22), T(93_000_000, 23), T(109_000_000, 24), T(129_000_000, 25), T(163_000_000, 26),
  T(211_000_000, 27), T(374_000_000, 28), T(459_000_000, 29), T(555_000_000, 30), T(704_000_000, 31), T(957_000_000, 32), T(1_405_000_000, 33), T(null, 34),
];

/** TER C — PTKP K/3. */
const TER_C: TerBracket[] = [
  T(6_600_000, 0), T(6_950_000, 0.25), T(7_350_000, 0.5), T(7_800_000, 0.75), T(8_850_000, 1), T(9_800_000, 1.25), T(10_950_000, 1.5), T(11_200_000, 1.75),
  T(12_050_000, 2), T(12_950_000, 3), T(14_150_000, 4), T(15_550_000, 5), T(17_050_000, 6), T(19_500_000, 7), T(22_700_000, 8), T(26_600_000, 9),
  T(28_100_000, 10), T(30_100_000, 11), T(32_600_000, 12), T(35_400_000, 13), T(38_900_000, 14), T(43_000_000, 15), T(47_400_000, 16), T(51_200_000, 17),
  T(55_800_000, 18), T(60_400_000, 19), T(66_700_000, 20), T(74_500_000, 21), T(83_200_000, 22), T(95_600_000, 23), T(110_000_000, 24), T(134_000_000, 25),
  T(169_000_000, 26), T(221_000_000, 27), T(390_000_000, 28), T(463_000_000, 29), T(561_000_000, 30), T(709_000_000, 31), T(965_000_000, 32), T(1_419_000_000, 33),
  T(null, 34),
];

/** Defaults for 2026. VERIFY: JP wage cap (adjusted every March) and the BPJS Kesehatan cap. */
export const TARIFFS_2026: Tariffs = {
  version: '2026-01-01',
  effectiveFrom: '2026-01-01',
  ptkp: { self: 54_000_000, married: 4_500_000, perDependant: 4_500_000, maxDependants: 3 },
  pasal17: [
    { upTo: 60_000_000, rate: 5 },
    { upTo: 250_000_000, rate: 15 },
    { upTo: 500_000_000, rate: 25 },
    { upTo: 5_000_000_000, rate: 30 },
    { upTo: null, rate: 35 },
  ],
  biayaJabatan: { rate: 5, maxYear: 6_000_000, maxMonth: 500_000 },
  ter: { A: TER_A, B: TER_B, C: TER_C },
  terDaily: [T(450_000, 0), T(2_500_000, 0.5)],
  terDailyMax: 2_500_000,
  noNpwpSurcharge: 0,
  bpjs: {
    kesehatan: { employer: 4, employee: 1, wageCap: 12_000_000 },
    jht: { employer: 3.7, employee: 2 },
    jkk: { SANGAT_RENDAH: 0.24, RENDAH: 0.54, SEDANG: 0.89, TINGGI: 1.27, SANGAT_TINGGI: 1.74 },
    jkm: { employer: 0.3 },
    jp: { employer: 2, employee: 1, wageCap: 10_547_400 },
  },
  overtime: { hourlyDivisor: 173, dailyToMonthly: { 6: 25, 5: 21 }, minFixedShare: 75 },
};

/** TER category from the PTKP status (PP 58/2023 Pasal 2). */
export function terCategory(status: PtkpStatus): TerCategory {
  if (status === 'TK/0' || status === 'TK/1' || status === 'K/0') return 'A';
  if (status === 'K/3') return 'C';
  return 'B';
}

/** Annual PTKP amount for a status. */
export function ptkpAmount(status: PtkpStatus, t: Tariffs = TARIFFS_2026): number {
  const married = status.startsWith('K/');
  const deps = Math.min(Number(status.slice(-1)), t.ptkp.maxDependants);
  return t.ptkp.self + (married ? t.ptkp.married : 0) + deps * t.ptkp.perDependant;
}

/** The bracket rate (percent) for an amount in a TER table. */
export function bracketRate(table: TerBracket[], amount: number): number {
  for (const b of table) if (b.upTo === null || amount <= b.upTo) return b.rate;
  return table[table.length - 1]!.rate;
}
