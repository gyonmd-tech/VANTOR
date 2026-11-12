import { z } from 'zod';

/** Personal profile & identity (design 07–09): every employee gets a banner = motif × color + photo. */

export const MOTIFS = { RAK: 'Rak', JALUR: 'Jalur', KONTUR: 'Kontur', TITIK: 'Titik', KEMASAN: 'Kemasan', GELOMBANG: 'Gelombang' } as const;
export type Motif = keyof typeof MOTIFS;
export const IDENTITY_COLORS = {
  LIMAU: { label: 'Limau', base: '#D4EE6A', ink: '#0F141B', line: '#0F141B' },
  LANGIT: { label: 'Langit', base: '#CFE0F6', ink: '#1D3E94', line: '#2F5BD3' },
  PASIR: { label: 'Pasir', base: '#F1E3CB', ink: '#6B3F17', line: '#9A5A22' },
  BATA: { label: 'Bata', base: '#F4D6C9', ink: '#7C2E14', line: '#A8401F' },
  DAUN: { label: 'Daun', base: '#D2EBD9', ink: '#1F5A37', line: '#2C7A4B' },
  LILA: { label: 'Lila', base: '#E2DBF4', ink: '#4A3289', line: '#6447B5' },
  MALAM: { label: 'Malam', base: '#0F141B', ink: '#0F141B', line: '#A3D30F' },
} as const;
export type IdentityColor = keyof typeof IDENTITY_COLORS;
export const WORK_STATUSES = { ON_DUTY: 'Bertugas', BREAK: 'Istirahat', LEAVE: 'Cuti' } as const;
export type WorkStatus = keyof typeof WORK_STATUSES;

/** Default look from the user id, so teammates rarely match on day one (Malam only by choice). */
export function defaultIdentity(userId: string): { motif: Motif; color: IdentityColor } {
  let h = 2166136261;
  for (let i = 0; i < userId.length; i++) h = Math.imul(h ^ userId.charCodeAt(i), 16777619) >>> 0;
  const motifs = Object.keys(MOTIFS) as Motif[];
  const colors = (Object.keys(IDENTITY_COLORS) as IdentityColor[]).filter((c) => c !== 'MALAM');
  return { motif: motifs[h % motifs.length]!, color: colors[Math.floor(h / motifs.length) % colors.length]! };
}
export const initials = (name: string) =>
  name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((w) => w[0]!.toUpperCase())
    .join('');

export const NOTIFY_KEYS = { approvals: 'Approval baru untuk saya', stockAlerts: 'Stok minus & barang ED', dailyDigest: 'Ringkasan harian lewat email', quietHours: 'Jangan ganggu 22.00–07.00' } as const;
export type NotifyKey = keyof typeof NOTIFY_KEYS;
export type NotifyPrefs = Record<NotifyKey, boolean>;
export const DEFAULT_NOTIFY: NotifyPrefs = { approvals: true, stockAlerts: true, dailyDigest: false, quietHours: true };

const optionalText = (max: number) =>
  z
    .union([z.string().trim().max(max), z.null()])
    .optional()
    .transform((v) => (v ? v : null));

export const profileInputSchema = z.object({
  motto: optionalText(160),
  phone: z
    .union([z.string().trim().regex(/^[0-9+\-\s]{6,20}$/, 'Nomor telepon tidak valid'), z.literal(''), z.null()])
    .optional()
    .transform((v) => (v ? v : null)),
  skills: z.array(z.string().trim().min(1).max(30)).max(8, 'Maksimal 8 keahlian').default([]),
  workStatus: z.enum(['ON_DUTY', 'BREAK', 'LEAVE']).default('ON_DUTY'),
  statusUntil: z
    .union([z.iso.date(), z.literal(''), z.null()])
    .optional()
    .transform((v) => (v ? v : null)),
});
export type ProfileInput = z.input<typeof profileInputSchema>;

export const appearanceInputSchema = z.object({
  motif: z.enum(Object.keys(MOTIFS) as [Motif, ...Motif[]]),
  color: z.enum(Object.keys(IDENTITY_COLORS) as [IdentityColor, ...IdentityColor[]]),
});
export const imageUploadSchema = z.object({
  /** data:image/jpeg|png|webp;base64,… (resized in the browser). */
  dataUrl: z.string().regex(/^data:image\/(jpeg|png|webp);base64,[A-Za-z0-9+/=]+$/, 'Format gambar tidak didukung').max(1_400_000, 'Gambar terlalu besar'),
});
export const notifyInputSchema = z.object({ approvals: z.boolean(), stockAlerts: z.boolean(), dailyDigest: z.boolean(), quietHours: z.boolean() });

/** What everyone in the company may see of a colleague (cards, avatars, approvals). */
export type UserCardDto = {
  id: string;
  fullName: string;
  username: string;
  roleName: string | null;
  branchCodes: string[];
  motif: Motif;
  color: IdentityColor;
  photoUrl: string | null;
  bannerUrl: string | null;
  workStatus: WorkStatus;
  statusUntil: string | null;
};

export type MyProfileDto = {
  card: UserCardDto;
  roles: { code: string; name: string }[];
  branches: { id: string; code: string; name: string }[];
  permissionCount: number;
  motto: string | null;
  phone: string | null;
  skills: string[];
  joinedAt: string | null;
  notify: NotifyPrefs;
  stats: { docsThisMonth: number; docsLastMonth: number; approvalsDecided: number; approvalAvgHours: number | null; activeDays: number; lastLoginAt: string | null };
  sessions: { id: string; ip: string | null; userAgent: string | null; createdAt: string; current: boolean }[];
  /** M7: cashier-override PIN (only for users who may approve overrides). */
  pin: { allowed: boolean; set: boolean; setAt: string | null };
};

export type ActivityDto = { id: string; at: string; action: string; entity: string; label: string; docNo: string | null };
