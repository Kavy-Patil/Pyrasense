// Aircraft for the 3D fire view, built here from their published measures instead of loaded: a helicopter of the size of a Mi-17
// (hull 18.4 m, rotor 21.3 m) with a water bucket on a long line, and a flying boat of the size of a Canadair CL-415 (19.8 m long,
// 28.6 m of wing). They are our own simplified shapes in a livery of our own, without anybody's markings.
//
// Model axes: x forwards, y up, z to the right, metres; the wheels or the keel stand at y = 0. Colours are light values with a
// fourth number for the surface: 1 is matt, small numbers are smooth and mirror the sky.
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

type Paint = readonly [number, number, number, number];
const GREY: Paint = [0.36, 0.38, 0.39, 0.62], PALE: Paint = [0.62, 0.63, 0.6, 0.6], FLAME: Paint = [0.78, 0.13, 0.025, 0.55], DARK: Paint = [0.028, 0.03, 0.032, 0.7], GLASS: Paint = [0.018, 0.028, 0.036, 0.12];
const RUBBER: Paint = [0.014, 0.014, 0.014, 1], STEEL: Paint = [0.24, 0.25, 0.26, 0.45], BLADE: Paint = [0.05, 0.052, 0.055, 0.7], TIP: Paint = [0.75, 0.5, 0.03, 0.7];
const YELLOW: Paint = [0.83, 0.5, 0.018, 0.45], RED: Paint = [0.62, 0.03, 0.016, 0.45], CLOTH: Paint = [0.86, 0.19, 0.02, 0.9];

/** Gives a shape one colour. */
function tint(g: THREE.BufferGeometry, c: Paint): THREE.BufferGeometry {
  const n = g.getAttribute('position').count, a = new Float32Array(n * 4);
  for (let i = 0; i < n; i++) a.set(c, i * 4);
  g.setAttribute('color', new THREE.BufferAttribute(a, 4));
  g.deleteAttribute('uv');
  return g;
}
const box = (c: Paint, l: number, h: number, w: number, x: number, y: number, z: number, turn: [number, number, number] = [0, 0, 0]) => tint(new THREE.BoxGeometry(l, h, w).rotateX(turn[0]).rotateY(turn[1]).rotateZ(turn[2]).translate(x, y, z), c);
/** A round bar between two points. */
function bar(c: Paint, r: number, a: [number, number, number], b: [number, number, number], r2 = r, around = 10): THREE.BufferGeometry {
  const p = new THREE.Vector3(...a), d = new THREE.Vector3(...b).sub(p), l = d.length();
  return tint(new THREE.CylinderGeometry(r2, r, l, around).applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), d.normalize())).translate((a[0] + b[0]) / 2, (a[1] + b[1]) / 2, (a[2] + b[2]) / 2), c);
}

interface Rib { /** place along the axis */ at: number; /** middle, half width and half height */ y: number; w: number; h: number; z?: number }
/** A smooth skin over ribs, along x (or across, along z, for wings). square: 2 for ellipses, more for boxier ribs. */
function skin(ribs: Rib[], paint: Paint | ((x: number, y: number, z: number) => Paint), o: { square?: number; around?: number; across?: boolean; fine?: number } = {}): THREE.BufferGeometry {
  const { square = 2, around = 22, across = false, fine = 5 } = o, P: number[] = [], K: number[] = [], I: number[] = [], e = 2 / square, all: Required<Rib>[] = [];
  const cubic = (a: number, b: number, c: number, d: number, t: number) => b + 0.5 * t * (c - a + t * (2 * a - 5 * b + 4 * c - d + t * (3 * (b - c) + d - a)));
  ribs.forEach((_, i) => {
    if (i === ribs.length - 1) return;
    const [a, b, c, d] = [ribs[Math.max(0, i - 1)], ribs[i], ribs[i + 1], ribs[Math.min(ribs.length - 1, i + 2)]];
    for (let k = 0; k < fine + (i === ribs.length - 2 ? 1 : 0); k++) { const t = k / fine, v = (f: (r: Rib) => number) => cubic(f(a), f(b), f(c), f(d), t); all.push({ at: b.at + (c.at - b.at) * t, y: v((r) => r.y), w: Math.max(0.01, v((r) => r.w)), h: Math.max(0.01, v((r) => r.h)), z: v((r) => r.z ?? 0) }); }
  });
  const add = (x: number, y: number, z: number) => { P.push(x, y, z); K.push(...(typeof paint === 'function' ? paint(x, y, z) : paint)); };
  for (const r of all) for (let j = 0; j < around; j++) {
    const q = (j / around) * Math.PI * 2, c = Math.cos(q), s = Math.sin(q), u = r.w * Math.sign(c) * Math.abs(c) ** e, v = r.y + r.h * Math.sign(s) * Math.abs(s) ** e;
    if (across) add(r.z + u, v, r.at); else add(r.at, v, r.z + u);
  }
  for (let i = 0; i + 1 < all.length; i++) for (let j = 0; j < around; j++) { const a = i * around + j, b = i * around + ((j + 1) % around), c = a + around, d = b + around; I.push(a, b, c, b, d, c); }
  // closed ends
  for (const i of [0, all.length - 1]) { const r = all[i], n = P.length / 3; if (across) add(r.z, r.y, r.at); else add(r.at, r.y, r.z); for (let j = 0; j < around; j++) I.push(n, i * around + j, i * around + ((j + 1) % around)); }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3)); g.setAttribute('color', new THREE.Float32BufferAttribute(K, 4)); g.setIndex(I);
  g.computeVertexNormals();
  return g;
}
/** A flat window on the side of a hull. */
const pane = (r: number, x: number, y: number, z: number) => tint(new THREE.CircleGeometry(r, 14).rotateY(z > 0 ? 0 : Math.PI).translate(x, y, z), GLASS);
/** Fins and tail surfaces: a flat body between four corners (x, y or z), thick in the third direction. */
function plate(c: Paint | ((k: number) => Paint), corners: [number, number][], thick: number, flat: 'upright' | 'level', at = 0): THREE.BufferGeometry {
  const s = new THREE.Shape(corners.map(([x, y]) => new THREE.Vector2(x, y))), g = new THREE.ExtrudeGeometry(s, { depth: thick * 0.4, bevelEnabled: true, bevelThickness: thick * 0.3, bevelSize: thick * 0.3, bevelSegments: 2 }).translate(0, 0, -thick * 0.2);
  if (flat === 'level') g.rotateX(Math.PI / 2);
  g.translate(0, flat === 'level' ? at : 0, flat === 'upright' ? at : 0);
  const n = g.getAttribute('position').count, a = new Float32Array(n * 4), p = g.getAttribute('position');
  for (let i = 0; i < n; i++) a.set(typeof c === 'function' ? c(flat === 'upright' ? p.getY(i) : Math.abs(p.getZ(i))) : c, i * 4);
  g.setAttribute('color', new THREE.BufferAttribute(a, 4)); g.deleteAttribute('uv');
  return g;
}
function join(list: THREE.BufferGeometry[]): THREE.BufferGeometry {
  const plain = list.map((g) => (g.index ? g : g.setIndex([...Array(g.getAttribute('position').count).keys()]))), out = mergeGeometries(plain, false);
  if (!out) throw new Error('the parts of an aircraft do not fit together');
  for (const g of plain) g.dispose();
  return out;
}

export type Part = 'heli' | 'rotor' | 'tailrotor' | 'bucket' | 'boat' | 'prop';
/** Where the turning parts and the hook sit on their aircraft. */
export const MOUNT = {
  rotor: [0.25, 4.62, 0], rotorRadius: 10.65, tailrotor: [-11.95, 4.75, -0.42], tailRadius: 1.95, hook: [0.1, 0.42, 0],
  props: [[4.2, 4.3, -3.55], [4.2, 4.3, 3.55]], propRadius: 1.985,
} as const;
/** Metres from the hook to the bottom of the bucket. */
export const LINE = 14.5;

export function buildPart(part: Part): THREE.BufferGeometry {
  if (part === 'rotor') {
    const blade = (i: number) => [box(BLADE, 9.1, 0.06, 0.52, 5.35, 0, 0), box(TIP, 0.75, 0.062, 0.52, 10.25, 0, 0), box(STEEL, 1, 0.16, 0.2, 0.6, 0, 0)].map((g) => g.rotateZ(0.035).rotateY((i * Math.PI * 2) / 5));
    return join([...[0, 1, 2, 3, 4].flatMap(blade), tint(new THREE.CylinderGeometry(0.34, 0.46, 0.42, 14), STEEL)]);
  }
  if (part === 'tailrotor') return join([...[0, 1, 2].map((i) => box(BLADE, 1.8, 0.04, 0.27, 1, 0, 0).rotateY((i * Math.PI * 2) / 3)), tint(new THREE.CylinderGeometry(0.16, 0.16, 0.3, 10), STEEL)]);
  if (part === 'prop') return join([...[0, 1, 2, 3].map((i) => box(BLADE, 1.9, 0.05, 0.24, 1.02, 0, 0, [0.5, 0, 0]).rotateY((i * Math.PI) / 2)), tint(new THREE.ConeGeometry(0.34, 0.85, 14).translate(0, 0.4, 0), RED)]);
  if (part === 'bucket') {
    // foot of the bag at y = 0, the hook at y = LINE
    const bag = skin([{ at: 0, y: 0, w: 0.5, h: 0.5 }, { at: 0.12, y: 0, w: 0.72, h: 0.72 }, { at: 0.7, y: 0, w: 0.98, h: 0.98 }, { at: 1.5, y: 0, w: 1.12, h: 1.12 }, { at: 1.95, y: 0, w: 1.13, h: 1.13 }], (_x, y, z) => (Math.abs((Math.atan2(y, z) / Math.PI) * 6 - Math.round((Math.atan2(y, z) / Math.PI) * 6)) < 0.09 ? DARK : CLOTH), { around: 36 }).rotateZ(Math.PI / 2);
    const rim = tint(new THREE.TorusGeometry(1.13, 0.05, 6, 28).rotateX(Math.PI / 2).translate(0, 1.95, 0), DARK), top = 5.2;
    return join([bag, rim, ...Array.from({ length: 8 }, (_, i) => { const a = (i / 8) * Math.PI * 2; return bar(DARK, 0.018, [Math.cos(a) * 1.13, 1.95, Math.sin(a) * 1.13], [0, top, 0], 0.018, 4); }), tint(new THREE.CylinderGeometry(0.16, 0.2, 0.5, 10).translate(0, top, 0), STEEL), bar(DARK, 0.035, [0, top, 0], [0, LINE, 0], 0.035, 5)]);
  }
  if (part === 'heli') {
    const coat = (x: number, y: number): Paint => (x > 3.75 && y > 1.72 && y < 2.75 && x < 5.95 ? GLASS : x < -7.2 && x > -9.6 ? FLAME : y < 1.25 ? GREY : PALE);
    const hull = skin([{ at: 6.35, y: 1.6, w: 0.1, h: 0.1 }, { at: 6.1, y: 1.6, w: 0.6, h: 0.6 }, { at: 5.4, y: 1.63, w: 0.98, h: 0.98 }, { at: 4.5, y: 1.72, w: 1.2, h: 1.24 }, { at: 3.5, y: 1.78, w: 1.25, h: 1.32 }, { at: 0, y: 1.78, w: 1.25, h: 1.32 }, { at: -3.3, y: 1.8, w: 1.25, h: 1.3 }, { at: -4.7, y: 1.98, w: 1.12, h: 1.1 }, { at: -5.9, y: 2.35, w: 0.74, h: 0.76 }, { at: -6.8, y: 2.6, w: 0.46, h: 0.52 }, { at: -8.8, y: 2.72, w: 0.36, h: 0.42 }, { at: -11.2, y: 2.86, w: 0.24, h: 0.3 }, { at: -12, y: 2.95, w: 0.1, h: 0.18 }], coat, { square: 2.5, around: 30, fine: 6 });
    const engines = skin([{ at: 3.15, y: 3.38, w: 0.55, h: 0.3 }, { at: 2.7, y: 3.42, w: 0.86, h: 0.46 }, { at: 0.6, y: 3.45, w: 0.9, h: 0.52 }, { at: -1.6, y: 3.4, w: 0.82, h: 0.5 }, { at: -3.4, y: 3.2, w: 0.5, h: 0.32 }, { at: -4.6, y: 2.95, w: 0.2, h: 0.12 }], GREY, { square: 2.8 });
    const parts = [hull, engines, ...[-0.42, 0.42].map((z) => bar(DARK, 0.3, [3.0, 3.42, z], [3.24, 3.42, z], 0.26, 16)), ...[-1, 1].map((s) => bar(DARK, 0.2, [-0.9, 3.4, s * 0.8], [-1.25, 3.45, s * 1.12], 0.2, 12)),
      bar(STEEL, 0.3, [0.25, 3.8, 0], [0.25, 4.6, 0], 0.2, 12), plate((y) => (y > 4.2 ? FLAME : PALE), [[-10.6, 2.9], [-12.0, 2.9], [-12.75, 5.35], [-12.0, 5.4]], 0.2, 'upright'), plate(PALE, [[-9.5, -1.4], [-10.25, -1.4], [-10.45, 1.4], [-9.6, 1.4]], 0.12, 'level', 2.85), bar(STEEL, 0.13, [-11.95, 4.75, 0], [-11.95, 4.75, -0.42], 0.13, 8)];
    // tanks along the sides, wheels, windows, door rail
    for (const s of [-1, 1]) {
      parts.push(skin([{ at: 2.3, y: 1.02, w: 0.05, h: 0.05, z: s * 1.52 }, { at: 2.05, y: 1.02, w: 0.36, h: 0.4, z: s * 1.5 }, { at: 0, y: 1.02, w: 0.42, h: 0.46, z: s * 1.5 }, { at: -2.2, y: 1.02, w: 0.36, h: 0.4, z: s * 1.5 }, { at: -2.45, y: 1.02, w: 0.05, h: 0.05, z: s * 1.52 }], GREY));
      parts.push(tint(new THREE.CylinderGeometry(0.43, 0.43, 0.28, 18).rotateX(Math.PI / 2).translate(-0.85, 0.43, s * 2.15), RUBBER), bar(STEEL, 0.07, [-0.85, 0.45, s * 2.05], [-0.4, 1.7, s * 1.25]), bar(STEEL, 0.05, [-0.85, 0.45, s * 2.05], [-2.0, 1.1, s * 1.2]), tint(new THREE.CylinderGeometry(0.29, 0.29, 0.16, 16).rotateX(Math.PI / 2).translate(4.15, 0.29, s * 0.16), RUBBER));
      for (let i = 0; i < 6; i++) parts.push(pane(0.24, 2.75 - i * 1.02, 2.12, s * 1.262));
      parts.push(box(DARK, 0.05, 1.5, 0.02, 3.42, 1.75, s * 1.262));
    }
    parts.push(bar(STEEL, 0.07, [4.15, 0.3, 0], [4.05, 0.9, 0]), box(DARK, 0.04, 0.5, 1.5, 5.62, 2.2, 0, [0, 0, 0.6]));
    return join(parts);
  }
  // the flying boat
  const coat = (x: number, y: number, z: number): Paint => (x > 4.1 && x < 6.35 && y > 2.65 && y < 3.42 ? GLASS : y < 1.35 ? [0.66, 0.66, 0.62, 0.5] : Math.abs(y - (1.75 + Math.max(0, -x - 3) * 0.12)) < 0.2 && Math.abs(z) > 0.12 ? RED : YELLOW);
  const hull = skin([{ at: 8.55, y: 2.2, w: 0.08, h: 0.1 }, { at: 8.2, y: 2.15, w: 0.5, h: 0.55 }, { at: 7.2, y: 2.0, w: 0.95, h: 1.05 }, { at: 5.9, y: 1.95, w: 1.2, h: 1.42 }, { at: 4.4, y: 1.92, w: 1.28, h: 1.6 }, { at: 0, y: 1.92, w: 1.28, h: 1.6 }, { at: -2.8, y: 1.95, w: 1.24, h: 1.56 }, { at: -3.3, y: 2.12, w: 1.2, h: 1.4 }, { at: -6.2, y: 2.62, w: 0.92, h: 1.05 }, { at: -9, y: 3.05, w: 0.56, h: 0.72 }, { at: -11, y: 3.35, w: 0.2, h: 0.42 }], coat, { square: 2.7, around: 34, fine: 7 });
  const parts = [hull, box([0.5, 0.5, 0.47, 0.5], 6.5, 0.34, 0.12, 3.2, 0.42, 0),
    // wing and tail
    skin([{ at: -14.3, y: 4.02, w: 1.55, h: 0.05, z: 0 }, { at: -14.1, y: 4.02, w: 1.72, h: 0.2, z: 0 }, { at: -6, y: 4.0, w: 1.75, h: 0.26, z: 0 }, { at: 0, y: 4.0, w: 1.75, h: 0.27, z: 0 }, { at: 6, y: 4.0, w: 1.75, h: 0.26, z: 0 }, { at: 14.1, y: 4.02, w: 1.72, h: 0.2, z: 0 }, { at: 14.3, y: 4.02, w: 1.55, h: 0.05, z: 0 }], (_x, _y, z) => (Math.abs(z) > 11.6 ? RED : YELLOW), { across: true, around: 18, fine: 8 }),
    skin([{ at: 1.6, y: 3.72, w: 0.5, h: 0.3 }, { at: 0, y: 3.74, w: 0.72, h: 0.38 }, { at: -1.9, y: 3.6, w: 0.5, h: 0.3 }], YELLOW),
    plate((y) => (y > 6.4 ? RED : YELLOW), [[-7.4, 3.5], [-11.35, 3.3], [-11.95, 8.95], [-9.9, 8.95], [-9.0, 6.6]], 0.34, 'upright'), plate(YELLOW, [[-9.25, -5.48], [-11.3, -5.48], [-11.5, 5.48], [-9.25, 5.48]], 0.24, 'level', 5.7)];
  for (const s of [-1, 1]) {
    parts.push(skin([{ at: 4.05, y: 4.3, w: 0.34, h: 0.34, z: s * 3.55 }, { at: 3.4, y: 4.28, w: 0.55, h: 0.6, z: s * 3.55 }, { at: 1.6, y: 4.22, w: 0.6, h: 0.68, z: s * 3.55 }, { at: -1.4, y: 4.12, w: 0.5, h: 0.5, z: s * 3.55 }, { at: -3, y: 4.1, w: 0.12, h: 0.12, z: s * 3.55 }], (x) => (x > 3.5 ? RED : YELLOW)), bar(DARK, 0.14, [0.4, 3.78, s * 4.05], [-0.7, 3.7, s * 4.2], 0.14, 8));
    // floats under the wing tips
    parts.push(skin([{ at: 1.9, y: 2.62, w: 0.05, h: 0.08, z: s * 12.6 }, { at: 1.4, y: 2.55, w: 0.3, h: 0.32, z: s * 12.6 }, { at: -0.4, y: 2.55, w: 0.34, h: 0.36, z: s * 12.6 }, { at: -1.9, y: 2.72, w: 0.06, h: 0.1, z: s * 12.6 }], RED), bar(YELLOW, 0.09, [0.4, 2.8, s * 12.6], [0.4, 3.95, s * 12.6]), bar(YELLOW, 0.09, [-0.7, 2.8, s * 12.6], [-0.7, 3.95, s * 12.6]));
    for (let i = 0; i < 3; i++) parts.push(pane(0.2, 2.4 - i * 1.9, 2.62, s * 1.282));
    parts.push(box(DARK, 0.9, 0.05, 0.02, -4.6, 2.5, s * 1.09));
  }
  return join(parts);
}
