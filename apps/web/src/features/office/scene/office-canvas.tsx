'use client';
/* eslint-disable react-hooks/immutability -- the camera and controls are moved every frame inside useFrame (R3F's imperative loop), never during render. */

import { useEffect, useRef, type RefObject } from 'react';
import * as THREE from 'three';
import { Canvas, useFrame, useThree } from '@react-three/fiber';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import {
  OFFICE_ROLES,
  OFFICE_SIZE,
  OFFICE_THEMES,
  wibHour,
  type OfficeRoleId,
  type OfficeRoom,
  type OfficeSceneState,
  type OfficeThemeId,
} from '@vantor/contracts';
import type { Positions } from './positions';
import { World } from './world';

export type OfficeQuality = 'hd' | 'halus' | 'retro';
const DPR: Record<OfficeQuality, number | [number, number]> = {
  hd: [1, 2],
  halus: 1 / 1.6,
  retro: 1 / 3,
};
const HOME = new THREE.Vector3(OFFICE_SIZE.w / 2, 0, OFFICE_SIZE.d / 2);
const FOCUS_ZOOM = 2.2;
const SETTLE_MS = 1400;

/** Isometric orthographic camera that fits the office, with rotate + zoom (no pan); follows a role. */
function Rig({
  reduced,
  focusRef,
  positionsRef,
}: {
  reduced: boolean;
  focusRef: RefObject<OfficeRoleId | null>;
  positionsRef: RefObject<Positions>;
}) {
  const { camera, gl, size } = useThree();
  const get = useThree((s) => s.get);
  const dpr = useThree((s) => s.viewport.dpr);
  const controls = useRef<OrbitControls | null>(null);
  const last = useRef<{ id: OfficeRoleId | null; at: number }>({ id: null, at: 0 });
  useEffect(() => {
    camera.position.set(HOME.x + 34, 38, HOME.z + 34);
    const c = new OrbitControls(camera, gl.domElement);
    c.target.copy(HOME);
    c.enableDamping = !reduced;
    c.enablePan = false;
    c.minZoom = 0.7;
    c.maxZoom = 4;
    c.minPolarAngle = Math.PI * 0.15;
    c.maxPolarAngle = Math.PI * 0.42;
    c.update();
    controls.current = c;
    return () => c.dispose();
  }, [camera, gl, reduced]);
  useEffect(() => {
    // Base scale: the whole office fits; OrbitControls' zoom multiplies it. `manual` keeps R3F from
    // resetting the frustum to pixel units on every resize / pixel-ratio change (HD ↔ Retro).
    const cam = get().camera as THREE.OrthographicCamera & { manual?: boolean };
    cam.manual = true;
    // Wide frames are limited by height, narrow ones (phones, 4:3) by width.
    const a = size.width / size.height;
    const half = Math.max(21, 29 / a);
    cam.left = -half * a;
    cam.right = half * a;
    cam.top = half;
    cam.bottom = -half;
    cam.updateProjectionMatrix();
  }, [get, size, dpr]);
  useFrame(() => {
    const c = controls.current;
    if (!c) return;
    const id = focusRef.current;
    const now = performance.now();
    if (id !== last.current.id) last.current = { id, at: now };
    const settling = now - last.current.at < SETTLE_MS;
    const k = reduced ? 1 : 0.08;
    const cam = c.object as THREE.OrthographicCamera;
    if (id) {
      // Follow the role (or the truck it drives).
      const s = positionsRef.current[id];
      const t = s?.on
        ? s.p
        : id === 'sop' && positionsRef.current.truck?.on
          ? positionsRef.current.truck.p
          : null;
      if (t) c.target.lerp(new THREE.Vector3(t.x, 1, t.z), k);
      if (settling) {
        cam.zoom += (FOCUS_ZOOM - cam.zoom) * k;
        cam.updateProjectionMatrix();
      }
    } else if (settling && last.current.at > 0) {
      c.target.lerp(HOME, k);
      cam.zoom += (1 - cam.zoom) * k;
      cam.updateProjectionMatrix();
    }
    c.update();
  });
  return null;
}

/** Name tags: each frame, project every role's head to screen pixels and move its DOM tag there. */
function TagProjector({
  tagEls,
  positionsRef,
}: {
  tagEls: RefObject<Record<string, HTMLElement | null>>;
  positionsRef: RefObject<Positions>;
}) {
  const { camera, size } = useThree();
  const v = useRef(new THREE.Vector3());
  useFrame(() => {
    for (const r of OFFICE_ROLES) {
      const el = tagEls.current[r.id];
      if (!el) continue;
      let s = positionsRef.current[r.id];
      let h = 3.5;
      if (r.id === 'sop' && !s?.on && positionsRef.current.truck?.on) {
        s = positionsRef.current.truck;
        h = 4.3;
      }
      if (!s?.on) {
        el.style.visibility = 'hidden';
        continue;
      }
      v.current.set(s.p.x, h, s.p.z).project(camera);
      const x = (v.current.x * 0.5 + 0.5) * size.width;
      const y = (-v.current.y * 0.5 + 0.5) * size.height;
      const out = x < -40 || x > size.width + 40 || y < 0 || y > size.height + 20;
      el.style.visibility = out ? 'hidden' : 'visible';
      el.style.transform = `translate(${Math.round(x)}px, ${Math.round(y)}px) translate(-50%, -100%)`;
    }
  });
  return null;
}

/**
 * Shadows are the costliest pass: redraw the shadow map a few times a second (racks, the truck)
 * instead of every frame — measured on an Intel UHD 620: HD 45 → see review.
 */
function ShadowPacer() {
  const gl = useThree((s) => s.gl);
  const last = useRef(0);
  useEffect(() => {
    gl.shadowMap.autoUpdate = false;
    gl.shadowMap.needsUpdate = true;
  }, [gl]);
  useFrame(({ clock }) => {
    if (clock.elapsedTime - last.current > 0.25) {
      last.current = clock.elapsedTime;
      gl.shadowMap.needsUpdate = true;
    }
  });
  return null;
}

/** Late-afternoon sun from the front right; its target sits in the scene so the direction holds. */
/**
 * Daylight follows the replay clock: warm morning, white noon, orange late afternoon, blue night
 * (desk screens and lamps glow on their own). The hemisphere light dims with it.
 */
const DAY: [number, string, number, string, number][] = [
  // hour, sun colour, sun intensity, sky colour, sky intensity
  [0, '#5a6fa8', 0.35, '#2a3a66', 0.9],
  [5.5, '#ffb070', 1.2, '#7a88b0', 1.5],
  [8, '#fff1dc', 2.4, '#ffffff', 2.1],
  [12, '#ffffff', 2.8, '#ffffff', 2.3],
  [15.5, '#fff1dc', 2.6, '#ffffff', 2.2],
  [17.5, '#ff9a55', 1.8, '#c9a58a', 1.7],
  [19, '#4a5a90', 0.5, '#33416e', 1.0],
  [24, '#5a6fa8', 0.35, '#2a3a66', 0.9],
];
const ca = new THREE.Color();
const cb = new THREE.Color();
function daylight(h: number) {
  let i = 0;
  while (i < DAY.length - 2 && h >= DAY[i + 1]![0]) i += 1;
  const [h0, s0, i0, k0, j0] = DAY[i]!;
  const [h1, s1, i1, k1, j1] = DAY[i + 1]!;
  const u = Math.min(1, Math.max(0, (h - h0) / (h1 - h0)));
  return {
    sun: ca.set(s0).lerp(cb.set(s1), u).getHex(),
    sunI: i0 + (i1 - i0) * u,
    sky: ca.set(k0).lerp(cb.set(k1), u).getHex(),
    skyI: j0 + (j1 - j0) * u,
  };
}

function Sun({ stateRef, night }: { stateRef: RefObject<OfficeSceneState>; night: boolean }) {
  const scene = useThree((s) => s.scene);
  const ref = useRef<THREE.DirectionalLight>(null);
  const hemi = useRef<THREE.HemisphereLight>(null);
  useFrame(() => {
    const at = stateRef.current?.at;
    const d = daylight(at ? wibHour(at) : 15);
    const k = night ? 0.6 : 1;
    if (ref.current) {
      ref.current.color.setHex(d.sun);
      ref.current.intensity = d.sunI * k;
    }
    if (hemi.current) {
      hemi.current.color.setHex(d.sky);
      hemi.current.intensity = d.skyI * k;
    }
  });
  useEffect(() => {
    const l = ref.current;
    if (!l) return;
    l.target.position.copy(HOME);
    scene.add(l.target);
    return () => void scene.remove(l.target);
  }, [scene]);
  return (
    <>
      <hemisphereLight ref={hemi} args={['#ffffff', '#4a5570', 2.2]} />
      <directionalLight
        ref={ref}
        position={[HOME.x + 26, 56, HOME.z + 20]}
        intensity={2.6}
        color="#fff1dc"
        castShadow
        shadow-mapSize={[2048, 2048]}
        shadow-camera-left={-48}
        shadow-camera-right={48}
        shadow-camera-top={48}
        shadow-camera-bottom={-48}
        shadow-camera-near={1}
        shadow-camera-far={180}
      />
    </>
  );
}

export function OfficeCanvas({
  quality,
  levels,
  hover,
  onRoom,
  reduced,
  stateRef,
  positionsRef,
  focusRef,
  tagEls,
  theme,
}: {
  theme: OfficeThemeId;
  quality: OfficeQuality;
  levels: Record<'A' | 'B' | 'C', number>;
  hover: string | null;
  onRoom: (r: OfficeRoom | null, click: boolean) => void;
  reduced: boolean;
  stateRef: RefObject<OfficeSceneState>;
  positionsRef: RefObject<Positions>;
  focusRef: RefObject<OfficeRoleId | null>;
  tagEls: RefObject<Record<string, HTMLElement | null>>;
}) {
  return (
    <Canvas
      orthographic
      shadows={{ type: THREE.PCFShadowMap }}
      dpr={DPR[quality]}
      camera={{ near: 0.1, far: 500, zoom: 1 }}
      gl={{ antialias: true }}
      style={{
        imageRendering: quality === 'hd' ? 'auto' : 'pixelated',
        cursor: hover ? 'pointer' : 'grab',
      }}
      onPointerMissed={() => onRoom(null, false)}
    >
      <color attach="background" args={[OFFICE_THEMES[theme].sky]} />
      <Sun stateRef={stateRef} night={theme === 'malam'} />
      <ShadowPacer />
      <Rig reduced={reduced} focusRef={focusRef} positionsRef={positionsRef} />
      <World
        theme={theme}
        levels={levels}
        hover={hover}
        onRoom={onRoom}
        reduced={reduced}
        stateRef={stateRef}
        positionsRef={positionsRef}
      />
      <TagProjector tagEls={tagEls} positionsRef={positionsRef} />
    </Canvas>
  );
}
