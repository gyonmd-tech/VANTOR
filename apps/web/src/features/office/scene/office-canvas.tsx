'use client';

import { useEffect, useRef, type RefObject } from 'react';
import * as THREE from 'three';
import { Canvas, useFrame, useThree } from '@react-three/fiber';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { OFFICE_SIZE, type OfficeRoleId, type OfficeRoom, type OfficeSceneState } from '@vantor/contracts';
import { World } from './world';

export type OfficeQuality = 'hd' | 'halus' | 'retro';
const DPR: Record<OfficeQuality, number | [number, number]> = { hd: [1, 2], halus: 1 / 1.6, retro: 1 / 3 };
const HOME = new THREE.Vector3(OFFICE_SIZE.w / 2, 0, OFFICE_SIZE.d / 2);

/** Isometric orthographic camera that fits the office, with rotate + zoom (no pan). */
function Rig({ reduced }: { reduced: boolean }) {
  const { camera, gl, size } = useThree();
  const get = useThree((s) => s.get);
  const controls = useRef<OrbitControls | null>(null);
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
  const dpr = useThree((s) => s.viewport.dpr);
  useEffect(() => {
    // Base scale: the whole office fits; OrbitControls' zoom multiplies it. `manual` keeps R3F from
    // resetting the frustum to pixel units on every resize / pixel-ratio change (HD ↔ Retro).
    const cam = get().camera as THREE.OrthographicCamera & { manual?: boolean };
    cam.manual = true;
    const half = size.width / size.height > 1.5 ? 21 : 27;
    const a = size.width / size.height;
    cam.left = -half * a;
    cam.right = half * a;
    cam.top = half;
    cam.bottom = -half;
    cam.updateProjectionMatrix();
  }, [get, size, dpr]);
  useFrame(() => controls.current?.update());
  return null;
}

/** Late-afternoon sun from the front right; its target sits in the scene so the direction holds. */
function Sun() {
  const scene = useThree((s) => s.scene);
  const ref = useRef<THREE.DirectionalLight>(null);
  useEffect(() => {
    const l = ref.current;
    if (!l) return;
    l.target.position.copy(HOME);
    scene.add(l.target);
    return () => void scene.remove(l.target);
  }, [scene]);
  return (
    <directionalLight
      ref={ref}
      position={[HOME.x + 26, 56, HOME.z + 20]}
      intensity={2.6}
      color="#fff1dc"
      castShadow
      shadow-mapSize={[2048, 2048]}
      shadow-camera-left={-42}
      shadow-camera-right={42}
      shadow-camera-top={42}
      shadow-camera-bottom={-42}
      shadow-camera-near={1}
      shadow-camera-far={180}
    />
  );
}

export function OfficeCanvas({
  quality,
  levels,
  hover,
  onRoom,
  reduced,
  stateRef,
  onRolePositions,
}: {
  quality: OfficeQuality;
  levels: Record<'A' | 'B' | 'C', number>;
  hover: string | null;
  onRoom: (r: OfficeRoom | null, click: boolean) => void;
  reduced: boolean;
  stateRef: RefObject<OfficeSceneState>;
  onRolePositions?: (p: Partial<Record<OfficeRoleId, THREE.Vector3 | null>>) => void;
}) {
  return (
    <Canvas
      orthographic
      shadows={{ type: THREE.PCFShadowMap }}
      dpr={DPR[quality]}
      camera={{ near: 0.1, far: 500, zoom: 1 }}
      gl={{ antialias: true }}
      style={{ imageRendering: quality === 'hd' ? 'auto' : 'pixelated', cursor: hover ? 'pointer' : 'grab' }}
      onPointerMissed={() => onRoom(null, false)}
    >
      <color attach="background" args={['#1a2030']} />
      <hemisphereLight args={['#ffffff', '#4a5570', 2.2]} />
      <Sun />
      <Rig reduced={reduced} />
      <World levels={levels} hover={hover} onRoom={onRoom} reduced={reduced} stateRef={stateRef} onRolePositions={onRolePositions} />
    </Canvas>
  );
}
