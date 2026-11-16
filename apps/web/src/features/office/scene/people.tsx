'use client';
/* eslint-disable react-hooks/immutability -- three.js objects built once are moved every frame inside useFrame (R3F's imperative loop), never during render. */

import { useMemo, useRef, type RefObject } from 'react';
import * as THREE from 'three';
import { useFrame } from '@react-three/fiber';
import { OFFICE_ANCHORS, OFFICE_ROLES, OFFICE_ROUTINES, officeRole, wibHour, type OfficeAccessory, type OfficeRoleId, type OfficeSceneState } from '@vantor/contracts';

/** A person built from boxes (ADR-033 §3), with limbs we can swing. */
type Look = { shirt: string; hair: string | null; hat: string | null; accessory: OfficeAccessory };
type Rig = { root: THREE.Group; legL: THREE.Group; legR: THREE.Group; armL: THREE.Group; armR: THREE.Group; carry: THREE.Mesh };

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
function part(parent: THREE.Object3D, w: number, h: number, d: number, c: string, x: number, y: number, z: number) {
  const m = new THREE.Mesh(geo(w, h, d), mat(c));
  m.position.set(x, y, z);
  m.castShadow = true;
  parent.add(m);
  return m;
}

export function buildPerson(look: Look): Rig {
  const root = new THREE.Group();
  const skin = '#f0c39a';
  const pants = '#2a2f3a';
  const limb = (x: number, y: number) => {
    const g = new THREE.Group();
    g.position.set(x, y, 0);
    root.add(g);
    return g;
  };
  const legL = limb(-0.22, 0.95);
  const legR = limb(0.22, 0.95);
  for (const g of [legL, legR]) {
    part(g, 0.36, 0.95, 0.4, pants, 0, -0.47, 0);
    part(g, 0.38, 0.18, 0.48, '#14161c', 0, -0.86, 0.04);
  }
  part(root, 0.95, 1.05, 0.55, look.shirt, 0, 1.47, 0);
  const armL = limb(-0.62, 1.92);
  const armR = limb(0.62, 1.92);
  for (const g of [armL, armR]) {
    part(g, 0.28, 0.95, 0.32, look.shirt, 0, -0.42, 0);
    part(g, 0.26, 0.2, 0.3, skin, 0, -0.95, 0);
  }
  part(root, 0.82, 0.78, 0.78, skin, 0, 2.42, 0);
  part(root, 0.12, 0.14, 0.04, '#1b1e26', -0.18, 2.45, 0.4);
  part(root, 0.12, 0.14, 0.04, '#1b1e26', 0.18, 2.45, 0.4);
  if (look.hat) {
    part(root, 0.92, 0.34, 0.88, look.hat, 0, 2.92, 0);
    part(root, 0.92, 0.08, 0.32, look.hat, 0, 2.78, 0.52);
  } else {
    part(root, 0.86, 0.26, 0.82, look.hair ?? '#2b1d14', 0, 2.86, 0);
    part(root, 0.86, 0.5, 0.16, look.hair ?? '#2b1d14', 0, 2.6, -0.36);
  }
  switch (look.accessory) {
    case 'tie':
      part(root, 0.14, 0.6, 0.04, '#d63b3b', 0, 1.6, 0.29);
      break;
    case 'clipboard':
      part(root, 0.5, 0.65, 0.06, '#f7f7f4', 0.22, 1.4, 0.33);
      part(root, 0.2, 0.08, 0.08, '#9aa1a8', 0.22, 1.74, 0.35);
      break;
    case 'glasses':
      part(root, 0.62, 0.1, 0.04, '#1b1e26', 0, 2.5, 0.42);
      break;
    case 'apron':
      part(root, 0.8, 0.85, 0.04, '#e64b3c', 0, 1.35, 0.29);
      break;
    case 'vest':
      part(root, 0.97, 0.12, 0.57, '#e6f15a', 0, 1.3, 0);
      part(root, 0.97, 0.12, 0.57, '#e6f15a', 0, 1.65, 0);
      break;
    case 'bag':
      part(root, 0.25, 0.7, 0.6, '#7a4a2a', 0.66, 1.2, 0);
      break;
  }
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
  p.legL.rotation.x = p.legR.rotation.x = 0;
  p.armL.rotation.x = -1.1 + Math.sin(t * 12 + k) * 0.15;
  p.armR.rotation.x = -1.1 + Math.cos(t * 12 + k) * 0.15;
}
function place(p: Rig, x: number, z: number, fx?: number, fz?: number) {
  p.root.position.set(x, 0, z);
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
      return { x: a[0] + (b[0] - a[0]) * k, z: a[1] + (b[1] - a[1]) * k, dx: b[0] - a[0], dz: b[1] - a[1] };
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
const SALES_PATH: Pt[] = [[33.6, 10.6], [36, 12.8], [34, 23.2], [18, 23.2], [10, 19.5], [-3, 19.5]];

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

const CUSTOMERS: Look[] = ['#3ddc84', '#e0a21b', '#8a4fd8', '#2f6fdb'].map((shirt, i) => ({ shirt, hair: ['#14161c', '#7a4a2a', '#2b1d14', '#c9c9c9'][i]!, hat: null, accessory: null }));
const STAFF: Look[] = ['#0ea5e9', '#84cc16', '#e11d48', '#6366f1', '#14b8a6'].map((shirt, i) => ({ shirt, hair: ['#2b1d14', '#14161c', '#6b3f1f', '#3a2a1e', '#c9c9c9'][i]!, hat: null, accessory: null }));
const MEETING: Look[] = ['#0f766e', '#b45309', '#4338ca'].map((shirt) => ({ shirt, hair: '#14161c', hat: null, accessory: null }));

/**
 * Everyone in the office. Roles act on the player state (truck loading, queue, meeting…); the rest
 * follow the day's routines (OF-R06). Reads `stateRef` every frame — no React re-render per frame.
 */
export function People({ stateRef, seats, onRolePositions }: { stateRef: RefObject<OfficeSceneState>; seats: [number, number][]; onRolePositions?: (p: Partial<Record<OfficeRoleId, THREE.Vector3 | null>>) => void }) {
  const cast = useMemo(() => {
    const roles = Object.fromEntries(OFFICE_ROLES.map((r) => [r.id, buildPerson(r.outfit)])) as Record<OfficeRoleId, Rig>;
    const queue = CUSTOMERS.map(buildPerson);
    const staff = STAFF.map(buildPerson);
    const meeting = MEETING.map(buildPerson);
    const shopper = buildPerson({ shirt: '#ff6b9a', hair: '#5a3a22', hat: null, accessory: null });
    const barista = buildPerson({ shirt: '#f59e0b', hair: '#3a2a1e', hat: null, accessory: null });
    const reception = buildPerson({ shirt: '#5b3fd9', hair: '#14161c', hat: null, accessory: 'tie' });
    const guest = buildPerson({ shirt: '#64748b', hair: '#c9c9c9', hat: null, accessory: 'bag' });
    const group = new THREE.Group();
    for (const p of [...Object.values(roles), ...queue, ...staff, ...meeting, shopper, barista, reception, guest]) group.add(p.root);
    for (const r of OFFICE_ROLES) place(roles[r.id], r.home.x, r.home.z, 0, 1);
    queue.forEach((p, i) => place(p, OFFICE_ANCHORS.queue.x, OFFICE_ANCHORS.queue.z + i * 1.3, 0, -1));
    meeting.forEach((p, i) => place(p, [34.5, 37.9, 39.6][i]!, 6.4, 0, -1));
    place(reception, 37, 16.5, 0, 1);
    place(guest, 34, 22.4, 0, 1);
    return { group, roles, queue, staff, meeting, shopper, barista, reception, guest };
  }, []);
  const staffSeats = useMemo(() => [0, 2, 4, 6, 7].map((i) => seats[i] ?? seats[0]!), [seats]);
  const adpSeat = seats[1] ?? officeRole('adp').home;
  const pray = useMemo(() => staffSeats.slice(0, 2).map((s, i) => [[s[0], s[1]], [s[0], 12.6], [43.5, 10.5], [43.6, 5.4], [47.6, 4.8], [[49.3, 50.7][i]!, OFFICE_ANCHORS.musholla.z]] as Pt[]), [staffSeats]);
  const tmp = useRef(new THREE.Vector3());

  useFrame(({ clock }) => {
    const s = stateRef.current;
    if (!s) return;
    const t = clock.elapsedTime;
    const h = wibHour(s.at);
    const { roles: R } = cast;
    const sw = Math.sin(t * 0.7);
    // Seated / standing roles
    walk(R.dir, false, t);
    R.dir.root.rotation.y = sw * 0.4;
    walk(R.pur, false, t);
    R.pur.root.rotation.y = s.critical > 0 ? Math.sin(t * 6) * 0.25 : 0;
    walk(R.fin, false, t);
    walk(R.kas, false, t);
    place(R.adp, adpSeat[0] ?? 45.4, adpSeat[1] ?? 15.95, 0, -1);
    typing(R.adp, t, 0);
    walk(R.adm, false, t);
    R.adm.root.rotation.y = Math.PI + Math.sin(t * 0.6) * 0.5;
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
    // Salesman: out visiting customers late morning to mid-afternoon
    const [out0, out1] = OFFICE_ROUTINES.salesOut;
    if (h >= out0 - 0.25 && h < out0) {
      const q = along(SALES_PATH, (h - (out0 - 0.25)) / 0.25);
      R.sal.root.visible = q.x > -1;
      place(R.sal, q.x, q.z, q.dx, q.dz);
      walk(R.sal, true, t);
    } else if (h >= out0 && h < out1) {
      R.sal.root.visible = false;
    } else if (h >= out1 && h < out1 + 0.25) {
      const q = along(SALES_PATH, 1 - (h - out1) / 0.25);
      R.sal.root.visible = q.x > -1;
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
      place(R.ops, OFFICE_ANCHORS['meeting-screen'].x + Math.sin(t * 0.8) * 1.6, OFFICE_ANCHORS['meeting-screen'].z, Math.cos(t * 0.8), 0.2);
      walk(R.ops, Math.abs(Math.cos(t * 0.8)) > 0.2, t);
    } else {
      const home = officeRole('ops').home;
      place(R.ops, home.x + Math.sin(t * 0.4) * 0.6, home.z, 0, 1);
      walk(R.ops, false, t);
    }
    cast.meeting.forEach((p) => {
      p.root.visible = inMeeting;
      walk(p, false, t);
    });
    // Queue at the counter
    cast.queue.forEach((p, i) => {
      p.root.visible = i < s.queue;
      walk(p, false, t);
    });
    // Office staff type; two walk to the musholla around Dzuhur
    const [d0, d1] = OFFICE_ROUTINES.dzuhur;
    cast.staff.forEach((p, i) => {
      let u = -1;
      if (i < 2) {
        if (h >= d0 && h < d0 + 0.4) u = (h - d0) / 0.4;
        else if (h >= d0 + 0.4 && h < d1 - 0.4) u = 1;
        else if (h >= d1 - 0.4 && h < d1) u = 1 - (h - (d1 - 0.4)) / 0.4;
      }
      if (u < 0) {
        place(p, staffSeats[i]![0], staffSeats[i]![1], 0, -1);
        typing(p, t, i * 1.7);
        return;
      }
      const q = along(pray[i]!, u);
      const back = h >= d1 - 0.4;
      place(p, q.x, q.z, u === 1 ? 0 : back ? -q.dx : q.dx, u === 1 ? -1 : back ? -q.dz : q.dz);
      walk(p, u > 0 && u < 1, t);
    });
    // Ambience
    const bk = (Math.sin(t * 0.5) + 1) / 2;
    place(cast.shopper, 29.8, 14.6 + bk * 6.8, 0, Math.cos(t * 0.5) > 0 ? 1 : -1);
    walk(cast.shopper, Math.abs(Math.cos(t * 0.5)) > 0.15, t);
    const pk = (Math.sin(t * 0.6) + 1) / 2;
    place(cast.barista, 43.4 + pk * 1.4, 1.7 + pk * 2.4, Math.cos(t * 0.6), Math.cos(t * 0.6));
    walk(cast.barista, Math.abs(Math.cos(t * 0.6)) > 0.2, t);
    walk(cast.reception, false, t);
    walk(cast.guest, false, t);

    if (onRolePositions) {
      const out: Partial<Record<OfficeRoleId, THREE.Vector3 | null>> = {};
      for (const r of OFFICE_ROLES) {
        const p = R[r.id];
        out[r.id] = p.root.visible ? tmp.current.copy(p.root.position).clone() : null;
      }
      onRolePositions(out);
    }
  });

  return <primitive object={cast.group} />;
}
