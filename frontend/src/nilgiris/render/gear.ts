// Parts that the models of people and vehicles lack and that move by themselves, built here: the nozzle of a hose and pieces of the
// hose, the plates of the bulldozer's tracks, the earth in front of its blade, and a log for the chainsaw. Colours are light values with
// a fourth number for how matt they are, as in aircraft.ts. Model axes: x forwards, y up, z to the right, metres.
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { roll } from '../planting';

type Paint = readonly [number, number, number, number];
const BRASS: Paint = [0.55, 0.32, 0.06, 0.4], BLACK: Paint = [0.02, 0.02, 0.022, 0.8], CANVAS: Paint = [0.72, 0.5, 0.09, 1], IRON: Paint = [0.07, 0.058, 0.048, 0.7], WORN: Paint = [0.3, 0.28, 0.26, 0.42];

function tint(g: THREE.BufferGeometry, c: Paint | ((x: number, y: number, z: number, n: number) => Paint)): THREE.BufferGeometry {
  const p = g.getAttribute('position'), a = new Float32Array(p.count * 4);
  for (let i = 0; i < p.count; i++) a.set(typeof c === 'function' ? c(p.getX(i), p.getY(i), p.getZ(i), i) : c, i * 4);
  g.setAttribute('color', new THREE.BufferAttribute(a, 4)); g.deleteAttribute('uv');
  return g;
}
const join = (l: THREE.BufferGeometry[]) => { const g = mergeGeometries(l.map((q) => (q.index ? q : q.setIndex([...Array(q.getAttribute('position').count).keys()]))), false)!; for (const q of l) q.dispose(); return g; };
/** A round bar along x. */
const rod = (c: Paint, r1: number, r2: number, from: number, to: number, y = 0, around = 12) => tint(new THREE.CylinderGeometry(r2, r1, to - from, around).rotateZ(-Math.PI / 2).translate((from + to) / 2, y, 0), c);

export type Gear = 'nozzle' | 'hose' | 'shoe' | 'earth' | 'log';
/** Metres between two joints of a hose, between two track plates, and to each end of a log. */
export const HOSE = 0.42, SHOE = 0.235, LOG = 1.7;

/** The way of the plates round the wheels of a bulldozer's track, seen from the right (x, y), measured on its model; closed. */
const TRACK: readonly [number, number][] = [[1.55, 0.07], [-2.75, 0.07], [-3.08, 0.2], [-3.2, 0.52], [-3.12, 0.92], [-2.5, 1.72], [-2.12, 2.06], [-1.62, 2.18], [-1.1, 2.06], [0.45, 1.42], [1.42, 1.17], [1.86, 0.92], [2.02, 0.58], [1.88, 0.22]];
/** Middle and half the width of a track, metres to the side. */
export const TRACK_AT = 1.36;
export const TRACK_LONG = TRACK.reduce((s, [x, y], i) => { const [u, v] = TRACK[(i + 1) % TRACK.length]; return s + Math.hypot(u - x, v - y); }, 0);
/** A place on the track, `at` metres along it, and its direction (radians, up from forwards). The plates on the ground move back when `at` grows, as they do under a machine that goes forwards. */
export function onTrack(at: number, out: { x: number; y: number; a: number }) {
  at = ((at % TRACK_LONG) + TRACK_LONG) % TRACK_LONG;
  for (let i = 0; i < TRACK.length; i++) {
    const [x, y] = TRACK[i], [u, v] = TRACK[(i + 1) % TRACK.length], l = Math.hypot(u - x, v - y);
    if (at <= l) { const k = at / l; out.x = x + (u - x) * k; out.y = y + (v - y) * k; out.a = Math.atan2(v - y, u - x); return out; }
    at -= l;
  }
  return out;
}

export function buildGear(part: Gear): THREE.BufferGeometry {
  if (part === 'nozzle') return join([rod(BLACK, 0.034, 0.034, -0.24, 0.02), rod(BRASS, 0.042, 0.042, 0.02, 0.09), rod(BRASS, 0.034, 0.019, 0.09, 0.34), rod(BLACK, 0.026, 0.026, 0.34, 0.38), tint(new THREE.BoxGeometry(0.03, 0.13, 0.03).rotateZ(0.35).translate(-0.08, -0.08, 0), BLACK)]);
  // (a little longer than the way between two joints, so that no gap shows where it bends)
  if (part === 'hose') return rod(CANVAS, 0.036, 0.036, -0.03, HOSE + 0.03, 0.036, 8);
  if (part === 'shoe') return join([tint(new THREE.BoxGeometry(SHOE * 0.86, 0.045, 0.6), IRON), tint(new THREE.BoxGeometry(0.04, 0.1, 0.6).translate(-0.07, 0.065, 0), WORN)]);
  if (part === 'earth') {
    // a heap as wide as the blade, steep towards it and lumpy
    const g = new THREE.IcosahedronGeometry(1, 5), p = g.getAttribute('position');
    for (let i = 0; i < p.count; i++) {
      let x = p.getX(i), y = p.getY(i), z = p.getZ(i); const at = Math.round(x * 9) * 31 + Math.round(y * 9) * 7 + Math.round(z * 9), lump = 1 + 0.13 * Math.sin(z * 9 + x * 4) * Math.sin(y * 8 + 1 + z * 5) + 0.1 * (roll(Math.abs(at), 3, 421) - 0.5);
      x *= lump; y = Math.max(-0.12, y * lump); z *= lump;
      p.setXYZ(i, x * 0.95 + 0.35, y * 0.82, z * 2.05);
    }
    g.computeVertexNormals();
    return tint(g, (x, y, z, n) => { const k = 0.72 + 0.5 * roll(n, 5, 422) * (0.6 + 0.4 * Math.sin(x * 7 + z * 5)), d = 0.8 + 0.25 * y; return [0.175 * k * d, 0.092 * k * d, 0.045 * k * d, 1]; });
  }
  // a felled trunk along z, bark and two pale ends
  const bark = new THREE.CylinderGeometry(0.24, 0.27, LOG * 2, 18, 12, true).rotateX(Math.PI / 2).translate(0, 0.25, 0), end = (z: number) => tint(new THREE.CircleGeometry(z > 0 ? 0.24 : 0.27, 18).rotateY(z > 0 ? 0 : Math.PI).translate(0, 0.25, z * LOG), [0.5, 0.33, 0.16, 1]);
  return join([tint(bark, (x, y, z) => { const k = 0.7 + 0.5 * roll(Math.round(Math.atan2(y - 0.25, x) * 4) + 20, Math.round(z * 3) + 20, 423); return [0.085 * k, 0.058 * k, 0.036 * k, 1]; }), end(1), end(-1)]);
}
