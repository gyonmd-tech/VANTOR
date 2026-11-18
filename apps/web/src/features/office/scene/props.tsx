'use client';
/* eslint-disable react-hooks/immutability -- three.js objects built once are moved every frame inside useFrame (R3F's imperative loop), never during render. */

import { useMemo, type RefObject } from 'react';
import * as THREE from 'three';
import { useFrame } from '@react-three/fiber';
import { OFFICE_ANCHORS, type OfficeSceneState } from '@vantor/contracts';
import { truckX } from './people';
import { spot, type Positions } from './positions';

const box = (
  g: THREE.Object3D,
  w: number,
  h: number,
  d: number,
  c: string,
  x: number,
  y: number,
  z: number,
  glow = false,
) => {
  const m = new THREE.Mesh(
    new THREE.BoxGeometry(w, h, d),
    new THREE.MeshLambertMaterial({
      color: c,
      emissive: glow ? c : '#000000',
      emissiveIntensity: glow ? 0.7 : 0,
    }),
  );
  m.position.set(x, y, z);
  m.castShadow = m.receiveShadow = true;
  g.add(m);
  return m;
};

/** The company truck (faces the gate): loads at the dock, leaves on TRIP_DEPARTED, returns on TRIP_RETURNED. */
export function Truck({
  stateRef,
  positionsRef,
}: {
  stateRef: RefObject<OfficeSceneState>;
  positionsRef: RefObject<Positions>;
}) {
  const g = useMemo(() => {
    const t = new THREE.Group();
    box(t, 8.2, 0.4, 2.6, '#2a2f3a', 1, 0.8, 0);
    box(t, 6, 3, 3, '#f1f1ec', 0, 2.5, 0);
    box(t, 6.04, 0.5, 3.04, '#5b3fd9', 0, 3.2, 0);
    box(t, 2.2, 2.3, 2.9, '#d63b3b', 4.1, 2.15, 0);
    box(t, 0.1, 1, 2.4, '#8fd0ff', 5.22, 2.6, 0);
    for (const x of [-2, 1, 4])
      for (const z of [-1.45, 1.45]) box(t, 1, 1, 0.4, '#1b1e26', x, 0.5, z);
    t.rotation.y = Math.PI;
    return t;
  }, []);
  useFrame(() => {
    const s = stateRef.current;
    const x = s ? truckX(s) : OFFICE_ANCHORS.dock.x;
    g.visible = x !== null && x > -12;
    if (x !== null) g.position.set(x, 0, OFFICE_ANCHORS.dock.z);
    const sp = spot(positionsRef.current, 'truck');
    sp.on = g.visible;
    sp.p.copy(g.position);
  });
  return <primitive object={g} />;
}

/** POs waiting: paper on the Purchasing desk; products under minimum: its red lamp blinks. */
export function DeskSignals({
  stateRef,
  reduced,
}: {
  stateRef: RefObject<OfficeSceneState>;
  reduced: boolean;
}) {
  const { group, papers, lamp, on, off } = useMemo(() => {
    const group = new THREE.Group();
    const papers = Array.from({ length: 6 }, (_, i) =>
      box(group, 0.7, 0.08, 0.9, i % 2 ? '#e8e8e2' : '#fbfbf8', 19.5, 1.21 + i * 0.09, 4.9),
    );
    const on = new THREE.MeshLambertMaterial({
      color: '#ff3b30',
      emissive: '#ff3b30',
      emissiveIntensity: 0.9,
    });
    const off = new THREE.MeshLambertMaterial({ color: '#5a1a17' });
    const lamp = new THREE.Mesh(new THREE.BoxGeometry(0.3, 0.3, 0.3), off);
    lamp.position.set(22.2, 1.35, 4.4);
    group.add(lamp);
    return { group, papers, lamp, on, off };
  }, []);
  useFrame(({ clock }) => {
    const s = stateRef.current;
    if (!s) return;
    papers.forEach((p, i) => (p.visible = i < Math.min(6, s.poPending)));
    lamp.material = s.critical > 0 && (reduced || Math.floor(clock.elapsedTime * 3) % 2) ? on : off;
  });
  return <primitive object={group} />;
}

/** The Direktur's wall screen: revenue, receipts, trips done — bars grow through the day. */
export function KpiScreen({ stateRef }: { stateRef: RefObject<OfficeSceneState> }) {
  const { group, bars } = useMemo(() => {
    const group = new THREE.Group();
    const bars = ['#3ddc84', '#f5c542', '#ff6b5e'].map((c, i) =>
      box(group, 0.8, 1, 0.08, c, 27.2 + i * 1.3, 2, 0.2, true),
    );
    return { group, bars };
  }, []);
  useFrame(() => {
    const k = stateRef.current?.kpi;
    const v = [
      k ? Number(k.revenue) / 4e8 : 0.1,
      k ? k.receipts / 2000 : 0.1,
      k && k.tripsPlanned ? k.tripsDone / k.tripsPlanned : 0.1,
    ];
    bars.forEach((b, i) => {
      const h = 0.2 + Math.min(1, Math.max(0, v[i]!)) * 1.8;
      b.scale.y = h;
      b.position.y = 1.55 + h / 2;
    });
  });
  return <primitive object={group} />;
}

/** The three attendance machines (lobby ×2, yard gate): their screens flash on each tap. */
export function AttendanceScreens({ reduced }: { reduced: boolean }) {
  const { group, screens, mats } = useMemo(() => {
    const group = new THREE.Group();
    const mats = ['#3ddc84', '#f5c542', '#59c3ff', '#1d2430'].map(
      (c, i) =>
        new THREE.MeshLambertMaterial({
          color: c,
          emissive: i < 3 ? c : '#000000',
          emissiveIntensity: i < 3 ? 0.9 : 0,
        }),
    );
    const screens: THREE.Mesh[] = [];
    for (const id of ['attendance-1', 'attendance-2', 'attendance-gate'] as const) {
      const a = OFFICE_ANCHORS[id];
      const lobby = id !== 'attendance-gate';
      if (lobby) {
        box(group, 0.8, 1.6, 0.6, '#2e3440', a.x, 0.8, a.z);
        box(group, 0.9, 0.7, 0.7, '#3d4a5c', a.x, 1.95, a.z);
      }
      box(group, 0.5, 0.3, 0.06, '#141a22', a.x, lobby ? 1.25 : 0.9, a.z + (lobby ? 0.32 : 0.27));
      const sc = new THREE.Mesh(new THREE.BoxGeometry(0.62, 0.42, 0.05), mats[3]!);
      sc.position.set(a.x, lobby ? 2.0 : 1.35, a.z + (lobby ? 0.37 : 0.27));
      group.add(sc);
      screens.push(sc);
    }
    return { group, screens, mats };
  }, []);
  useFrame(({ clock }) => {
    screens.forEach((sc, i) => {
      if (reduced) return void (sc.material = mats[0]!);
      const u = ((clock.elapsedTime + i * 3.1) / 12) % 1;
      sc.material =
        u >= 0.35 && u < 0.5
          ? mats[(Math.floor((clock.elapsedTime + i * 3.1) / 12) + i) % 3]!
          : mats[3]!;
    });
  });
  return <primitive object={group} />;
}
