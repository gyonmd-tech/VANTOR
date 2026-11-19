'use client';
/* eslint-disable react-hooks/immutability -- three.js objects built once are moved every frame inside useFrame (R3F's imperative loop), never during render. */

import { useMemo, type RefObject } from 'react';
import * as THREE from 'three';
import { useFrame } from '@react-three/fiber';
import { spot, type Positions } from './positions';
import type { Seat } from './furniture';
import {
  OFFICE_ANCHORS,
  OFFICE_BOTTOMS,
  OFFICE_HAIR_COLORS,
  OFFICE_LOOK_PRESETS,
  OFFICE_OUTFITS,
  OFFICE_ROLES,
  OFFICE_ROUTINES,
  OFFICE_SHOES,
  OFFICE_SKIN_TONES,
  officeCrowdLook,
  officeRole,
  wibHour,
  type OfficeLook,
  type OfficeRoleId,
  type OfficeSceneState,
} from '@vantor/contracts';

/** A person built from boxes (ADR-033 §3) from a skin (office-look), with limbs we can swing. */
type Rig = {
  root: THREE.Group;
  legL: THREE.Group;
  legR: THREE.Group;
  armL: THREE.Group;
  armR: THREE.Group;
  carry: THREE.Mesh;
};

const geoCache = new Map<string, THREE.BoxGeometry>();
const matCache = new Map<string, THREE.MeshLambertMaterial>();
const geo = (w: number, h: number, d: number) => {
  const k = `${w}|${h}|${d}`;
  if (!geoCache.has(k)) geoCache.set(k, new THREE.BoxGeometry(w, h, d));
  return geoCache.get(k)!;
};
const mat = (c: string) => {
  if (!matCache.has(c)) matCache.set(c, new THREE.MeshLambertMaterial({ color: c }));
  return matCache.get(c)!;
};
function part(
  parent: THREE.Object3D,
  w: number,
  h: number,
  d: number,
  c: string,
  x: number,
  y: number,
  z: number,
) {
  const m = new THREE.Mesh(geo(w, h, d), mat(c));
  m.position.set(x, y, z);
  // People cast no shadow: the shadow map is refreshed a few times a second (ShadowPacer).
  parent.add(m);
  return m;
}

export function buildPerson(look: OfficeLook): Rig {
  const root = new THREE.Group();
  const skin = OFFICE_SKIN_TONES[look.skin] ?? OFFICE_SKIN_TONES[2];
  const hc: string = OFFICE_HAIR_COLORS[look.hairColor] ?? OFFICE_HAIR_COLORS[0];
  const top = OFFICE_OUTFITS[look.outfit];
  const bottom = OFFICE_BOTTOMS[look.bottom];
  const shoes = OFFICE_SHOES[look.shoes].color;
  const has = (a: OfficeLook['acc'][number]) => look.acc.includes(a);
  const limb = (x: number, y: number) => {
    const g = new THREE.Group();
    g.position.set(x, y, 0);
    root.add(g);
    return g;
  };
  // Legs & shoes
  const legL = limb(-0.22, 0.95);
  const legR = limb(0.22, 0.95);
  for (const g of [legL, legR]) {
    part(g, 0.36, 0.95, 0.4, bottom.color, 0, -0.47, 0);
    part(g, 0.38, 0.18, 0.5, shoes, 0, -0.86, 0.05);
    if (look.shoes === 'safety') part(g, 0.39, 0.06, 0.12, '#f2c230', 0, -0.8, 0.27);
  }
  if (bottom.skirt) part(root, 1.0, 0.8, 0.62, bottom.color, 0, 0.62, 0);
  // Torso & outfit details (the front faces +z)
  part(root, 0.95, 1.05, 0.55, top.body, 0, 1.47, 0);
  const front = (w: number, h: number, c: string, x: number, y: number) =>
    part(root, w, h, 0.04, c, x, y, 0.29);
  switch (look.outfit) {
    case 'putih':
    case 'biru':
    case 'hrd':
    case 'polo':
      part(root, 0.6, 0.14, 0.57, top.detail, 0, 1.94, 0);
      if (look.outfit === 'polo') front(0.18, 0.18, top.detail, 0.24, 1.72);
      else front(0.06, 0.8, top.detail, 0, 1.5);
      break;
    case 'jas':
    case 'blazer':
      front(0.3, 1.0, '#f4f5f8', 0, 1.5);
      front(0.12, 0.12, top.detail, 0.3, 1.75);
      break;
    case 'batik':
      for (let i = 0; i < 6; i++)
        front(0.16, 0.16, top.detail, -0.3 + (i % 3) * 0.3, 1.25 + Math.floor(i / 3) * 0.4);
      break;
    case 'gudang':
      part(root, 0.97, 1.0, 0.57, top.detail, 0, 1.48, 0);
      part(root, 0.98, 0.1, 0.58, '#e6f15a', 0, 1.3, 0);
      part(root, 0.98, 0.1, 0.58, '#e6f15a', 0, 1.65, 0);
      front(0.2, 1.0, '#2e3440', 0, 1.48);
      break;
    case 'satpam':
      part(root, 0.6, 0.14, 0.57, top.body, 0, 1.94, 0);
      for (const x of [-0.4, 0.4]) part(root, 0.22, 0.06, 0.4, top.detail, x, 2.0, 0);
      front(0.16, 0.18, top.detail, 0.25, 1.7);
      part(root, 0.97, 0.12, 0.57, '#141a22', 0, 1.05, 0);
      break;
    case 'koki':
      for (const [x, y] of [
        [-0.15, 1.75],
        [0.15, 1.75],
        [-0.15, 1.45],
        [0.15, 1.45],
      ] as const)
        front(0.08, 0.08, top.detail, x, y);
      break;
    case 'kasir':
    case 'kebersihan':
      front(0.75, 0.85, top.detail, 0, 1.3);
      break;
    case 'olahraga':
      part(root, 0.97, 0.12, 0.57, top.detail, 0, 1.6, 0);
      break;
    case 'kaos':
      front(0.4, 0.36, top.detail, 0, 1.55);
      break;
    case 'hoodie':
      front(0.6, 0.3, top.detail, 0, 1.2);
      part(root, 0.7, 0.4, 0.2, top.detail, 0, 1.95, -0.33);
      break;
    case 'sopir':
      front(0.05, 1.0, top.detail, 0, 1.47);
      part(root, 0.97, 0.12, 0.57, top.detail, 0, 1.05, 0);
      break;
  }
  // Arms
  const armL = limb(-0.62, 1.92);
  const armR = limb(0.62, 1.92);
  for (const g of [armL, armR]) {
    part(g, 0.28, 0.95, 0.32, top.body, 0, -0.42, 0);
    part(g, 0.26, 0.2, 0.3, skin, 0, -0.95, 0);
  }
  // Head & face
  part(root, 0.82, 0.78, 0.78, skin, 0, 2.42, 0);
  part(root, 0.12, 0.14, 0.04, '#1b1e26', -0.18, 2.47, 0.4);
  part(root, 0.12, 0.14, 0.04, '#1b1e26', 0.18, 2.47, 0.4);
  part(root, 0.26, 0.06, 0.04, '#9a4a3a', 0, 2.22, 0.4);
  // Hair or head cover
  const H = (w: number, h: number, d: number, x: number, y: number, z: number, c = hc) =>
    part(root, w, h, d, c, x, y, z);
  switch (look.hair) {
    case 'cepak':
      H(0.84, 0.12, 0.8, 0, 2.86, 0);
      break;
    case 'pendek':
      H(0.86, 0.26, 0.82, 0, 2.86, 0);
      H(0.86, 0.5, 0.16, 0, 2.6, -0.36);
      break;
    case 'samping':
      H(0.86, 0.24, 0.82, 0, 2.86, 0);
      H(0.32, 0.24, 0.84, -0.28, 2.74, 0.01);
      H(0.86, 0.45, 0.16, 0, 2.6, -0.36);
      break;
    case 'ikal':
      H(1.0, 0.42, 0.96, 0, 2.9, -0.02);
      H(0.14, 0.6, 0.8, -0.47, 2.55, -0.04);
      H(0.14, 0.6, 0.8, 0.47, 2.55, -0.04);
      break;
    case 'panjang':
      H(0.88, 0.26, 0.84, 0, 2.86, 0);
      H(0.88, 1.15, 0.2, 0, 2.2, -0.4);
      H(0.12, 0.9, 0.5, -0.45, 2.35, -0.12);
      H(0.12, 0.9, 0.5, 0.45, 2.35, -0.12);
      break;
    case 'kuncir':
      H(0.86, 0.26, 0.82, 0, 2.86, 0);
      H(0.86, 0.4, 0.14, 0, 2.62, -0.37);
      H(0.24, 0.7, 0.24, 0, 2.35, -0.55);
      break;
    case 'sanggul':
      H(0.86, 0.26, 0.82, 0, 2.86, 0);
      H(0.86, 0.4, 0.14, 0, 2.62, -0.37);
      H(0.42, 0.38, 0.36, 0, 2.95, -0.42);
      break;
    case 'botak':
      break;
    case 'hijab':
    case 'hijab-sport':
      H(0.96, 0.24, 0.9, 0, 2.9, -0.02);
      H(0.1, 0.84, 0.86, -0.46, 2.45, -0.02);
      H(0.1, 0.84, 0.86, 0.46, 2.45, -0.02);
      H(0.96, 0.95, 0.12, 0, 2.42, -0.44);
      H(0.96, 0.24, 0.9, 0, 2.0, 0);
      if (look.hair === 'hijab') H(1.06, 0.55, 0.64, 0, 1.78, 0);
      break;
    case 'topi':
      H(0.92, 0.34, 0.88, 0, 2.92, 0, look.outfit === 'sopir' ? '#b42318' : '#1e2a4a');
      H(0.92, 0.08, 0.34, 0, 2.78, 0.54, look.outfit === 'sopir' ? '#b42318' : '#1e2a4a');
      break;
    case 'peci':
      H(0.86, 0.32, 0.8, 0, 2.94, 0, '#141a22');
      break;
  }
  if (look.outfit === 'koki') {
    part(root, 0.9, 0.7, 0.86, '#f4f5f8', 0, 3.18, 0);
    part(root, 0.92, 0.12, 0.88, '#e4e7ed', 0, 2.86, 0);
  }
  // Accessories
  if (has('helm')) {
    part(root, 0.96, 0.38, 0.92, '#f2c230', 0, 2.96, 0);
    part(root, 1.04, 0.06, 1.0, '#f2c230', 0, 2.78, 0.02);
  }
  if (has('kacamata')) part(root, 0.64, 0.1, 0.04, '#1b1e26', 0, 2.5, 0.42);
  if (has('masker')) part(root, 0.62, 0.3, 0.04, '#9cc7e8', 0, 2.24, 0.41);
  if (has('headset')) {
    part(root, 0.9, 0.08, 0.14, '#141a22', 0, 2.94, 0);
    part(root, 0.1, 0.3, 0.26, '#141a22', -0.46, 2.45, 0);
    part(root, 0.1, 0.3, 0.26, '#141a22', 0.46, 2.45, 0);
    part(root, 0.05, 0.05, 0.36, '#141a22', 0.38, 2.24, 0.22);
  }
  if (has('earphone')) {
    part(root, 0.08, 0.1, 0.08, '#f4f5f8', -0.43, 2.4, 0.08);
    part(root, 0.08, 0.1, 0.08, '#f4f5f8', 0.43, 2.4, 0.08);
    part(root, 0.03, 0.6, 0.03, '#f4f5f8', -0.38, 1.95, 0.2);
  }
  if (has('idcard')) {
    part(root, 0.04, 0.4, 0.03, '#2f6fdb', -0.12, 1.75, 0.3);
    part(root, 0.04, 0.4, 0.03, '#2f6fdb', 0.12, 1.75, 0.3);
    part(root, 0.24, 0.32, 0.03, '#f4f5f8', 0, 1.42, 0.31);
    part(root, 0.2, 0.08, 0.03, '#a3d30f', 0, 1.5, 0.32);
  }
  if (has('dasi')) part(root, 0.14, 0.62, 0.04, '#d63b3b', 0, 1.6, 0.3);
  if (has('clipboard')) {
    part(root, 0.5, 0.65, 0.06, '#8a5a35', 0.22, 1.4, 0.34);
    part(root, 0.4, 0.5, 0.02, '#f7f7f4', 0.22, 1.38, 0.38);
  }
  if (has('tas')) {
    part(root, 0.25, 0.7, 0.6, '#7a4a2a', 0.66, 1.2, 0);
    part(root, 0.08, 1.1, 0.06, '#7a4a2a', 0.3, 1.6, 0.3);
  }
  if (has('ht')) {
    part(root, 0.18, 0.36, 0.12, '#141a22', -0.45, 1.08, 0.18);
    part(root, 0.04, 0.2, 0.04, '#141a22', -0.42, 1.36, 0.18);
  }
  if (has('handuk')) {
    part(root, 1.0, 0.12, 0.62, '#f4f5f8', 0, 1.98, 0);
    part(root, 0.2, 0.5, 0.04, '#f4f5f8', -0.25, 1.7, 0.31);
    part(root, 0.2, 0.5, 0.04, '#f4f5f8', 0.25, 1.7, 0.31);
  }
  if (has('peluit')) {
    part(root, 0.03, 0.4, 0.03, '#c6ea1e', 0, 1.78, 0.3);
    part(root, 0.14, 0.1, 0.08, '#c9ced8', 0, 1.56, 0.32);
  }
  if (has('jam')) part(armL, 0.3, 0.1, 0.34, '#141a22', 0, -0.78, 0);
  const carry = part(root, 0.8, 0.6, 0.6, '#c98a4b', 0, 2.1, 0.55);
  carry.visible = false;
  return { root, legL, legR, armL, armR, carry };
}

function walk(p: Rig, moving: boolean, t: number) {
  const a = moving ? Math.sin(t * 10) * 0.6 : 0;
  p.legL.rotation.x = a;
  p.legR.rotation.x = -a;
  p.armL.rotation.x = -a * 0.8;
  p.armR.rotation.x = p.carry.visible ? -1.2 : a * 0.8;
}
function typing(p: Rig, t: number, k: number) {
  p.armL.rotation.x = -1.1 + Math.sin(t * 12 + k) * 0.15;
  p.armR.rotation.x = -1.1 + Math.cos(t * 12 + k) * 0.15;
}
/** Seated on a chair or bench (after `place`): hips drop, thighs forward. */
function sit(p: Rig) {
  p.root.position.y = -0.22;
  p.legL.rotation.x = p.legR.rotation.x = -1.45;
}
function eat(p: Rig, t: number, k: number) {
  p.armL.rotation.x = -0.9;
  p.armR.rotation.x = -1.0 - Math.max(0, Math.sin(t * 2.4 + k)) * 0.9;
}
function run(p: Rig, t: number, k: number) {
  const a = Math.sin(t * 16 + k) * 0.95;
  p.legL.rotation.x = a;
  p.legR.rotation.x = -a;
  p.armL.rotation.x = -a * 0.9;
  p.armR.rotation.x = a * 0.9;
  p.root.position.y += Math.abs(Math.sin(t * 16 + k)) * 0.12;
}
function place(p: Rig, x: number, z: number, fx?: number, fz?: number) {
  p.root.position.set(x, 0, z);
  p.root.rotation.set(0, p.root.rotation.y, 0);
  if (fx !== undefined && fz !== undefined) p.root.rotation.y = Math.atan2(fx, fz);
}
type Pt = readonly [number, number];
function along(pts: readonly Pt[], u: number) {
  const seg: number[] = [];
  let total = 0;
  for (let i = 1; i < pts.length; i++) {
    const l = Math.hypot(pts[i]![0] - pts[i - 1]![0], pts[i]![1] - pts[i - 1]![1]);
    seg.push(l);
    total += l;
  }
  let d = Math.max(0, Math.min(1, u)) * total;
  for (let i = 0; i < seg.length; i++) {
    if (d <= seg[i]! || i === seg.length - 1) {
      const k = seg[i] ? Math.min(1, d / seg[i]!) : 0;
      const a = pts[i]!;
      const b = pts[i + 1]!;
      return {
        x: a[0] + (b[0] - a[0]) * k,
        z: a[1] + (b[1] - a[1]) * k,
        dx: b[0] - a[0],
        dz: b[1] - a[1],
      };
    }
    d -= seg[i]!;
  }
  return { x: pts[0]![0], z: pts[0]![1], dx: 0, dz: 1 };
}

/** Minutes of scene time since an ISO instant. */
const minutesSince = (at: string, since: string) => (Date.parse(at) - Date.parse(since)) / 60_000;
/** Truck timing in scene minutes: load, then drive off; on return, drive in. */
export const TRUCK = { load: 20, drive: 10 } as const;
const DOCK = OFFICE_ANCHORS.dock;
/** The salesman leaves through the lobby's front door. */
const SALES_PATH: Pt[] = [
  [33.6, 13.6],
  [38, 14.4],
  [38, 31.4],
  [38, 34],
];

/** Where the truck stands (x) for a state; null = out of sight. */
export function truckX(s: OfficeSceneState): number | null {
  const age = minutesSince(s.at, s.truck.since);
  if (s.truck.phase === 'loading') {
    if (age < TRUCK.load) return DOCK.x;
    const k = (age - TRUCK.load) / TRUCK.drive;
    return k >= 1 ? null : DOCK.x - k * k * 24;
  }
  if (s.truck.phase === 'docked' && s.truck.trip === null && s.tripsDone > 0 && age < TRUCK.drive) {
    const k = 1 - age / TRUCK.drive;
    return DOCK.x - k * k * 24;
  }
  return s.truck.phase === 'out' ? null : DOCK.x;
}

const P = OFFICE_LOOK_PRESETS;
const A1 = OFFICE_ANCHORS['attendance-1'];
const A2 = OFFICE_ANCHORS['attendance-2'];

/**
 * Everyone in the office. Roles act on the player state (truck loading, queue, meeting…); the rest
 * follow the day's routines (OF-R06) and keep the new rooms alive: desks, HR, the lobby's
 * attendance machines, canteen, gym and the cleaning round. Reads `stateRef` every frame.
 */
export function People({
  stateRef,
  seats,
  canteen,
  interview,
  positionsRef,
}: {
  stateRef: RefObject<OfficeSceneState>;
  seats: Seat[];
  canteen: Seat[];
  interview: Seat[];
  positionsRef: RefObject<Positions>;
}) {
  const cast = useMemo(() => {
    let n = 0;
    const crowd = (kind: 'office' | 'sport' | 'guest' = 'office') =>
      buildPerson(officeCrowdLook(n++, kind));
    const roles = Object.fromEntries(
      OFFICE_ROLES.map((r) => [r.id, buildPerson(r.look)]),
    ) as Record<OfficeRoleId, Rig>;
    const queue = Array.from({ length: 4 }, () => crowd('guest'));
    const staff = Array.from({ length: 14 }, () => crowd());
    const meeting = Array.from({ length: 3 }, () => crowd());
    const eaters = Array.from({ length: Math.min(16, canteen.length) }, () => crowd());
    const tappers = Array.from({ length: 4 }, () => crowd());
    const runners = Array.from({ length: 2 }, () => crowd('sport'));
    const biker = crowd('sport');
    const lifter = crowd('sport');
    const yoga = crowd('sport');
    const lounge = [crowd('guest'), crowd()];
    const shopper = crowd('guest');
    const guest = crowd('guest');
    const npc = {
      reception: buildPerson(P.resepsionis),
      satpam: buildPerson(P.satpam),
      koki: buildPerson(P.koki),
      pelatih: buildPerson(P.pelatih),
      kebersihan: buildPerson(P.kebersihan),
      stafHrd: buildPerson(P.stafHrd),
      interviewer: buildPerson(P.stafHrd),
      candidate: crowd('guest'),
    };
    const group = new THREE.Group();
    for (const p of [
      ...Object.values(roles),
      ...queue,
      ...staff,
      ...meeting,
      ...eaters,
      ...tappers,
      ...runners,
      biker,
      lifter,
      yoga,
      ...lounge,
      shopper,
      guest,
      ...Object.values(npc),
    ])
      group.add(p.root);
    for (const r of OFFICE_ROLES) place(roles[r.id], r.home.x, r.home.z, 0, 1);
    return {
      group,
      roles,
      queue,
      staff,
      meeting,
      eaters,
      tappers,
      runners,
      biker,
      lifter,
      yoga,
      lounge,
      shopper,
      guest,
      npc,
    };
  }, [canteen.length]);
  const staffSeats = useMemo(
    () => seats.filter((_, i) => i !== 2 && i % 5 !== 4).slice(0, cast.staff.length),
    [seats, cast.staff.length],
  );
  const adpSeat = seats[2] ?? {
    x: officeRole('adp').home.x,
    z: officeRole('adp').home.z,
    f: -1 as const,
  };
  const pray = useMemo(
    () =>
      staffSeats.slice(0, 2).map(
        (s, i) =>
          [
            [s.x, s.z],
            [s.x, 13.5],
            [59.5, 13.5],
            [[58.4, 60.6][i]!, OFFICE_ANCHORS.musholla.z],
          ] as Pt[],
      ),
    [staffSeats],
  );

  useFrame(({ clock }) => {
    const s = stateRef.current;
    if (!s) return;
    const t = clock.elapsedTime;
    const h = wibHour(s.at);
    const { roles: R, npc } = cast;
    const sw = Math.sin(t * 0.7);
    // Seated / standing roles
    walk(R.dir, false, t);
    R.dir.root.rotation.y = sw * 0.4;
    walk(R.pur, false, t);
    R.pur.root.rotation.y = s.critical > 0 ? Math.sin(t * 6) * 0.25 : 0;
    walk(R.fin, false, t);
    walk(R.kas, false, t);
    place(R.adp, adpSeat.x, adpSeat.z, 0, adpSeat.f);
    sit(R.adp);
    typing(R.adp, t, 0);
    walk(R.adm, false, t);
    R.adm.root.rotation.y = Math.PI + Math.sin(t * 0.6) * 0.5;
    const hrdHome = officeRole('hrd').home;
    place(R.hrd, hrdHome.x, hrdHome.z, 0, -1);
    sit(R.hrd);
    typing(R.hrd, t, 2);
    // Warehouse & driver follow the truck
    const age = minutesSince(s.at, s.truck.since);
    const loading = s.truck.phase === 'loading' && age < TRUCK.load;
    if (loading) {
      const k = (t / 1.5) % 2;
      const up = k < 1;
      const u = up ? k : 2 - k;
      place(R.gud, 8.4, 9.2 + u * 5.2, 0, up ? 1 : -1);
      R.gud.carry.visible = up;
      walk(R.gud, true, t);
    } else {
      R.gud.carry.visible = false;
      place(R.gud, 13 + sw * 2.5, 8.8, Math.cos(t * 0.7), 0);
      walk(R.gud, Math.abs(Math.cos(t * 0.7)) > 0.2, t);
    }
    const tx = truckX(s);
    R.sop.root.visible = tx === DOCK.x && !(s.truck.phase === 'loading' && age > TRUCK.load - 2);
    place(R.sop, 2.4, 14.9, 1, 0);
    walk(R.sop, false, t);
    // Salesman: out visiting customers late morning to mid-afternoon (leaves by the lobby)
    const [out0, out1] = OFFICE_ROUTINES.salesOut;
    if (h >= out0 - 0.25 && h < out0) {
      const q = along(SALES_PATH, (h - (out0 - 0.25)) / 0.25);
      R.sal.root.visible = q.z < 32.2;
      place(R.sal, q.x, q.z, q.dx, q.dz);
      walk(R.sal, true, t);
    } else if (h >= out0 && h < out1) {
      R.sal.root.visible = false;
    } else if (h >= out1 && h < out1 + 0.25) {
      const q = along(SALES_PATH, 1 - (h - out1) / 0.25);
      R.sal.root.visible = q.z < 32.2;
      place(R.sal, q.x, q.z, -q.dx, -q.dz);
      walk(R.sal, true, t);
    } else {
      R.sal.root.visible = true;
      place(R.sal, SALES_PATH[0]![0], SALES_PATH[0]![1], 0, 1);
      walk(R.sal, false, t);
    }
    // Ops manager runs the morning meeting
    const [m0, m1] = OFFICE_ROUTINES.meeting;
    const inMeeting = h >= m0 && h < m1;
    if (inMeeting) {
      place(
        R.ops,
        OFFICE_ANCHORS['meeting-screen'].x + Math.sin(t * 0.8) * 1.6,
        OFFICE_ANCHORS['meeting-screen'].z,
        Math.cos(t * 0.8),
        0.2,
      );
      walk(R.ops, Math.abs(Math.cos(t * 0.8)) > 0.2, t);
    } else {
      const home = officeRole('ops').home;
      place(R.ops, home.x + Math.sin(t * 0.4) * 0.6, home.z, 0, 1);
      walk(R.ops, false, t);
    }
    cast.meeting.forEach((p, i) => {
      p.root.visible = inMeeting;
      place(p, 34.5 + i * 1.7, 6.7, 0, -1);
      sit(p);
      p.armL.rotation.x = p.armR.rotation.x = -0.5;
    });
    // Queue at the counter
    cast.queue.forEach((p, i) => {
      p.root.visible = i < s.queue;
      place(p, OFFICE_ANCHORS.queue.x, OFFICE_ANCHORS.queue.z + i * 1.3, 0, -1);
      walk(p, false, t);
    });
    // Desks in the cubicle room; two walk to the musholla around Dzuhur
    const [d0, d1] = OFFICE_ROUTINES.dzuhur;
    // Staff on approved leave today (HRD, M10 B7): their desks stay empty.
    const away = Math.round((cast.staff.length * (s.onLeavePct ?? 0)) / 100);
    cast.staff.forEach((p, i) => {
      const seat = staffSeats[i];
      if (!seat || i >= cast.staff.length - away) return void (p.root.visible = false);
      p.root.visible = true;
      let u = -1;
      if (i < 2) {
        if (h >= d0 && h < d0 + 0.4) u = (h - d0) / 0.4;
        else if (h >= d0 + 0.4 && h < d1 - 0.4) u = 1;
        else if (h >= d1 - 0.4 && h < d1) u = 1 - (h - (d1 - 0.4)) / 0.4;
      }
      if (u < 0) {
        place(p, seat.x, seat.z, 0, seat.f);
        sit(p);
        typing(p, t, i * 1.7);
        return;
      }
      const q = along(pray[i]!, u);
      const back = h >= d1 - 0.4;
      place(p, q.x, q.z, u === 1 ? 0 : back ? -q.dx : q.dx, u === 1 ? -1 : back ? -q.dz : q.dz);
      walk(p, u > 0 && u < 1, t);
    });
    // HR: a second desk, and an interview behind frosted glass
    place(npc.stafHrd, 62.2, 5.5, 0, -1);
    sit(npc.stafHrd);
    typing(npc.stafHrd, t, 4);
    const [iv, cd] = interview;
    if (iv && cd) {
      place(npc.interviewer, iv.x, iv.z, 0, iv.f);
      sit(npc.interviewer);
      npc.interviewer.armR.rotation.x = -0.8 + Math.sin(t * 1.5) * 0.3;
      place(npc.candidate, cd.x, cd.z, Math.sin(t * 7) * 0.05, cd.f);
      sit(npc.candidate);
      npc.candidate.armL.rotation.x = npc.candidate.armR.rotation.x = -0.7;
    }
    // Lobby: reception, security, and people clocking in at the two machines
    place(npc.reception, 37.5, 17.3, 0, 1);
    walk(npc.reception, false, t);
    npc.reception.root.rotation.y = Math.sin(t * 0.5) * 0.3;
    place(npc.satpam, 42.6, 26.4, -1, 0.3);
    walk(npc.satpam, false, t);
    cast.tappers.forEach((p, i) => {
      const m = i % 2 ? A2 : A1;
      const u = ((t + i * 3.1) / 12) % 1;
      const door: Pt = [m.x + (i % 2 ? 0.6 : -0.6), 31.6];
      const out: Pt = [m.x, 14.4];
      p.root.visible = u < 0.94;
      if (u < 0.35) {
        const q = along([door, [m.x, m.z + 0.9]], u / 0.35);
        place(p, q.x, q.z, q.dx, q.dz);
        walk(p, true, t);
      } else if (u < 0.5) {
        place(p, m.x, m.z + 0.9, 0, -1);
        walk(p, false, t);
        p.armR.rotation.x = -1.5;
      } else {
        const q = along([[m.x, m.z + 0.9], [m.x + 0.8, m.z - 1], out], (u - 0.5) / 0.44);
        place(p, q.x, q.z, q.dx, q.dz);
        walk(p, true, t);
      }
    });
    place(cast.guest, 33.4, 21, 1, 0);
    sit(cast.guest);
    // Canteen: busy around lunch, a few at other times; the cook works the counter
    const lunch = h >= 11.75 && h < 13.25;
    cast.eaters.forEach((p, i) => {
      const seat = canteen[i]!;
      p.root.visible = lunch || i % 5 === 0;
      place(p, seat.x, seat.z, 0, seat.f);
      sit(p);
      eat(p, t, i);
    });
    const ck = (Math.sin(t * 0.5) + 1) / 2;
    place(npc.koki, 45.6 + ck * 6.8, 15.0, Math.cos(t * 0.5) * 0.2, 1);
    walk(npc.koki, Math.abs(Math.cos(t * 0.5)) > 0.4, t);
    // Gym
    cast.runners.forEach((p, i) => {
      place(p, [45.6, 47.6][i]!, 27.2, 0, -1);
      run(p, t, i * 1.3);
      p.root.position.y += 0.33;
    });
    place(cast.biker, 52.2, 27.2, 0, -1);
    sit(cast.biker);
    cast.biker.root.position.y += 0.35;
    cast.biker.legL.rotation.x = -1.2 + Math.sin(t * 6) * 0.4;
    cast.biker.legR.rotation.x = -1.2 - Math.sin(t * 6) * 0.4;
    cast.biker.armL.rotation.x = cast.biker.armR.rotation.x = -1.2;
    place(cast.lifter, 47.4, 29.9, 0, 1);
    walk(cast.lifter, false, t);
    cast.lifter.armL.rotation.x = -0.4 - Math.max(0, Math.sin(t * 2.2)) * 1.6;
    cast.lifter.armR.rotation.x = -0.4 - Math.max(0, Math.sin(t * 2.2 + Math.PI)) * 1.6;
    place(cast.yoga, 53.3, 30.6, 0, 1);
    walk(cast.yoga, false, t);
    cast.yoga.armL.rotation.x = cast.yoga.armR.rotation.x = -2.9 + Math.sin(t * 0.8) * 0.2;
    cast.yoga.armL.rotation.z = -0.3;
    cast.yoga.armR.rotation.z = 0.3;
    place(npc.pelatih, 51, 28.6, -1, 0.2);
    walk(npc.pelatih, false, t);
    npc.pelatih.armR.rotation.x = -0.6 + Math.sin(t * 2) * 0.4;
    // Cleaning round in front of the cubicles (only door signs show who is inside)
    const cl = (Math.sin(t * 0.35) + 1) / 2;
    place(npc.kebersihan, 57 + cl * 4.5, 23.3, Math.cos(t * 0.35), 0);
    walk(npc.kebersihan, Math.abs(Math.cos(t * 0.35)) > 0.3, t * 0.6);
    npc.kebersihan.armL.rotation.x = npc.kebersihan.armR.rotation.x = -0.7 + Math.sin(t * 3) * 0.2;
    // Lounge & store
    place(cast.lounge[0]!, 24.4, 26.6, 0, 1);
    sit(cast.lounge[0]!);
    cast.lounge[0]!.armR.rotation.x = -0.6 + Math.sin(t * 1.4) * 0.4;
    place(cast.lounge[1]!, 25.6, 30, 0, -1);
    sit(cast.lounge[1]!);
    const bk = (Math.sin(t * 0.5) + 1) / 2;
    place(cast.shopper, 29.8, 14.6 + bk * 6.8, 0, Math.cos(t * 0.5) > 0 ? 1 : -1);
    walk(cast.shopper, Math.abs(Math.cos(t * 0.5)) > 0.15, t);

    for (const r of OFFICE_ROLES) {
      const sp = spot(positionsRef.current, r.id);
      sp.on = R[r.id].root.visible;
      sp.p.copy(R[r.id].root.position);
    }
  });

  return <primitive object={cast.group} />;
}
