import * as THREE from 'three';

/** Where each role (and the truck) stands this frame — written by the scene, read by name tags,
 * the camera follow and the minimap. Mutated in place every frame (no React state). */
export type Spot = { p: THREE.Vector3; on: boolean };
export type Positions = Record<string, Spot>;

export function spot(map: Positions, id: string): Spot {
  return (map[id] ??= { p: new THREE.Vector3(), on: false });
}
