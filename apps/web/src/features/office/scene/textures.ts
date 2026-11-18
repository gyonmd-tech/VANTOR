import * as THREE from 'three';
import type { OfficeFloor } from '@vantor/contracts';

/**
 * 16×16 pixel textures for floors and shelves (ADR-033: pixel look on a 3D scene).
 * Drawn on a canvas once, sampled with NearestFilter so the pixels stay crisp.
 */
type Kind = OfficeFloor | 'hazard' | 'goods';

let seed = 5;
const rn = () => {
  seed = (seed * 16807) % 2147483647;
  return seed / 2147483647;
};

function draw(kind: Kind, x: CanvasRenderingContext2D) {
  const px = (a: number, b: number, w: number, h: number, c: string) => {
    x.fillStyle = c;
    x.fillRect(a, b, w, h);
  };
  const speck = (base: string, cols: string[], n: number) => {
    px(0, 0, 16, 16, base);
    for (let i = 0; i < n; i++)
      px(Math.floor(rn() * 16), Math.floor(rn() * 16), 1, 1, cols[i % cols.length]!);
  };
  switch (kind) {
    case 'concrete':
      speck('#9aa1a8', ['#8e959c', '#a9b0b7'], 30);
      px(0, 0, 16, 1, '#8b9299');
      px(0, 0, 1, 16, '#8b9299');
      break;
    case 'asphalt':
      speck('#4b5159', ['#424850', '#575d65'], 40);
      break;
    case 'wood':
      for (let y = 0; y < 16; y += 4) {
        px(0, y, 16, 4, (y / 4) % 2 ? '#b7895a' : '#ad7f50');
        px(0, y + 3, 16, 1, '#9c7043');
        px((y * 5) % 16, y, 1, 3, '#8f6538');
      }
      break;
    case 'carpet':
      speck('#5d4a9c', ['#54428f', '#6a57aa'], 50);
      break;
    case 'carpet2':
      speck('#53627c', ['#4a5870', '#5d6d88'], 50);
      break;
    case 'tiles':
      px(0, 0, 8, 8, '#efe9df');
      px(8, 8, 8, 8, '#efe9df');
      px(8, 0, 8, 8, '#e3dbce');
      px(0, 8, 8, 8, '#e3dbce');
      px(0, 0, 16, 1, '#d2c9bb');
      px(0, 8, 16, 1, '#d2c9bb');
      px(0, 0, 1, 16, '#d2c9bb');
      px(8, 0, 1, 16, '#d2c9bb');
      break;
    case 'marble':
      px(0, 0, 16, 16, '#ece9e3');
      for (let i = 0; i < 12; i++) px((i * 3) % 16, i + 2, 2, 1, '#d8d3ca');
      px(0, 0, 16, 1, '#d0cabf');
      px(0, 0, 1, 16, '#d0cabf');
      break;
    case 'prayer':
      px(0, 0, 16, 16, '#1f6f5c');
      px(0, 7, 16, 1, '#e9d38a');
      px(0, 15, 16, 1, '#e9d38a');
      px(7, 2, 2, 3, '#2a8a73');
      break;
    case 'rubber':
      for (let a = 0; a < 2; a++)
        for (let b = 0; b < 2; b++) px(a * 8, b * 8, 8, 8, (a + b) % 2 ? '#3a4a44' : '#33423c');
      for (let i = 0; i < 18; i++)
        px(Math.floor(rn() * 16), Math.floor(rn() * 16), 1, 1, i % 2 ? '#2b3833' : '#46574f');
      break;
    case 'cream':
      px(0, 0, 16, 16, '#efe7d6');
      px(0, 0, 8, 8, '#e6dcc7');
      px(8, 8, 8, 8, '#e6dcc7');
      px(0, 0, 16, 1, '#d6cab2');
      px(0, 0, 1, 16, '#d6cab2');
      break;
    case 'smalltiles':
      for (let a = 0; a < 4; a++)
        for (let b = 0; b < 4; b++) px(a * 4, b * 4, 4, 4, (a + b) % 2 ? '#dfe8f0' : '#eef3f8');
      for (let a = 0; a < 16; a += 4) {
        px(a, 0, 1, 16, '#c3d0dc');
        px(0, a, 16, 1, '#c3d0dc');
      }
      break;
    case 'hazard':
      px(0, 0, 16, 16, '#f2c230');
      for (let a = 0; a < 16; a++)
        for (let b = 0; b < 16; b++) if ((a + b) % 8 < 4) px(a, b, 1, 1, '#22252a');
      break;
    case 'goods': {
      px(0, 0, 16, 16, '#b9c1ca');
      const cs = ['#e64b3c', '#2f6fdb', '#f5c542', '#3ddc84', '#ff8a1f', '#8a4fd8', '#f7f7f4'];
      for (let y = 1; y < 16; y += 8) {
        px(0, y + 6, 16, 1, '#7b8592');
        for (let a = 1; a < 16; a += 3) px(a, y, 2, 5, cs[Math.floor(rn() * cs.length)]!);
      }
      break;
    }
  }
}

/** A repeating pixel texture; `rx`, `rz` = repeats over the surface (one tile ≈ 2 scene units). */
export function pixelTexture(kind: Kind, rx: number, rz: number): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = c.height = 16;
  draw(kind, c.getContext('2d')!);
  const t = new THREE.CanvasTexture(c);
  t.magFilter = THREE.NearestFilter;
  t.minFilter = THREE.NearestFilter;
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.repeat.set(rx, rz);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}
