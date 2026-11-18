/**
 * Kantor 3D skins & room themes (design "Vantor Kantor 3D — Ruangan & Skin", 2026-11-18).
 * Pure data: the web builds people and rooms from it. A look is a handful of ids, so it can later
 * be saved per user (Profil › skin) without storing any picture.
 */

export const OFFICE_SKIN_TONES = ['#F3D3B5', '#E2B48C', '#C68B5E', '#A86B45', '#8D5A3B', '#5E3B26'] as const;
export const OFFICE_HAIR_COLORS = ['#141A22', '#3A2A1E', '#6B4423', '#C9A050', '#9AA3B2', '#D8C4A8', '#2E3A5C', '#7A2E3A'] as const;

export const OFFICE_HAIR_STYLES = {
  cepak: 'Cepak',
  pendek: 'Pendek',
  samping: 'Belah samping',
  ikal: 'Ikal',
  panjang: 'Panjang',
  kuncir: 'Kuncir kuda',
  sanggul: 'Sanggul',
  botak: 'Botak',
  hijab: 'Hijab',
  'hijab-sport': 'Hijab olahraga',
  topi: 'Topi',
  peci: 'Peci',
} as const;
export type OfficeHairStyle = keyof typeof OFFICE_HAIR_STYLES;

/** Tops & uniforms: body colour and the colour of its detail (collar, stripes, vest, apron …). */
export const OFFICE_OUTFITS = {
  putih: { label: 'Kemeja putih', body: '#F4F5F8', detail: '#D9DCE4' },
  biru: { label: 'Kemeja biru', body: '#6C9BF2', detail: '#F4F5F8' },
  polo: { label: 'Polo Vantor', body: '#A3D30F', detail: '#0F141B' },
  batik: { label: 'Batik', body: '#8A5A35', detail: '#E0A23B' },
  jas: { label: 'Jas', body: '#232C3A', detail: '#F4F5F8' },
  blazer: { label: 'Blazer', body: '#6447B5', detail: '#F4F5F8' },
  kaos: { label: 'Kaos', body: '#E2562B', detail: '#F4F5F8' },
  hoodie: { label: 'Hoodie', body: '#3D4A5C', detail: '#2E3A4A' },
  gudang: { label: 'Rompi gudang', body: '#2E3440', detail: '#F28C28' },
  satpam: { label: 'Seragam satpam', body: '#1E2A44', detail: '#C9A050' },
  koki: { label: 'Seragam koki', body: '#F4F5F8', detail: '#141A22' },
  kasir: { label: 'Apron kasir', body: '#1F7A4D', detail: '#A3D30F' },
  olahraga: { label: 'Baju olahraga', body: '#2F6FE4', detail: '#F4F5F8' },
  kebersihan: { label: 'Seragam kebersihan', body: '#0E7490', detail: '#F2B93B' },
  hrd: { label: 'Kemeja HRD', body: '#A16207', detail: '#F4F5F8' },
  sopir: { label: 'Jaket sopir', body: '#B42318', detail: '#141A22' },
} as const;
export type OfficeOutfit = keyof typeof OFFICE_OUTFITS;

export const OFFICE_BOTTOMS = {
  kain: { label: 'Celana kain', color: '#2E3440', skirt: false },
  jeans: { label: 'Jeans', color: '#2E4A7A', skirt: false },
  rok: { label: 'Rok panjang', color: '#3D4A5C', skirt: true },
  kargo: { label: 'Kargo', color: '#5B5A3A', skirt: false },
  training: { label: 'Training', color: '#141A22', skirt: false },
} as const;
export type OfficeBottom = keyof typeof OFFICE_BOTTOMS;

export const OFFICE_SHOES = {
  pantofel: { label: 'Pantofel', color: '#141A22' },
  sneakers: { label: 'Sneakers', color: '#F4F5F8' },
  safety: { label: 'Sepatu safety', color: '#6B4423' },
  sandal: { label: 'Sandal', color: '#3A2A1E' },
} as const;
export type OfficeShoes = keyof typeof OFFICE_SHOES;

export const OFFICE_ACCESSORIES = {
  kacamata: 'Kacamata',
  headset: 'Headset',
  idcard: 'ID card',
  tas: 'Tas selempang',
  helm: 'Helm proyek',
  masker: 'Masker',
  jam: 'Jam tangan',
  clipboard: 'Papan klip',
  ht: 'HT',
  earphone: 'Earphone',
  handuk: 'Handuk',
  peluit: 'Peluit',
  dasi: 'Dasi',
} as const;
export type OfficeAccessoryId = keyof typeof OFFICE_ACCESSORIES;

export type OfficeLook = {
  /** Index into OFFICE_SKIN_TONES. */
  skin: number;
  hair: OfficeHairStyle;
  /** Index into OFFICE_HAIR_COLORS (also the hijab colour). */
  hairColor: number;
  outfit: OfficeOutfit;
  bottom: OfficeBottom;
  shoes: OfficeShoes;
  acc: OfficeAccessoryId[];
};

const L = (skin: number, hair: OfficeHairStyle, hairColor: number, outfit: OfficeOutfit, bottom: OfficeBottom, shoes: OfficeShoes, acc: OfficeAccessoryId[] = []): OfficeLook => ({ skin, hair, hairColor, outfit, bottom, shoes, acc });

/** Presets: one per office role (see OFFICE_ROLES) plus the people who keep the building running. */
export const OFFICE_LOOK_PRESETS = {
  dir: L(2, 'samping', 0, 'jas', 'kain', 'pantofel', ['dasi', 'jam']),
  pur: L(1, 'hijab', 6, 'blazer', 'rok', 'pantofel', ['idcard', 'clipboard']),
  fin: L(3, 'pendek', 1, 'putih', 'kain', 'pantofel', ['kacamata', 'idcard']),
  kas: L(2, 'kuncir', 1, 'kasir', 'kain', 'sneakers', ['idcard']),
  gud: L(4, 'cepak', 0, 'gudang', 'kargo', 'safety', ['helm', 'ht']),
  sop: L(3, 'topi', 0, 'sopir', 'jeans', 'safety', ['ht']),
  sal: L(1, 'ikal', 2, 'biru', 'kain', 'pantofel', ['tas', 'idcard']),
  ops: L(2, 'pendek', 0, 'polo', 'jeans', 'sneakers', ['headset', 'idcard']),
  adp: L(0, 'panjang', 3, 'kaos', 'jeans', 'sneakers', ['earphone']),
  adm: L(2, 'pendek', 0, 'hoodie', 'jeans', 'sneakers', ['kacamata']),
  hrd: L(2, 'hijab', 7, 'hrd', 'rok', 'pantofel', ['kacamata', 'idcard']),
  stafHrd: L(1, 'sanggul', 1, 'hrd', 'kain', 'pantofel', ['idcard', 'clipboard']),
  satpam: L(4, 'peci', 0, 'satpam', 'kain', 'pantofel', ['ht', 'peluit']),
  resepsionis: L(1, 'hijab', 5, 'batik', 'rok', 'pantofel', ['headset', 'idcard']),
  koki: L(3, 'cepak', 0, 'koki', 'kain', 'safety', ['masker']),
  pelatih: L(5, 'botak', 0, 'olahraga', 'training', 'sneakers', ['peluit', 'handuk', 'jam']),
  kebersihan: L(4, 'hijab-sport', 0, 'kebersihan', 'kain', 'sandal', ['masker']),
} satisfies Record<string, OfficeLook>;
export type OfficeLookPreset = keyof typeof OFFICE_LOOK_PRESETS;

/** A varied crowd: deterministic looks for the extra staff in a room (n-th person). */
export function officeCrowdLook(n: number, kind: 'office' | 'sport' | 'guest' = 'office'): OfficeLook {
  const pick = <T,>(xs: readonly T[], k: number) => xs[((n * k) % xs.length + xs.length) % xs.length]!;
  const hairs: OfficeHairStyle[] = ['pendek', 'hijab', 'samping', 'panjang', 'ikal', 'kuncir', 'cepak', 'hijab', 'sanggul'];
  const hair = pick(hairs, 7);
  const female = ['hijab', 'panjang', 'kuncir', 'sanggul'].includes(hair);
  if (kind === 'sport') return L(pick([0, 1, 2, 3, 4, 5], 5), hair === 'hijab' ? 'hijab-sport' : hair, pick([0, 1, 2, 6], 3), 'olahraga', 'training', 'sneakers', n % 3 === 0 ? ['handuk'] : []);
  const outfits: OfficeOutfit[] = kind === 'guest' ? ['batik', 'kaos', 'biru', 'jas'] : ['putih', 'biru', 'polo', 'batik', 'kaos', 'blazer', 'hoodie', 'hrd'];
  return L(pick([0, 1, 2, 3, 4, 5], 5), hair, pick([0, 1, 2, 3, 6, 7], 3), pick(outfits, 3), female && n % 2 ? 'rok' : pick(['kain', 'jeans'] as const, 1), pick(['pantofel', 'sneakers'] as const, 1), n % 2 ? ['idcard'] : n % 3 ? ['kacamata'] : []);
}

/** The colours a 2-D portrait needs (HUD roster, name tags). */
export function officeLookColors(look: OfficeLook): { skin: string; hair: string; shirt: string } {
  const hat = look.hair === 'topi' ? '#2E3A5C' : look.hair === 'peci' ? '#141A22' : null;
  return { skin: OFFICE_SKIN_TONES[look.skin] ?? OFFICE_SKIN_TONES[2], hair: hat ?? OFFICE_HAIR_COLORS[look.hairColor] ?? OFFICE_HAIR_COLORS[0], shirt: OFFICE_OUTFITS[look.outfit].body };
}

export function officeLookCombinations(): number {
  return OFFICE_SKIN_TONES.length * Object.keys(OFFICE_HAIR_STYLES).length * OFFICE_HAIR_COLORS.length * Object.keys(OFFICE_OUTFITS).length * Object.keys(OFFICE_BOTTOMS).length * Object.keys(OFFICE_SHOES).length * 2 ** Object.keys(OFFICE_ACCESSORIES).length;
}

// ── Room themes ─────────────────────────────────────────────────────────────

export type OfficeThemeId = 'modern' | 'kayu' | 'industrial' | 'tropis' | 'malam';
export type OfficeTheme = {
  label: string;
  description: string;
  /** Multiplies every floor texture (white = as drawn). */
  floorTint: string;
  wall: string;
  partition: string;
  wood: string;
  woodDark: string;
  fabric: string;
  accent: string;
  trim: string;
  /** Scene background. */
  sky: string;
};
export const OFFICE_THEMES: Record<OfficeThemeId, OfficeTheme> = {
  modern: { label: 'Modern', description: 'Abu terang, kayu muda, aksen lime Vantor', floorTint: '#FFFFFF', wall: '#E7E2D8', partition: '#D9D3C7', wood: '#C9A27A', woodDark: '#8B5E34', fabric: '#4B5A70', accent: '#A3D30F', trim: '#B5B9C7', sky: '#1A2030' },
  kayu: { label: 'Kayu hangat', description: 'Parket, dinding krem, kain cokelat', floorTint: '#F2DCC0', wall: '#F1E6D6', partition: '#E2D3BC', wood: '#8A5A35', woodDark: '#5A3B22', fabric: '#7A5A44', accent: '#E0A23B', trim: '#D8C4A8', sky: '#231B14' },
  industrial: { label: 'Industrial', description: 'Semen, bata abu, aksen oranye', floorTint: '#C9CCD1', wall: '#B7B2AA', partition: '#9EA2A9', wood: '#5B4636', woodDark: '#3A2C22', fabric: '#3A4150', accent: '#E2562B', trim: '#6B6F76', sky: '#16181C' },
  tropis: { label: 'Tropis', description: 'Rotan, hijau daun, lantai pasir', floorTint: '#F4EEDC', wall: '#DCEFE3', partition: '#C7DCCB', wood: '#B0874F', woodDark: '#7A5A30', fabric: '#3D7A68', accent: '#2F9E6E', trim: '#C7DCCB', sky: '#102019' },
  malam: { label: 'Malam', description: 'Gelap dan tenang, lampu menyala', floorTint: '#6F7890', wall: '#3A4456', partition: '#323B4B', wood: '#5A4636', woodDark: '#3A2C22', fabric: '#1E2633', accent: '#C6EA1E', trim: '#4A5568', sky: '#080B10' },
};
export const OFFICE_THEME_IDS = Object.keys(OFFICE_THEMES) as OfficeThemeId[];
