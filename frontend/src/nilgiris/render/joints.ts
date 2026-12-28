// Which part of a model moves with which joint. The models of people and vehicles came in one piece; when one has loaded, every point of
// its mesh is given up to four bones here: people by the limb it lies on (puppet.ts), wheels by the loose piece they are, the blade of
// the bulldozer by where it is, because that model is a single skin. No three.js: movetest.ts checks it in Node.
import { BONE, BONES, PEOPLE, type PersonRig } from './puppet';

type V = readonly [number, number, number];
export interface Skin { /** four bones of each point, and how much each of them counts (0 to 255, together 255) */ bone: Uint8Array; share: Uint8Array }

const clamp = (v: number, a: number, b: number) => (v < a ? a : v > b ? b : v);
const ease = (a: number, b: number, v: number) => { const t = clamp((v - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };

/** Loose pieces of a mesh: points at the same place count as one. */
export function pieces(P: Float32Array, index: ArrayLike<number>) {
  const n = P.length / 3, same = new Int32Array(n), first = new Map<string, number>(), up = new Int32Array(n);
  for (let i = 0; i < n; i++) { const k = `${Math.round(P[i * 3] * 5e3)},${Math.round(P[i * 3 + 1] * 5e3)},${Math.round(P[i * 3 + 2] * 5e3)}`, f = first.get(k); if (f === undefined) first.set(k, i); same[i] = f ?? i; up[i] = i; }
  const find = (i: number) => { while (up[i] !== i) i = up[i] = up[up[i]]; return i; };
  for (let i = 0; i < n; i++) up[find(i)] = find(same[i]);
  for (let i = 0; i + 2 < index.length; i += 3) { const a = find(index[i]); up[find(index[i + 1])] = a; up[find(index[i + 2])] = a; }
  const list = new Map<number, { points: number[]; lo: [number, number, number]; hi: [number, number, number] }>();
  for (let i = 0; i < n; i++) {
    const r = find(i); let o = list.get(r);
    if (!o) list.set(r, (o = { points: [], lo: [9e9, 9e9, 9e9], hi: [-9e9, -9e9, -9e9] }));
    o.points.push(i);
    for (let k = 0; k < 3; k++) { o.lo[k] = Math.min(o.lo[k], P[i * 3 + k]); o.hi[k] = Math.max(o.hi[k], P[i * 3 + k]); }
  }
  return { same, list: [...list.values()] };
}

/** Keeps the four bones that count most. */
function pack(W: Float32Array, n: number, bones: number): Skin {
  const bone = new Uint8Array(n * 4), share = new Uint8Array(n * 4);
  for (let i = 0; i < n; i++) {
    const best: [number, number][] = [];
    for (let b = 0; b < bones; b++) { const w = W[i * bones + b]; if (w > 0.004) best.push([w, b]); }
    best.sort((a, b) => b[0] - a[0]); best.length = Math.min(4, best.length);
    const sum = best.reduce((a, q) => a + q[0], 0) || 1; let left = 255;
    best.forEach(([w, b], k) => { const s = Math.min(left, Math.round((w / sum) * 255)); bone[i * 4 + k] = b; share[i * 4 + k] = s; left -= s; });
    share[i * 4] += left;
  }
  return { bone, share };
}

/** Bones of a person. P: places in metres, three numbers a point. */
export function dress(r: PersonRig, P: Float32Array, index: ArrayLike<number>): Skin {
  const n = P.length / 3, W = new Float32Array(n * BONES), { same, list } = pieces(P, index);
  /** distance to a bone, measured by how thick the limb is there, and how far along the bone (metres) */
  const near = (x: number, y: number, z: number, a: V, b: V, thick: number) => {
    const dx = b[0] - a[0], dy = b[1] - a[1], dz = b[2] - a[2], l = Math.hypot(dx, dy, dz), t = ((x - a[0]) * dx + (y - a[1]) * dy + (z - a[2]) * dz) / l, k = clamp(t, 0, l) / l;
    return { d: Math.hypot(x - a[0] - dx * k, y - a[1] - dy * k, z - a[2] - dz * k) / thick, t };
  };
  const past = (h: V, e: V, m: number): V => { const l = Math.hypot(h[0] - e[0], h[1] - e[1], h[2] - e[2]); return [h[0] + ((h[0] - e[0]) / l) * m, h[1] + ((h[1] - e[1]) / l) * m, h[2] + ((h[2] - e[2]) / l) * m]; };
  const inner = (s: V): V => [s[0], s[1], s[2] * 0.62], LIMBS = [
    { s: r.sa, e: r.ea, h: r.ha, far: past(r.ha, r.ea, 0.15), up: BONE.armA, thick: 0.07, low: 0.055 }, { s: r.sb, e: r.eb, h: r.hb, far: past(r.hb, r.eb, 0.15), up: BONE.armB, thick: 0.07, low: 0.055 },
    { s: r.pa, e: r.ka, h: r.aa, far: r.ta, up: BONE.thighA, thick: 0.095, low: 0.07 }, { s: r.pb, e: r.kb, h: r.ab, far: r.tb, up: BONE.thighB, thick: 0.095, low: 0.07 },
  ];
  /** 0: trunk and head; 1, 2: arms, unless the piece has none; 3, 4: legs */
  const part = (x: number, y: number, z: number, arms = true): number => {
    let best = 0, least = Math.min(near(x, y, z, r.pelvis, r.waist, 0.165).d, near(x, y, z, r.waist, r.neck, 0.165).d, near(x, y, z, inner(r.sa), inner(r.sb), 0.115).d, near(x, y, z, r.neck, r.top, 0.12).d);
    LIMBS.forEach((l, i) => { if (i < 2 && !arms) return; const d = Math.min(near(x, y, z, l.s, l.e, l.thick).d, near(x, y, z, l.e, l.h, l.low).d, near(x, y, z, l.h, l.far, i < 2 ? 0.06 : 0.065).d); if (d < least) { least = d; best = i + 1; } });
    return best;
  };
  /** The shares at a place, when it is known which limb it belongs to. */
  const weigh = (x: number, y: number, z: number, p: number, w: Float32Array, o: number) => {
    const spine = near(x, y, z, r.waist, r.neck, 1).t, chest = ease(-0.1, 0.09, spine), head = ease(-0.045, 0.045, near(x, y, z, r.neck, r.top, 1).t);
    let trunk = 1;
    if (p) {
      const l = LIMBS[p - 1], arm = p < 3, a = near(x, y, z, l.s, l.e, 1), b = near(x, y, z, l.e, l.h, 1), up = arm ? ease(-0.06, 0.07, a.t) : ease(-0.05, 0.12, a.t), low = ease(arm ? -0.05 : -0.06, arm ? 0.05 : 0.06, b.t);
      // boots: everything below or in front of the ankle
      const foot = arm ? 0 : Math.max(ease(-0.05, 0.04, near(x, y, z, l.h, past(l.h, l.e, 0.1), 1).t), ease(0.02, 0.08, near(x, y, z, l.h, l.far, 1).t) * low);
      trunk = 1 - up; w[o + l.up] += up * (1 - low); w[o + l.up + 1] += up * low * (1 - foot); if (foot) w[o + l.up + 2] += up * low * foot;
    }
    w[o + BONE.hips] += trunk * (1 - chest); w[o + BONE.chest] += trunk * chest * (1 - head); w[o + BONE.head] += trunk * chest * head;
  };
  for (const c of list) {
    const big = Math.max(c.hi[0] - c.lo[0], c.hi[1] - c.lo[1], c.hi[2] - c.lo[2]);
    if (r.tool?.is(c.lo, c.hi)) { for (const i of c.points) W[i * BONES + BONE.tool] = 1; continue; }
    // buttons, buckles, eyes, helmets: small pieces stay as they are and go with what is under them
    if (big < 0.3) {
      const w = new Float32Array(BONES), x = (c.lo[0] + c.hi[0]) / 2, y = (c.lo[1] + c.hi[1]) / 2, z = (c.lo[2] + c.hi[2]) / 2;
      if (y > r.neck[1] + 0.05) w[BONE.head] = 1; else if (r.belt && y > r.belt[0] && y < r.belt[1]) w[BONE.hips] = 1; else weigh(x, y, z, part(x, y, z), w, 0);
      for (const i of c.points) W.set(w, i * BONES);
      continue;
    }
    let of = c.points.map((i) => part(P[i * 3], P[i * 3 + 1], P[i * 3 + 2])); const count = [0, 0, 0, 0, 0];
    for (const p of of) count[p]++;
    // trousers and belts have no arms, however close a hand is
    if (count[1] + count[2] < of.length * 0.7 && c.hi[1] < Math.min(r.ea[1], r.eb[1])) of = c.points.map((i) => part(P[i * 3], P[i * 3 + 1], P[i * 3 + 2], false));
    // a loose sleeve or trouser leg belongs to its limb as a whole
    const whole = [1, 2, 3, 4].find((p) => count[p] > of.length * 0.7) ?? 0;
    c.points.forEach((i, k) => weigh(P[i * 3], P[i * 3 + 1], P[i * 3 + 2], whole || of[k], W, i * BONES));
  }
  // cloth does not tear: neighbours share what they are given, a few times over
  const next = new Float32Array(W.length), sum = new Float32Array(n), T = index.length;
  for (let round = 0; round < 3; round++) {
    next.fill(0); sum.fill(0);
    for (let i = 0; i < T; i += 3) for (let k = 0; k < 3; k++) { const a = same[index[i + k]], b = same[index[i + ((k + 1) % 3)]]; for (const [u, v] of [[a, b], [b, a]]) { sum[u]++; for (let q = 0; q < BONES; q++) next[u * BONES + q] += W[v * BONES + q]; } }
    for (let i = 0; i < n; i++) { const s = same[i]; if (s !== i || !sum[i] || W[i * BONES + BONE.tool] > 0) continue; for (let q = 0; q < BONES; q++) W[i * BONES + q] = W[i * BONES + q] * 0.5 + (next[i * BONES + q] / sum[i]) * 0.5; }
    for (let i = 0; i < n; i++) if (same[i] !== i) for (let q = 0; q < BONES; q++) W[i * BONES + q] = W[same[i] * BONES + q];
  }
  return pack(W, n, BONES);
}

// ------------------------------------------------------------------ vehicles

/** Wheels: middle of the axle (x, y) and radius; z: a front wheel by itself, because it steers. blade: where the skin starts to lift, where all of it does, and what it turns about. */
export interface CarRig { wheels: readonly { x: number; y: number; r: number; z?: number }[]; blade?: { from: number; to: number; about: V } }
export const CARS: Record<string, CarRig> = {
  engine: { wheels: [{ x: 2.825, y: 0.41, r: 0.415, z: -0.93 }, { x: 2.825, y: 0.41, r: 0.415, z: 0.93 }, { x: -1.43, y: 0.41, r: 0.415 }] },
  tanker: { wheels: [{ x: 2.68, y: 0.575, r: 0.58, z: -1.05 }, { x: 2.68, y: 0.575, r: 0.58, z: 1.05 }, { x: -1.16, y: 0.575, r: 0.58 }, { x: -2.73, y: 0.575, r: 0.58 }] },
  // the arms of the blade turn about a point at the side of the tracks
  dozer: { wheels: [], blade: { from: 2.02, to: 2.75, about: [-0.2, 0.75, 0] } },
};
/** Bones of a vehicle: its body, its wheels, its blade. */
export const carBones = (r: CarRig) => 1 + r.wheels.length + (r.blade ? 1 : 0);

export function mount(r: CarRig, P: Float32Array, index: ArrayLike<number>): Skin {
  const n = P.length / 3, bones = carBones(r), W = new Float32Array(n * bones), { list } = pieces(P, index);
  for (let i = 0; i < n; i++) W[i * bones] = 1;
  const set = (i: number, b: number, k: number) => { W[i * bones] = 1 - k; W[i * bones + b] = k; };
  r.wheels.forEach((w, q) => {
    for (const c of list) {
      const x = (c.lo[0] + c.hi[0]) / 2, y = (c.lo[1] + c.hi[1]) / 2;
      // a piece that lies inside the wheel and is centred on the axle
      if (w.z !== undefined && (c.lo[2] + c.hi[2]) * w.z < 0) continue;
      if (Math.abs(x - w.x) < 0.06 && Math.abs(y - w.y) < 0.06 && c.hi[0] - c.lo[0] < w.r * 2.12 && c.hi[1] - c.lo[1] < w.r * 2.12 && Math.abs(c.hi[0] - c.lo[0] - (c.hi[1] - c.lo[1])) < 0.08) for (const i of c.points) set(i, q + 1, 1);
    }
  });
  if (r.blade) { const b = r.blade; for (let i = 0; i < n; i++) { const x = P[i * 3], y = P[i * 3 + 1]; const k = ease(b.from, b.to, x) * (1 - ease(2.0, 2.5, y - Math.max(0, x - 3) * 2)); if (k > 0) set(i, bones - 1, k); } }
  return pack(W, n, bones);
}
/** Writes the matrices of a vehicle. roll: radians its wheels have turned; steer: radians the front ones point to the right; lift: radians the blade is raised. */
export function driveCar(r: CarRig, roll: number, steer: number, lift: number, out: Float32Array, at = 0) {
  const set = (b: number, m: readonly number[], x: number, y: number, z = 0) => { const o = at + b * 12; for (let k = 0; k < 9; k++) out[o + Math.floor(k / 3) * 4 + (k % 3)] = m[k]; out[o + 3] = x - (m[0] * x + m[1] * y + m[2] * z); out[o + 7] = y - (m[3] * x + m[4] * y + m[5] * z); out[o + 11] = z - (m[6] * x + m[7] * y + m[8] * z); };
  set(0, [1, 0, 0, 0, 1, 0, 0, 0, 1], 0, 0);
  r.wheels.forEach((w, q) => {
    const a = roll / w.r, c = Math.cos(a), s = Math.sin(a), t = w.z === undefined ? 0 : steer, k = Math.cos(t), n = Math.sin(t);
    // (rolling forwards the top of a wheel goes forwards)
    set(q + 1, [k * c, k * s, -n, -s, c, 0, n * c, n * s, k], w.x, w.y, w.z);
  });
  if (r.blade) { const c = Math.cos(lift), s = Math.sin(lift); set(carBones(r) - 1, [c, -s, 0, s, c, 0, 0, 0, 1], r.blade.about[0], r.blade.about[1]); }
}

/** Bones of a model, if it has any. */
export function skinOf(id: string, P: Float32Array, index: ArrayLike<number>): { skin: Skin; bones: number } | null {
  if (PEOPLE[id]) return { skin: dress(PEOPLE[id], P, index), bones: BONES };
  if (CARS[id]) return { skin: mount(CARS[id], P, index), bones: carBones(CARS[id]) };
  return null;
}
