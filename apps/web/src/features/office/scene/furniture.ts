import { OFFICE_RACKS } from '@vantor/contracts';

/**
 * The office furniture as plain boxes (ADR-033 §3: built from basic shapes in code, no model
 * files). Positions are box centres in scene units; the layout (rooms, walls, racks) itself comes
 * from `@vantor/contracts`. Static boxes are merged per colour at load, so hundreds of pieces cost a
 * handful of draw calls.
 */
export type Box = { s: [number, number, number]; p: [number, number, number]; c: string; glow?: boolean; rotZ?: number };

const STEEL = '#3d4a5c';

export function furniture(): { boxes: Box[]; goods: Box[]; seats: [number, number][] } {
  const boxes: Box[] = [];
  const goods: Box[] = [];
  const b = (w: number, h: number, d: number, c: string, x: number, y: number, z: number, glow = false, rotZ?: number) => boxes.push({ s: [w, h, d], p: [x, y, z], c, glow, rotZ });
  const desk = (x: number, z: number, w: number, top: string, base: string) => {
    b(w, 1.1, 1.4, base, x, 0.55, z);
    b(w + 0.05, 0.08, 1.45, top, x, 1.12, z);
  };
  const monitor = (x: number, z: number, c: string) => {
    b(0.9, 0.7, 0.1, '#1d2430', x, 1.6, z);
    b(0.75, 0.5, 0.04, c, x, 1.6, z + 0.07, true);
  };
  const plant = (x: number, z: number) => {
    b(0.6, 0.5, 0.6, '#a0522d', x, 0.25, z);
    b(0.9, 0.8, 0.9, '#2f9e5b', x, 0.9, z);
    b(0.6, 0.5, 0.6, '#3fbf6e', x, 1.5, z);
  };

  // Yard markings
  for (let x = 0; x < 18; x += 2) b(1, 0.06, 0.2, '#f2c230', x + 0.5, 0.03, 21.5);
  b(0.15, 0.06, 4.2, '#e5e7eb', 2.2, 0.03, 16.6);
  b(0.15, 0.06, 4.2, '#e5e7eb', 11.8, 0.03, 16.6);
  b(0.7, 2.6, 0.7, STEEL, -0.3, 1.3, 14.4);
  b(0.7, 2.6, 0.7, STEEL, -0.3, 1.3, 23.6);

  // Rack frames (the boxes on them are live, see Racks)
  for (const r of OFFICE_RACKS) {
    for (const x of [r.x + 0.15, r.x + 4, r.x + 7.85]) for (const z of [r.z + 0.15, r.z + 1.85]) b(0.3, 6.3, 0.3, STEEL, x, 3.15, z);
    for (const z of [r.z + 0.15, r.z + 1.85]) {
      b(8, 0.25, 0.3, '#f2b233', r.x + 4, 6.2, z);
      b(8, 0.25, 0.3, '#f2b233', r.x + 4, 0.15, z);
    }
  }
  // Pallets by the dock door
  b(4, 0.3, 4, '#8a6a45', 14.5, 0.15, 5);
  for (let i = 0; i < 2; i++) for (let j = 0; j < 2; j++) b(1.9, 1.9, 1.9, (i + j) % 2 ? '#c98a4b' : '#b77a3d', 13.5 + i * 2, 1.25, 4 + j * 2);
  b(1.9, 1.9, 1.9, '#c98a4b', 13.5, 3.15, 4);

  // Store
  b(6, 1.2, 1.4, '#cfd6de', 24, 0.6, 16.5);
  b(6.1, 0.1, 1.5, '#e4e9ee', 24, 1.25, 16.5);
  b(0.9, 0.6, 0.7, '#2d3a4a', 22.6, 1.6, 16.3);
  b(0.7, 0.4, 0.05, '#3ddc84', 22.6, 1.7, 16.67, true);
  goods.push({ s: [1.2, 3, 8], p: [28.3, 1.5, 18], c: '#ffffff' }, { s: [1.2, 3, 8], p: [31.3, 1.5, 18], c: '#ffffff' });
  b(1.4, 1.1, 4, '#f4f6f8', 19.2, 0.55, 20);
  b(1.3, 0.06, 3.9, '#8fd0ff', 19.2, 1.12, 20);
  b(2.4, 0.06, 0.8, '#6e4a33', 25, 0.03, 23.5);

  // Purchasing, Keuangan, Direktur
  desk(20.5, 4.8, 3, '#a5713f', '#8b5e34');
  monitor(21.5, 4.4, '#59c3ff');
  desk(20.5, 9.2, 3, '#a5713f', '#8b5e34');
  monitor(21.5, 8.8, '#3ddc84');
  desk(28.5, 4.6, 4, '#7a5232', '#5a3b22');
  monitor(29.8, 4.2, '#a78bfa');
  b(0.1, 1.4, 1.9, '#f7f7f4', 23.5, 1.6, 9.4);
  ([[1, '#3ddc84'], [0.7, '#f5c542'], [0.45, '#f28c28'], [0.25, '#e64b3c']] as const).forEach(([h, c], i) => b(0.05, h, 0.3, c, 23.56, 1.05 + h / 2, 8.75 + i * 0.42));
  for (const z of [8.6, 10.2]) b(0.08, 1.1, 0.08, '#6b4526', 23.5, 0.55, z);
  b(5, 2.4, 0.1, '#0b1118', 28.5, 2.6, 0.06);
  b(4.8, 2.2, 0.05, '#14202b', 28.5, 2.6, 0.12);
  b(2.4, 0.6, 1, '#c0563f', 27, 0.3, 7.2);
  b(2.4, 0.7, 0.3, '#a8452f', 27, 0.85, 7.7);
  plant(31.4, 0.8);
  plant(18.8, 0.8);
  plant(24.3, 11.2);
  plant(0.8, 0.8);

  // Ruang rapat
  b(0.6, 1, 1.6, STEEL, 37, 0.5, 4);
  b(6, 0.15, 2.4, '#f1ede6', 37, 1.05, 4);
  for (let i = 0; i < 4; i++)
    for (const [z, back] of [[2.3, -0.35], [5.7, 0.35]] as const) {
      const x = 34.5 + i * 1.7;
      b(0.7, 0.15, 0.7, '#2f3442', x, 0.6, z);
      b(0.7, 0.8, 0.12, '#2f3442', x, 1.05, z + back);
      b(0.1, 0.55, 0.1, STEEL, x, 0.28, z);
    }
  b(4.2, 2.3, 0.1, '#0b1118', 37, 2.6, 0.06);
  b(4, 2.1, 0.05, '#14202b', 37, 2.6, 0.12);
  [0.5, 0.8, 0.7, 1.1, 1.4].forEach((h, i) => b(0.45, h, 0.06, '#60a5fa', 35.6 + i * 0.7, 1.75 + h / 2, 0.18, true));
  // Pantry
  b(4, 1.1, 1, '#e4e9ee', 44.5, 0.55, 0.6);
  b(4.05, 0.08, 1.05, STEEL, 44.5, 1.12, 0.6);
  b(0.6, 0.7, 0.5, '#1b1e26', 43.2, 1.5, 0.6);
  b(0.12, 0.12, 0.05, '#ff3b30', 43.4, 1.7, 0.86, true);
  b(0.8, 0.5, 0.5, '#9aa1a8', 45.5, 1.42, 0.6);
  b(1, 2.4, 1, '#d6dce2', 47.2, 1.2, 0.6);
  b(0.05, 0.9, 0.06, '#9aa1a8', 46.75, 1.6, 1.1);
  b(0.5, 1.4, 0.5, '#f4f6f8', 42.6, 0.7, 5.3);
  b(0.45, 0.6, 0.45, '#8fd0ff', 42.6, 1.7, 5.3, true);
  b(0.2, 1, 0.2, STEEL, 45, 0.5, 3.6);
  b(1.6, 0.1, 1.6, '#a5713f', 45, 1.02, 3.6);
  for (const [x, z] of [[44, 3.6], [46, 3.6], [45, 2.6], [45, 4.6]] as const) b(0.5, 0.7, 0.5, '#e0a21b', x, 0.35, z);
  // Musholla
  for (const [x, c] of [[49.3, '#a3332b'], [50.7, '#1f6f5c']] as const) {
    b(0.9, 0.05, 1.6, c, x, 0.03, 2.4);
    b(0.9, 0.06, 0.2, '#e9d38a', x, 0.04, 1.6);
  }
  b(1.6, 1, 0.06, '#1f6f5c', 50, 2.6, 0.06);
  b(1.3, 0.7, 0.04, '#f2c230', 50, 2.6, 0.1, true);
  b(0.4, 0.6, 1, '#8b5e34', 48.5, 0.3, 4.9);
  // Lounge
  b(0.9, 0.6, 0.9, '#f472b6', 43, 0.3, 7.4);
  b(0.9, 0.6, 0.9, '#facc15', 43, 0.3, 9);
  b(2.6, 0.08, 1.5, '#1f6f5c', 46, 1, 8);
  b(0.05, 0.16, 1.5, '#f4f4f0', 46, 1.12, 8);
  for (const [x, z] of [[45, 7.4], [47, 7.4], [45, 8.6], [47, 8.6]] as const) b(0.1, 1, 0.1, STEEL, x, 0.5, z);
  b(3, 0.6, 1, '#2f6fdb', 45, 0.3, 11);
  b(3, 0.7, 0.3, '#2559b8', 45, 0.85, 11.5);
  // Ruang server (racks; the LEDs are live)
  for (let i = 0; i < 3; i++) b(0.9, 2.6, 1, '#1b1e26', 49 + i * 1.1, 1.3, 7.2);
  b(1.4, 0.6, 0.4, '#e5e7eb', 50, 3.2, 6.35);
  // Koridor
  b(2.4, 1.3, 0.08, '#8b5e34', 35, 1.6, 8.2);
  for (const [x, c] of [[34.3, '#f7f7f4'], [35, '#fde68a'], [35.7, '#bfdbfe']] as const) b(0.5, 0.6, 0.04, c, x, 1.6, 8.27);
  plant(32.9, 9);
  plant(41.3, 13.2);
  // Lobi: the Vantor wall (a V of two glowing strokes), reception, sofas
  b(4, 2.6, 0.2, '#5b3fd9', 37, 1.3, 15.2);
  b(0.28, 1.5, 0.06, '#f2c230', 36.75, 1.5, 15.32, true, -0.38);
  b(0.28, 1.5, 0.06, '#f2c230', 37.25, 1.5, 15.32, true, 0.38);
  b(4, 1.1, 1.2, '#f7f7f4', 37, 0.55, 17.5);
  b(4.02, 0.25, 1.22, '#5b3fd9', 37, 0.75, 17.5);
  b(4.05, 0.08, 1.25, '#d6dce2', 37, 1.12, 17.5);
  b(2.6, 0.6, 1, '#a8452f', 34, 0.3, 21.5);
  b(2.6, 0.6, 1, '#a8452f', 40, 0.3, 21.5);
  b(1.2, 0.4, 0.8, '#7a5232', 37, 0.2, 21.6);
  b(3, 0.05, 0.8, STEEL, 37, 0.03, 23.6);
  plant(32.9, 23);
  plant(41.2, 23);
  // Ruang kerja terbuka
  const seats: [number, number][] = [];
  for (const z of [15, 19])
    [43.4, 45.4, 47.4, 49.4].forEach((x, i) => {
      b(1.7, 1, 0.08, STEEL, x, 0.5, z - 0.5);
      b(1.8, 0.08, 1.1, '#f1ede6', x, 1.05, z);
      b(0.8, 0.55, 0.08, '#1d2430', x, 1.42, z - 0.3);
      b(0.68, 0.42, 0.04, ['#59c3ff', '#3ddc84', '#a78bfa', '#fdba74'][i]!, x, 1.42, z - 0.24, true);
      b(0.6, 0.5, 0.6, '#2f3442', x, 0.25, z + 0.95);
      seats.push([x, z + 0.95]);
    });
  b(0.9, 0.8, 0.7, '#d6dce2', 51.2, 0.4, 13.2);
  b(0.8, 1.6, 2.4, '#9aa1a8', 51.4, 0.8, 22);
  plant(51.3, 16.5);
  return { boxes, goods, seats };
}
