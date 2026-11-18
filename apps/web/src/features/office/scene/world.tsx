'use client';

import { useEffect, useMemo, useRef, type RefObject } from 'react';
import * as THREE from 'three';
import { useFrame, type ThreeEvent } from '@react-three/fiber';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import {
  OFFICE_RACKS,
  OFFICE_ROOMS,
  OFFICE_THEMES,
  OFFICE_WALLS,
  type OfficeRoom,
  type OfficeSceneState,
  type OfficeThemeId,
} from '@vantor/contracts';
import { furniture, type Box } from './furniture';
import { pixelTexture } from './textures';
import { People } from './people';
import type { Positions } from './positions';
import { AttendanceScreens, DeskSignals, KpiScreen, Truck } from './props';

/** Static boxes merged into one mesh per colour (a few draw calls for the whole office). */
function Merged({ boxes }: { boxes: Box[] }) {
  const meshes = useMemo(() => {
    const groups = new Map<string, THREE.BufferGeometry[]>();
    const m = new THREE.Matrix4();
    const q = new THREE.Quaternion();
    for (const bx of boxes) {
      const g = new THREE.BoxGeometry(...bx.s);
      q.setFromEuler(new THREE.Euler(0, 0, bx.rotZ ?? 0));
      m.compose(new THREE.Vector3(...bx.p), q, new THREE.Vector3(1, 1, 1));
      g.applyMatrix4(m);
      const key = `${bx.c}|${bx.glow ? 1 : 0}`;
      const list = groups.get(key) ?? [];
      list.push(g);
      groups.set(key, list);
    }
    return [...groups].map(([key, list]) => {
      const [c, glow] = key.split('|');
      const geometry = mergeGeometries(list)!;
      list.forEach((g) => g.dispose());
      const material = new THREE.MeshLambertMaterial({
        color: c,
        emissive: glow === '1' ? c : '#000000',
        emissiveIntensity: glow === '1' ? 0.7 : 0,
      });
      return { key, geometry, material };
    });
  }, [boxes]);
  useEffect(
    () => () => meshes.forEach((x) => (x.geometry.dispose(), x.material.dispose())),
    [meshes],
  );
  return (
    <>
      {meshes.map((x) => (
        <mesh key={x.key} geometry={x.geometry} material={x.material} castShadow receiveShadow />
      ))}
    </>
  );
}

function Floors({
  onRoom,
  hover,
  tint,
}: {
  onRoom: (r: OfficeRoom | null, click: boolean) => void;
  hover: string | null;
  tint: string;
}) {
  const mats = useMemo(
    () =>
      OFFICE_ROOMS.map(
        (r) =>
          new THREE.MeshLambertMaterial({
            color: r.floor === 'asphalt' || r.floor === 'prayer' ? '#ffffff' : tint,
            map: pixelTexture(r.floor, r.w / 2, r.d / 2),
          }),
      ),
    [tint],
  );
  const hazard = useMemo(
    () => new THREE.MeshLambertMaterial({ map: pixelTexture('hazard', 4.5, 0.5) }),
    [],
  );
  useEffect(
    () => () => [...mats, hazard].forEach((m) => (m.map?.dispose(), m.dispose())),
    [mats, hazard],
  );
  const pick = (r: OfficeRoom, click: boolean) => (e: ThreeEvent<PointerEvent | MouseEvent>) => {
    e.stopPropagation();
    onRoom(r, click);
  };
  return (
    <>
      {OFFICE_ROOMS.map((r, i) => (
        <mesh
          key={r.id}
          position={[r.x + r.w / 2, -0.25, r.z + r.d / 2]}
          material={mats[i]}
          receiveShadow
          onPointerOver={pick(r, false)}
          onPointerOut={() => onRoom(null, false)}
          onClick={pick(r, true)}
        >
          <boxGeometry args={[r.w, 0.5, r.d]} />
        </mesh>
      ))}
      {hover ? <RoomOutline room={OFFICE_ROOMS.find((r) => r.id === hover)!} /> : null}
      <mesh position={[6.5, -0.24, 14]} material={hazard} receiveShadow>
        <boxGeometry args={[9, 0.52, 0.8]} />
      </mesh>
    </>
  );
}

/** A gold frame on the floor of the room under the pointer (rooms open their page, Q2). */
function RoomOutline({ room }: { room: OfficeRoom }) {
  const t = 0.12;
  const y = 0.04;
  const bars: [number, number, number, number][] = [
    [room.x + room.w / 2, room.z + t / 2, room.w, t],
    [room.x + room.w / 2, room.z + room.d - t / 2, room.w, t],
    [room.x + t / 2, room.z + room.d / 2, t, room.d],
    [room.x + room.w - t / 2, room.z + room.d / 2, t, room.d],
  ];
  return (
    <>
      {bars.map(([x, z, w, d], i) => (
        <mesh key={i} position={[x, y, z]}>
          <boxGeometry args={[w, 0.04, d]} />
          <meshBasicMaterial color="#f2c230" />
        </mesh>
      ))}
    </>
  );
}

function Walls({ wall, partition }: { wall: string; partition: string }) {
  const glass = useMemo(
    () => new THREE.MeshLambertMaterial({ color: '#9fd3ff', transparent: true, opacity: 0.35 }),
    [],
  );
  const solid = useMemo<Box[]>(
    () =>
      OFFICE_WALLS.filter((w) => w.kind !== 'glass').map((w) => ({
        s: [w.w, w.h, w.d],
        p: [w.x + w.w / 2, w.h / 2, w.z + w.d / 2],
        c: w.kind === 'wall' ? wall : partition,
      })),
    [wall, partition],
  );
  return (
    <>
      <Merged boxes={solid} />
      {OFFICE_WALLS.filter((w) => w.kind === 'glass').map((w, i) => (
        <mesh key={i} position={[w.x + w.w / 2, w.h / 2, w.z + w.d / 2]} material={glass}>
          <boxGeometry args={[w.w, w.h, w.d]} />
        </mesh>
      ))}
    </>
  );
}

/** Rack loads: `levels[rack]` layers of four cartons (orange on the near-expiry rack C). */
export function Racks({ levels }: { levels: Record<'A' | 'B' | 'C', number> }) {
  const refs = useRef<Record<string, THREE.InstancedMesh | null>>({});
  const geo = useMemo(() => new THREE.BoxGeometry(1.85, 0.92, 1.7), []);
  const tape = useMemo(() => new THREE.BoxGeometry(0.25, 0.94, 1.72), []);
  const mats = useMemo(
    () => ({
      box: new THREE.MeshLambertMaterial({ color: '#ffffff' }),
      tape: new THREE.MeshLambertMaterial({ color: '#e9d3a7' }),
      tapeX: new THREE.MeshLambertMaterial({ color: '#ffe0b8' }),
    }),
    [],
  );
  useEffect(() => {
    const m = new THREE.Matrix4();
    const col = new THREE.Color();
    for (const r of OFFICE_RACKS) {
      const box = refs.current[`b${r.id}`];
      const tp = refs.current[`t${r.id}`];
      if (!box || !tp) continue;
      let k = 0;
      for (let n = 0; n < r.levels; n++)
        for (let i = 0; i < 4; i++, k++) {
          m.makeTranslation(r.x + 1 + i * 2, 0.75 + n, r.z + 1);
          box.setMatrixAt(k, m);
          tp.setMatrixAt(k, m);
          const orange = r.group === 'expiry';
          box.setColorAt(
            k,
            col.set(
              orange ? ((i + n) % 2 ? '#f28c28' : '#e0781a') : (i + n) % 2 ? '#c98a4b' : '#b77a3d',
            ),
          );
        }
      box.instanceMatrix.needsUpdate = true;
      tp.instanceMatrix.needsUpdate = true;
      if (box.instanceColor) box.instanceColor.needsUpdate = true;
    }
  }, []);
  useEffect(() => {
    for (const r of OFFICE_RACKS) {
      const n = Math.max(0, Math.min(r.levels, levels[r.id])) * 4;
      const box = refs.current[`b${r.id}`];
      const tp = refs.current[`t${r.id}`];
      if (box) box.count = n;
      if (tp) tp.count = n;
    }
  }, [levels]);
  return (
    <>
      {OFFICE_RACKS.map((r) => (
        <group key={r.id}>
          <instancedMesh
            ref={(x) => void (refs.current[`b${r.id}`] = x)}
            args={[geo, mats.box, r.levels * 4]}
            castShadow
            receiveShadow
          />
          <instancedMesh
            ref={(x) => void (refs.current[`t${r.id}`] = x)}
            args={[tape, r.group === 'expiry' ? mats.tapeX : mats.tape, r.levels * 4]}
          />
        </group>
      ))}
    </>
  );
}

/** Server rack LEDs that blink (ambience). */
function ServerLeds({ reduced }: { reduced: boolean }) {
  const ref = useRef<THREE.InstancedMesh>(null);
  const geo = useMemo(() => new THREE.BoxGeometry(0.5, 0.06, 0.04), []);
  const mat = useMemo(() => new THREE.MeshBasicMaterial({ color: '#3ddc84' }), []);
  const spots = useMemo(
    () =>
      Array.from(
        { length: 18 },
        (_, k) => [58.4 + Math.floor(k / 6) * 1.1, 0.5 + (k % 6) * 0.35] as const,
      ),
    [],
  );
  useEffect(() => {
    const m = new THREE.Matrix4();
    spots.forEach(([x, y], k) => ref.current?.setMatrixAt(k, m.makeTranslation(x, y, 28.92)));
    if (ref.current) ref.current.instanceMatrix.needsUpdate = true;
  }, [spots]);
  useFrame(({ clock }) => {
    if (!ref.current || reduced) return;
    const t = Math.floor(clock.elapsedTime * 4);
    const m = new THREE.Matrix4();
    // An "off" LED shrinks to nothing in place (moving it away showed it under the floor).
    spots.forEach(([x, y], k) =>
      ref.current!.setMatrixAt(
        k,
        (t + k * 7) % 5 === 0
          ? m.makeScale(0, 0, 0).setPosition(x, y, 28.92)
          : m.makeTranslation(x, y, 28.92),
      ),
    );
    ref.current.instanceMatrix.needsUpdate = true;
  });
  return <instancedMesh ref={ref} args={[geo, mat, spots.length]} />;
}

function Goods({ boxes }: { boxes: Box[] }) {
  const mat = useMemo(
    () => new THREE.MeshLambertMaterial({ map: pixelTexture('goods', 4, 2) }),
    [],
  );
  return (
    <>
      {boxes.map((b, i) => (
        <mesh key={i} position={b.p} material={mat} castShadow receiveShadow>
          <boxGeometry args={b.s} />
        </mesh>
      ))}
    </>
  );
}

/** The whole static office: floors (pickable rooms), walls, furniture, racks, ambience. */
export function World({
  levels,
  hover,
  onRoom,
  reduced,
  stateRef,
  positionsRef,
  theme,
}: {
  theme: OfficeThemeId;
  levels: Record<'A' | 'B' | 'C', number>;
  hover: string | null;
  onRoom: (r: OfficeRoom | null, click: boolean) => void;
  reduced: boolean;
  stateRef: RefObject<OfficeSceneState>;
  positionsRef: RefObject<Positions>;
}) {
  const th = OFFICE_THEMES[theme];
  const f = useMemo(() => furniture(th), [th]);
  return (
    <>
      <Floors onRoom={onRoom} hover={hover} tint={th.floorTint} />
      <Walls wall={th.wall} partition={th.partition} />
      <Merged boxes={f.boxes} />
      <Goods boxes={f.goods} />
      <Racks levels={levels} />
      <ServerLeds reduced={reduced} />
      <Truck stateRef={stateRef} positionsRef={positionsRef} />
      <DeskSignals stateRef={stateRef} reduced={reduced} />
      <KpiScreen stateRef={stateRef} />
      <AttendanceScreens reduced={reduced} />
      <People
        stateRef={stateRef}
        seats={f.seats}
        canteen={f.canteen}
        interview={f.interview}
        positionsRef={positionsRef}
      />
    </>
  );
}
