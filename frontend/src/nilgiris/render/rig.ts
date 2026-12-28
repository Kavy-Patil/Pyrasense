// How an animal moves. Every model ships with a plain skeleton (joint positions in metres, animal facing +x, y up).
// This file turns "walking at 1.2 m/s, head down, on this slope" into one matrix per bone, so no recorded animation
// is needed: feet are placed on the ground first and the legs are then solved to reach them. What an animal has in mind, where it
// looks and what it does between its walks comes from life.ts.
import { ACT } from './life';

export type Gait =
  | 'ungulate' | 'bovine' | 'pig' | 'carnivore' | 'bear' | 'elephant' | 'low' | 'slink'
  | 'bound' | 'primate' | 'sit' | 'croc' | 'bird' | 'flap' | 'soar' | 'snake';

/** name, parent index, start joint xyz, end joint xyz */
export type BoneRow = [string, number, number, number, number, number, number, number];

interface Leg {
  up: number; lo: number; ca: number; ft: number;
  front: boolean; side: 1 | -1;
  l1: number; l2: number;
  /** resting place of the foot joint and its height above the ground */
  nx: number; ny: number; nz: number;
  /** last leg segment (hock or wrist to foot joint) and where it starts to be vertical */
  cx: number; cy: number; cz: number;
  reach: number;
}

export interface Rig {
  gait: Gait;
  n: number;
  h: number;
  parent: Int16Array;
  a: Float64Array;
  /** unit direction of every bone */
  d: Float64Array;
  len: Float64Array;
  legs: Leg[];
  hip: number;
  belly: number;
  /** walks on the whole hind foot (hare, marten): the foot is raised when it runs */
  flat: boolean;
  spine: number[]; neck: number[]; head: number; tail: number[]; trunk: number[];
  earL: number; earR: number;
  wingL: number[]; wingR: number[];
  /** neck and head turns that bring the muzzle to the ground */
  down: { neck: number; head: number; crouch: number; reach: number };
}

/** Everything the solver needs to know about one animal at one moment. */
export interface Pose {
  x: number; y: number; z: number;
  yaw: number;
  size: number;
  /** ground slope along and across the body, metres per metre */
  slopeX: number; slopeZ: number;
  speed: number;
  /** position in the stride, in cycles */
  phase: number;
  graze: number; rest: number; alert: number;
  /** head turned to the left (below 0: to the right) and raised (below 0: lowered), radians */
  look: number; nod: number;
  bend: number; bank: number;
  /** weight on the legs at z above 0 (1) or below 0 (-1); ears forward (1) or laid back (-1); out of breath, 0 to 1 */
  lean: number; perk: number; heat: number;
  /** tail raised in alarm, and swishing, 0 to 1 */
  flag: number; wag: number;
  /** it runs for its life, 0 to 1: an elephant raises its trunk then */
  fear: number;
  /** a moment of its own (ACT in life.ts), seconds since it began, share of it that is over, how much of it can be seen, and its side (1: z above 0) */
  act: number; at: number; k: number; much: number; side: number;
  t: number; seed: number;
}
/** Somebody who stands and does nothing. */
export const newPose = (): Pose => ({ x: 0, y: 0, z: 0, yaw: 0, size: 1, slopeX: 0, slopeZ: 0, speed: 0, phase: 0, graze: 0, rest: 0, alert: 0, look: 0, nod: 0, bend: 0, bank: 0, lean: 0, perk: 0, heat: 0, flag: 0, wag: 0, fear: 0, act: 0, at: 0, k: 0, much: 1, side: 1, t: 0, seed: 0 });

export const MAX_BONES = 40;
const Q = new Float64Array(MAX_BONES * 4);
const P = new Float64Array(MAX_BONES * 3);
let vx = 0, vy = 0, vz = 0;

const clamp = (v: number, a: number, b: number) => (v < a ? a : v > b ? b : v);
const smooth = (a: number, b: number, v: number) => { const t = clamp((v - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
const mix = (a: number, b: number, t: number) => a + (b - a) * t;
const TAU = Math.PI * 2;
/** share of the neck's bend that happens at the shoulders, and how far a pecking bird tips over */
const LOWER = 0.74, TIP = 0.42;

/** Rotates a vector by bone i's rotation; the result is left in vx, vy, vz. */
function rot(i: number, x: number, y: number, z: number) {
  const k = i * 4, a = Q[k], b = Q[k + 1], c = Q[k + 2], w = Q[k + 3];
  const tx = 2 * (b * z - c * y), ty = 2 * (c * x - a * z), tz = 2 * (a * y - b * x);
  vx = x + w * tx + b * tz - c * ty;
  vy = y + w * ty + c * tx - a * tz;
  vz = z + w * tz + a * ty - b * tx;
}

function setQ(i: number, x: number, y: number, z: number, w: number) {
  const k = i * 4;
  Q[k] = x; Q[k + 1] = y; Q[k + 2] = z; Q[k + 3] = w;
}

/** Bone i = parent p's rotation, then turns about the animal's own axes: x roll, y sideways, z up and down. */
function turn(i: number, p: number, rx: number, ry: number, rz: number) {
  const cx = Math.cos(rx / 2), sx = Math.sin(rx / 2), cy = Math.cos(ry / 2), sy = Math.sin(ry / 2), cz = Math.cos(rz / 2), sz = Math.sin(rz / 2);
  // y * z * x
  const x = cy * cz * sx + sy * sz * cx, y = sy * cz * cx + cy * sz * sx, z = cy * sz * cx - sy * cz * sx, w = cy * cz * cx - sy * sz * sx;
  if (p < 0) { setQ(i, x, y, z, w); return; }
  const k = p * 4, a = Q[k], b = Q[k + 1], c = Q[k + 2], d = Q[k + 3];
  setQ(i, d * x + a * w + b * z - c * y, d * y - a * z + b * w + c * x, d * z + a * y - b * x + c * w, d * w - a * x - b * y - c * z);
}

/** Puts bone i's start joint where its parent carries it. */
function attach(r: Rig, i: number) {
  const p = r.parent[i], a = r.a;
  rot(p, a[i * 3] - a[p * 3], a[i * 3 + 1] - a[p * 3 + 1], a[i * 3 + 2] - a[p * 3 + 2]);
  P[i * 3] = P[p * 3] + vx; P[i * 3 + 1] = P[p * 3 + 1] + vy; P[i * 3 + 2] = P[p * 3 + 2] + vz;
}

/** Bone i points along (x, y, z); otherwise it keeps the rotation of bone p. */
function aim(r: Rig, i: number, p: number, x: number, y: number, z: number) {
  const m = Math.hypot(x, y, z) || 1;
  x /= m; y /= m; z /= m;
  rot(p, r.d[i * 3], r.d[i * 3 + 1], r.d[i * 3 + 2]);
  let ax = vy * z - vz * y, ay = vz * x - vx * z, az = vx * y - vy * x, aw = 1 + vx * x + vy * y + vz * z;
  const n = Math.hypot(ax, ay, az, aw);
  if (n < 1e-6) { ax = 0; ay = 0; az = 1; aw = 0; } else { ax /= n; ay /= n; az /= n; aw /= n; }
  const k = p * 4, qx = Q[k], qy = Q[k + 1], qz = Q[k + 2], qw = Q[k + 3];
  setQ(i, aw * qx + ax * qw + ay * qz - az * qy, aw * qy - ax * qz + ay * qw + az * qx, aw * qz + ax * qy - ay * qx + az * qw, aw * qw - ax * qx - ay * qy - az * qz);
}

export function buildRig(bones: BoneRow[], h: number, gait: Gait, belly: number): Rig {
  const n = bones.length;
  const parent = new Int16Array(n), a = new Float64Array(n * 3), d = new Float64Array(n * 3), len = new Float64Array(n);
  const id = new Map<string, number>();
  bones.forEach((b, i) => {
    id.set(b[0], i);
    parent[i] = b[1];
    const dx = b[5] - b[2], dy = b[6] - b[3], dz = b[7] - b[4], l = Math.hypot(dx, dy, dz) || 1e-6;
    a.set([b[2], b[3], b[4]], i * 3);
    d.set([dx / l, dy / l, dz / l], i * 3);
    len[i] = l;
  });
  const at = (k: string) => id.get(k) ?? -1;
  const chain = (k: string) => { const o: number[] = []; for (let i = 0; at(k + i) >= 0; i++) o.push(at(k + i)); return o; };
  const legs: Leg[] = [];
  for (const f of ['F', 'H']) {
    if (at(`${f}L_up`) < 0) continue;
    // the two sides of some models were built in mid-stride: the resting stance is the mean of both
    const side = (s: string) => {
      const up = at(`${f}${s}_up`), lo = at(`${f}${s}_lo`), ca = at(`${f}${s}_ca`), ft = at(`${f}${s}_ft`);
      return { up, lo, ca, ft, off: a[ft * 3] - a[up * 3] };
    };
    const L = side('L'), R = side('R');
    for (const [k, s] of [[L, 1], [R, -1]] as const) {
      const sg = (Math.sign(a[k.ft * 3 + 2]) || s) as 1 | -1;
      legs.push({
        up: k.up, lo: k.lo, ca: k.ca, ft: k.ft, front: f === 'F', side: sg, l1: len[k.up], l2: len[k.lo],
        nx: (a[L.ft * 3] + a[R.ft * 3]) / 2, ny: (a[L.ft * 3 + 1] + a[R.ft * 3 + 1]) / 2, nz: sg * (Math.abs(a[L.ft * 3 + 2]) + Math.abs(a[R.ft * 3 + 2])) / 2,
        cx: a[k.ft * 3] - a[k.ca * 3], cy: a[k.ft * 3 + 1] - a[k.ca * 3 + 1], cz: a[k.ft * 3 + 2] - a[k.ca * 3 + 2],
        reach: len[k.up] + len[k.lo] + len[k.ca],
      });
    }
  }
  const hind = legs.find((l) => !l.front);
  const r: Rig = {
    gait, n, h, parent, a, d, len, legs,
    hip: hind ? a[hind.up * 3 + 1] : h * 0.6,
    belly,
    flat: !!hind && Math.abs(hind.cx) > Math.abs(hind.cy) * 1.5,
    spine: [at('pelvis'), at('spine'), at('chest')].filter((i) => i >= 0),
    neck: [at('neck1'), at('neck2')].filter((i) => i >= 0),
    head: at('head'), tail: chain('tail'), trunk: chain('trunk'),
    earL: at('earL'), earR: at('earR'), wingL: chain('wingL'), wingR: chain('wingR'),
    down: { neck: 0, head: 0, crouch: 0, reach: 0 },
  };
  if (legs.length && r.neck.length && gait !== 'sit' && gait !== 'croc' && gait !== 'elephant') solveDown(r);
  return r;
}

/** Finds how far the neck has to bend for the muzzle to touch the ground. Short necks also reach out a little and dip in front. */
function solveDown(r: Rig) {
  const bird = r.gait === 'bird';
  moment(r, IDLE);
  const nose = (neck: number, head: number, k: number) => {
    r.down = { neck, head, crouch: k * 0.16 * r.h, reach: k * 0.75 };
    body(r, { ...IDLE, graze: 1 }, 0, bird ? -TIP : 0, 0, 0, 0);
    neckHead(r, { ...IDLE, graze: 1 }, 0, 0);
    rot(r.head, r.d[r.head * 3], r.d[r.head * 3 + 1], r.d[r.head * 3 + 2]);
    return P[r.head * 3 + 1] + vy * r.len[r.head];
  };
  const goal = r.h * 0.03;
  const headDir = Math.atan2(r.d[r.head * 3 + 1], r.d[r.head * 3]), aimAt = bird ? -1.2 : -0.95;
  // the least effort wins: bending the neck costs as much as reaching out
  let best = Infinity, keep = r.down;
  for (let k = 0; k <= 1.001; k += 0.1) {
    const dip = Math.atan((k * 0.16 * r.h) / Math.max(0.2 * r.h, Math.abs((r.legs[0]?.nx ?? 0) - (r.legs[r.legs.length - 1]?.nx ?? 0))));
    const f = (v: number) => nose(v, clamp(aimAt - headDir + v + (bird ? TIP : dip), -0.2, 1.9), k);
    let lo = 0, hi = 0;
    while (hi < 2.15 && f(hi) > goal) { lo = hi; hi += 0.1; }
    if (f(hi) > goal && k < 0.95) continue;
    for (let i = 0; i < 12; i++) { const m = (lo + hi) / 2; if (f(m) > goal) lo = m; else hi = m; }
    f(hi);
    const cost = hi + k * 0.95;
    if (cost < best) { best = cost; keep = r.down; }
  }
  r.down = keep;
}
const IDLE = newPose();

/** Length of one full stride at a given speed (animals of every size follow the same rule: Alexander's relative stride length). */
export function strideLength(r: Rig, speed: number, size: number): number {
  const hip = r.hip * size, fr = speed / Math.sqrt(9.81 * hip);
  if (r.gait === 'croc') return hip * 3.2;
  // a hare hops along in short hops, and flies over the ground when it runs
  if (r.gait === 'bound') return hip * Math.max(1.1, 3.3 * Math.pow(fr, 0.85));
  const k = r.gait === 'slink' ? 3.4 : r.gait === 'bird' ? 2.2 : 2.6;
  return hip * Math.max(0.75, k * Math.pow(fr, 0.6));
}

/** What a moment of its own does to the body: filled by moment(), added by the functions below. */
const M = { e: 0, pitch: 0, roll: 0, sink: 0, rise: 0, look: 0, nod: 0, tilt: 0, tail: 0, jump: 0, sits: false };
/** In at the start, out at the end. */
const env = (k: number, a: number, b: number) => smooth(0, a, k) * (1 - smooth(1 - b, 1, k));
function moment(r: Rig, p: Pose) {
  M.e = M.pitch = M.roll = M.sink = M.rise = M.look = M.nod = M.tilt = M.tail = M.jump = 0;
  M.sits = false;
  if (!p.act) return;
  const { k, at, side } = p, up = 1 - smooth(0.2, 0.7, p.rest), heavy = r.gait === 'bovine' || r.gait === 'elephant' || r.gait === 'pig';
  switch (p.act) {
    case ACT.shake: { const e = smooth(0, 0.12, k) * (1 - smooth(0.55, 1, k)), w = at * TAU * (heavy ? 4.6 : 6.8); M.e = e; M.roll = (heavy ? 0.045 : 0.085) * e * up * Math.sin(w); M.tilt = 0.42 * e * Math.sin(w + 1); M.nod = -0.1 * e; M.tail = 0.3 * e; break; }
    case ACT.stretch: { const e = env(k, 0.3, 0.28); M.e = e; M.pitch = -0.27 * e; M.nod = 0.56 * e; M.tail = 1.1 * e; break; }
    case ACT.scratch: {
      // whoever has paws sits down for it; a deer stays on three legs and brings its head down to the hoof
      const e = env(k, 0.24, 0.22); M.sits = r.gait !== 'ungulate' && r.gait !== 'pig'; M.e = e; M.tilt = side * 0.4 * e; M.roll = -side * 0.07 * e;
      if (M.sits) { M.look = -side * 0.75 * e; M.nod = (-0.5 + 0.03 * Math.sin(at * TAU * 5.6)) * e; M.sink = 0.42 * r.hip * e; } else { M.look = -side * 1.15 * e; M.nod = (-0.85 + 0.03 * Math.sin(at * TAU * 5.6)) * e; M.sink = 0.05 * r.h * e; }
      break;
    }
    case ACT.groom: { const e = env(k, 0.24, 0.22); M.e = e; M.look = -side * (heavy ? 1.35 : r.gait === 'bird' ? 2.35 : 1.95) * e; M.nod = (-0.4 + 0.07 * Math.sin(at * TAU * 2.9)) * e; M.tilt = side * 0.25 * e; break; }
    case ACT.stamp: { const e = env(k, 0.1, 0.12); M.e = e; M.nod = -0.07 * e * Math.abs(Math.sin(k * TAU)); break; }
    case ACT.scent: { const e = env(k, 0.22, 0.25); M.e = e; M.nod = (0.36 + 0.025 * Math.sin(at * TAU * 3.1)) * e; M.look = 0.34 * Math.sin(at * 1.7 + p.seed * 9) * e; break; }
    case ACT.nose: { const e = env(k, 0.2, 0.2); M.e = e; M.look = 0.4 * Math.sin(at * 2.1 + p.seed * 9) * e; M.nod = 0.06 * Math.sin(at * TAU * 2.6) * e; break; }
    case ACT.toss: { const e = Math.sin(Math.PI * k); M.e = e; M.nod = 0.5 * Math.sin(Math.PI * Math.min(1, k * 1.5)) - 0.12 * e; M.look = 0.24 * p.side * Math.sin(TAU * k); M.tilt = 0.2 * p.side * Math.sin(TAU * k); break; }
    case ACT.rise: { const e = env(k, 0.2, 0.2); M.e = M.rise = e; M.look = 0.55 * Math.sin(at * 1.6 + p.seed * 9) * e; break; }
    case ACT.leap: M.e = Math.sin(Math.PI * k); M.jump = M.e * 0.4 * r.h; break;
    default: M.e = env(k, 0.2, 0.2);
  }
  if (p.much < 1) { const q = p.much; M.e *= q; M.pitch *= q; M.roll *= q; M.sink *= q; M.rise *= q; M.look *= q; M.nod *= q; M.tilt *= q; M.tail *= q; M.jump *= q; }
}

/** How far the front and the hind end are down while an animal lies down or gets up: hoofed ones kneel first and get up hind end first, the others sit down first. */
let foldF = 0, foldH = 0;
/** Radians by which the trunk is raised (below 0: lowered) against the ground, as body() left it. */
let tipped = 0;
function folds(r: Rig, rest: number) {
  const kneels = r.gait === 'ungulate' || r.gait === 'bovine' || r.gait === 'pig';
  foldF = kneels ? smooth(0, 0.58, rest) : smooth(0.34, 1, rest); foldH = kneels ? smooth(0.4, 1, rest) : smooth(0, 0.62, rest);
}

/** Trunk, from the hips forward. fx is spine flexion (positive: back arched, hind legs tucked). */
function body(r: Rig, p: Pose, lift: number, pitch: number, roll: number, yaw: number, flex: number) {
  const [pel, spi, che] = r.spine;
  const slope = Math.atan(p.slopeX) * 0.92;
  const hindX = r.legs.length ? r.legs[r.legs.length - 1].nx : 0;
  const crouch = p.graze * r.down.crouch, low = r.gait === 'elephant' ? 0 : Math.max(0, r.belly - r.h * 0.015);
  folds(r, p.rest);
  const trunk = Math.max(0.2 * r.h, Math.abs((r.legs[0]?.nx ?? 0) - hindX)), lean = p.lean * (1 - p.rest);
  // (sitting down for a scratch, the front legs stay as they are)
  const pz = slope + pitch + M.pitch + (M.sits ? Math.atan(M.sink / trunk) * 0.95 : 0) + M.rise * RISE[r.gait === 'bear' ? 1 : 0] - Math.atan(crouch / trunk) - Math.atan(((foldF - foldH) * low) / trunk);
  tipped = pz - slope;
  turn(pel, -1, roll + M.roll + lean * 0.03 - Math.atan(p.slopeZ) * 0.35, yaw + p.bend * 0.3, pz + flex * 0.5);
  P[pel * 3] = r.a[pel * 3] - M.rise * 0.1 * trunk;
  P[pel * 3 + 1] = r.a[pel * 3 + 1] + lift + M.jump - M.sink - M.rise * 0.2 * r.hip - foldH * low - (r.gait === 'bird' ? crouch * 1.4 : 0) + p.slopeX * hindX - Math.abs(flex) * 0.05 * r.h;
  P[pel * 3 + 2] = r.a[pel * 3 + 2] + lean * 0.022 * r.h;
  attach(r, spi); turn(spi, pel, -roll * 0.5 - M.roll * 0.4, p.bend * 0.35 - yaw, -flex * 0.5);
  attach(r, che); turn(che, spi, -roll * 0.5 - M.roll * 0.5, p.bend * 0.35 - yaw * 0.6, -flex * 0.5);
}
/** Raises or lowers the trunk a little, so that every leg that stands fits between it and its foot: otherwise the foot would give way. k: how much, 0 on the move. */
function settle(r: Rig, p: Pose, k: number) {
  if (k <= 0) return;
  let up = 0, down = 0;
  for (const l of r.legs) {
    attach(r, l.up);
    const u = l.up * 3, d = Math.hypot(l.nx - l.cx - P[u], l.ny - l.cy + p.slopeX * l.nx + p.slopeZ * l.nz - P[u + 1], l.nz - l.cz - P[u + 2]), max = (l.l1 + l.l2) * 0.996, min = Math.abs(l.l1 - l.l2) * 1.14;
    if (d > max) down = Math.max(down, d - max); else if (d < min) up = Math.max(up, min - d);
  }
  const by = Math.max(-0.05 * r.h, Math.min(0.05 * r.h, (up - down) * 1.15)) * k;
  if (!by) return;
  P[r.spine[0] * 3 + 1] += by; attach(r, r.spine[1]); attach(r, r.spine[2]);
}
/** Radians by which the trunk of a small animal and of a bear goes up when it stands on its hind legs. */
const RISE = [1.02, 0.95];

/** Joint i placed further out along its parent: lets a grazing neck reach the ground. */
function attachOut(r: Rig, i: number, k: number) {
  const p = r.parent[i], a = r.a;
  rot(p, a[i * 3] - a[p * 3], a[i * 3 + 1] - a[p * 3 + 1], a[i * 3 + 2] - a[p * 3 + 2]);
  P[i * 3] = P[p * 3] + vx * k; P[i * 3 + 1] = P[p * 3 + 1] + vy * k; P[i * 3 + 2] = P[p * 3 + 2] + vz * k;
}

/** Kinds that chew when their head is up again. */
const CHEWS: Partial<Record<Gait, number>> = { ungulate: 0.013, bovine: 0.016 };
function neckHead(r: Rig, p: Pose, bob: number, pitch: number) {
  const [n1, n2] = r.neck, che = r.spine[2];
  const g = p.graze, up = p.alert * (1 - g) * 0.15, out = 1 + g * r.down.reach, still = p.speed < 0.1 ? 1 : 0;
  // it breathes, looks and never holds its head quite still
  const look = p.look + M.look + 0.03 * Math.sin(p.t * 0.7 + p.seed * 40), nod = (p.nod + M.nod - M.rise * 0.95) * (1 - 0.6 * g * (p.act === ACT.nose ? 0 : 1)) + (CHEWS[r.gait] ?? 0) * still * (1 - g) * Math.sin(p.t * 6.9 + p.seed * 9);
  // at the grass: short pulls, now quicker, now slower, while the muzzle moves along; a boar digs and pushes
  const digs = r.gait === 'pig' ? 1 : 0, pull = Math.max(0, Math.sin(p.t * (digs ? 5.4 : 7.2) + 0.9 * Math.sin(p.t * 0.83 + p.seed * 7) + p.seed * 20)) ** 2;
  const munch = g * ((digs ? 0.13 : 0.055) * pull + 0.03 * Math.sin(p.t * 1.1 + p.seed * 20)), sweep = g * (0.16 * Math.sin(p.t * 0.63 + p.seed * 40) + 0.09 * Math.sin(p.t * 1.47 + p.seed * 11));
  attach(r, n1); turn(n1, che, 0, look * 0.32 + p.bend * 0.2 + sweep, -g * r.down.neck * LOWER + up + bob - pitch * 0.4 + munch * 0.6 + nod * 0.4);
  attachOut(r, n2, out); turn(n2, n1, M.tilt * 0.2, look * 0.33 + p.bend * 0.1, -g * r.down.neck * (1 - LOWER) + up * 0.5 + bob * 0.4 + nod * 0.24);
  attachOut(r, r.head, out); turn(r.head, n2, M.tilt * 0.8, look * 0.35 + sweep * 0.4, g * r.down.head - up * 1.4 - bob * 1.4 - pitch * 0.3 - munch + nod * 0.42);
}
/** One leg from hip or shoulder to toe. (x, y, z) is where the foot joint goes, ca and ft the turns of the last two segments. */
function leg(r: Rig, l: Leg, x: number, y: number, z: number, ca: number, ft: number) {
  attach(r, l.up);
  const c = Math.cos(ca), s = Math.sin(ca);
  const ax = P[l.up * 3], ay = P[l.up * 3 + 1], az = P[l.up * 3 + 2];
  let kx = x - (l.cx * c - l.cy * s), ky = y - (l.cx * s + l.cy * c), kz = z - l.cz;
  let dx = kx - ax, dy = ky - ay, dz = kz - az, d = Math.hypot(dx, dy, dz) || 1e-6;
  const max = (l.l1 + l.l2) * 0.998, min = Math.abs(l.l1 - l.l2) * 1.02 + 1e-5;
  if (d > max || d < min) { const k = (d > max ? max : min) / d; dx *= k; dy *= k; dz *= k; d *= k; kx = ax + dx; ky = ay + dy; kz = az + dz; }
  // the knee bends the way it does in the model: carry the bind bend along with the hip-to-hock line
  const u = l.up * 3, w = l.lo * 3, v = l.ca * 3, A = r.a;
  let bx = A[v] - A[u], by = A[v + 1] - A[u + 1], bz = A[v + 2] - A[u + 2];
  const bl = Math.hypot(bx, by, bz) || 1e-6; bx /= bl; by /= bl; bz /= bl;
  let px = A[w] - A[u], py = A[w + 1] - A[u + 1], pz = A[w + 2] - A[u + 2];
  const o = px * bx + py * by + pz * bz; px -= bx * o; py -= by * o; pz -= bz * o;
  const ex = dx / d, ey = dy / d, ez = dz / d;
  // shortest turn from the bind line to the new line, applied to the bend direction
  const cxx = by * ez - bz * ey, cyy = bz * ex - bx * ez, czz = bx * ey - by * ex, cw = 1 + bx * ex + by * ey + bz * ez;
  const cn = Math.hypot(cxx, cyy, czz, cw) || 1;
  setQ(MAX_BONES - 1, cxx / cn, cyy / cn, czz / cn, cw / cn);
  rot(MAX_BONES - 1, px, py, pz);
  const pl = Math.hypot(vx, vy, vz) || 1e-6, m = (l.l1 * l.l1 - l.l2 * l.l2 + d * d) / (2 * d), q = Math.sqrt(Math.max(0, l.l1 * l.l1 - m * m));
  const jx = ax + ex * m + (vx / pl) * q, jy = ay + ey * m + (vy / pl) * q, jz = az + ez * m + (vz / pl) * q;
  aim(r, l.up, r.parent[l.up], jx - ax, jy - ay, jz - az);
  P[l.lo * 3] = jx; P[l.lo * 3 + 1] = jy; P[l.lo * 3 + 2] = jz;
  aim(r, l.lo, l.up, kx - jx, ky - jy, kz - jz);
  P[l.ca * 3] = kx; P[l.ca * 3 + 1] = ky; P[l.ca * 3 + 2] = kz;
  setQ(l.ca, 0, 0, Math.sin(ca / 2), Math.cos(ca / 2));
  attach(r, l.ft);
  setQ(l.ft, 0, 0, Math.sin(ft / 2), Math.cos(ft / 2));
}

/** How each kind steps: roll and turn of the hips, and how far the head nods. */
const STEP: Partial<Record<Gait, { roll: number; yaw: number; nod: number }>> = {
  ungulate: { roll: 0.035, yaw: 0.05, nod: 0.05 }, bovine: { roll: 0.05, yaw: 0.05, nod: 0.062 }, pig: { roll: 0.045, yaw: 0.055, nod: 0.04 }, carnivore: { roll: 0.05, yaw: 0.085, nod: 0.03 }, bear: { roll: 0.075, yaw: 0.1, nod: 0.055 },
  elephant: { roll: 0.045, yaw: 0.045, nod: 0.05 }, low: { roll: 0.075, yaw: 0.085, nod: 0.03 }, slink: { roll: 0.04, yaw: 0.11, nod: 0.02 }, bound: { roll: 0.02, yaw: 0.02, nod: 0.02 }, primate: { roll: 0.04, yaw: 0.07, nod: 0.03 },
};
//                     FL    FR    HL   HR
const WALK = [0.25, 0.75, 0, 0.5], TROT = [0.5, 1, 0, 0.5], GALLOP = [0.46, 0.58, 0, 0.11], BOUND = [0.5, 0.57, 0, 0.04], PRIMATE = [0.75, 0.25, 0, 0.5];

function quad(r: Rig, p: Pose) {
  const G = r.gait, sz = Math.sqrt(p.size), v = p.speed / sz, fr = v / Math.sqrt(9.81 * r.hip);
  const move = smooth(0.01, 0.09, fr);
  const slow = G === 'elephant';
  let run = slow ? 0 : smooth(0.55, 0.85, fr), gal = slow ? 0 : smooth(1.35, 1.9, fr);
  if (G === 'bound') { run = 1; gal = 1; }
  if (G === 'slink') { gal = smooth(0.7, 1.1, fr); run = Math.max(run, gal); }
  const small = G === 'slink' || G === 'bound', walk = G === 'primate' ? PRIMATE : WALK, fast = small ? BOUND : GALLOP;
  const stride = strideLength(r, p.speed, p.size) / p.size;
  let duty = mix(mix(slow ? 0.7 : 0.64, 0.46, run), small ? 0.34 : 0.27, gal);
  duty = Math.min(duty, (r.hip * (gal > 0.5 ? 1.15 : 0.95)) / stride);
  const S = stride * duty, w = p.phase * TAU;
  const flexy = G === 'carnivore' ? 0.34 : small ? 0.62 : G === 'bear' ? 0.2 : G === 'primate' ? 0.4 : 0.13;
  // a hare that only moves on to the next tuft hops low and does not stretch
  const hop = G === 'bound' ? smooth(0.25, 1.5, fr) : 1, how = STEP[G] ?? STEP.ungulate!;
  moment(r, p);
  const flex = gal * flexy * (0.3 + 0.7 * hop) * Math.cos(w - 0.95 * TAU) * move;
  const lift = move * r.h * (0.013 * (1 - run) * Math.cos(2 * w + 0.6) + 0.028 * run * (1 - gal) * Math.cos(2 * w) + gal * (small ? 0.16 * (0.35 + 0.65 * hop) : 0.055) * Math.cos(w - 0.72 * TAU))
    + (r.flat ? run * move * 0.07 * r.h * (0.4 + 0.6 * hop) : 0) + r.h * (0.0045 * (1 - p.heat) * Math.sin(p.t * 1.7 + p.seed * 9) + 0.007 * p.heat * Math.sin(p.t * 8.6 + p.seed * 9)) * (1 - move);
  // a boar rocks while it digs
  const pitch = move * gal * 0.09 * Math.cos(w - 0.28 * TAU) - (G === 'pig' ? p.graze * 0.02 * Math.sin(p.t * 5.4 + p.seed * 20) : 0);
  const sway = move * (1 - gal);
  body(r, p, lift, pitch, sway * how.roll * Math.sin(w), sway * how.yaw * Math.cos(w), flex);
  settle(r, p, (1 - move) * (1 - Math.min(1, p.rest * 4)) * (M.sits || M.rise || M.jump ? 0 : 1));
  neckHead(r, p, move * (how.nod * (1 - run) * Math.sin(2 * w + 1) + 0.055 * gal * Math.sin(w + 2)), pitch + flex * 0.3);

  // elephants doze on their feet
  const paws = G === 'carnivore' || G === 'bear' || G === 'low' || small || G === 'primate';
  const reach = Math.abs((r.legs[0]?.nx ?? 0) - (r.legs[r.legs.length - 1]?.nx ?? 0));
  for (let i = 0; i < r.legs.length; i++) {
    const l = r.legs[i], R = slow ? 0 : l.front ? foldF : foldH, mine = l.side === p.side;
    const off = mix(mix(walk[i], TROT[i], run), fast[i], gal);
    let f = p.phase - off; f -= Math.floor(f);
    let x: number, up = 0, ca = 0, ft = 0;
    if (f < duty) {
      const s = f / duty;
      x = S * (0.5 - s);
      ca = (0.5 - s) * (S / r.hip) * (l.front ? 0.85 : 0.55);
      ft = s > 0.72 ? -(s - 0.72) * 2.2 : 0;
    } else {
      // swing: the foot leaves and meets the ground at the speed of the ground
      const s = (f - duty) / (1 - duty), m = -S * (1 - duty) / duty, s2 = s * s, s3 = s2 * s;
      x = (2 * s3 - 3 * s2 + 1) * (-S / 2) + (s3 - 2 * s2 + s) * m + (3 * s2 - 2 * s3) * (S / 2) + (s3 - s2) * m;
      const e = Math.sin(Math.PI * Math.pow(s, 0.85));
      up = e * r.hip * (slow ? 0.07 : mix(0.11, l.front ? 0.24 : 0.2, run));
      const back = Math.sin(Math.PI * Math.min(1, s * 1.25)) * (l.front ? mix(slow ? 0.55 : 0.75, 1.25, run) : mix(slow ? 0.3 : 0.45, 0.85, run));
      ca = mix(-0.5, 0.5, smooth(0, 1, s)) * (S / r.hip) * (l.front ? 0.85 : 0.55) - back;
      ft = ca * 0.55 - e * (slow ? 0.15 : 0.45);
    }
    x *= move; up *= move; ca *= move; ft *= move;
    if (r.flat && !l.front) { const k = move * run * 0.95; ca -= k; ft -= k * 0.25; }
    // shifting weight from leg to leg while standing
    if (move < 0.5 && !p.rest && !l.front && !slow) {
      // (the leg without weight rests on its tip)
      const k = smooth(0.35, 0.95, -p.lean * l.side) * (1 - move * 2);
      up += k * r.h * 0.014; ft -= k * 0.4;
    }
    if (M.jump) { up += M.jump + M.e * r.hip * (l.front ? 0.3 : 0.12); x += M.e * r.hip * (l.front ? 0.12 : -0.3); ca -= M.e * (l.front ? 0.9 : 0.5); }
    const narrow = mix(1, 0.72, run * (G === 'croc' ? 0 : 1));
    let tx = l.nx + x, tz = l.nz * narrow, ty = l.ny + up + p.slopeX * tx + p.slopeZ * tz;
    if (R > 0) {
      const sx = r.a[l.up * 3];
      let rx: number, ry = r.h * 0.045, rc: number;
      if (l.front) { if (paws) { rx = sx + l.l2 * 0.72 + Math.abs(l.cy) * 0.8; rc = 1.25 + (r.flat ? 0 : 0.05); } else { rx = sx - r.h * 0.03; rc = -1.42; } } else {
        rx = r.flat ? l.nx : sx + r.h * 0.04 + Math.hypot(l.cx, l.cy) * 0.95; rc = r.flat ? 0 : 1.3;
      }
      ry = Math.max(ry, r.flat && !l.front ? l.ny : ry) + p.slopeX * rx + p.slopeZ * l.nz;
      tx = mix(tx, rx, R); ty = mix(ty, ry, R) + Math.sin(Math.PI * R) * r.h * 0.03; tz = mix(tz, l.nz * (l.front ? 0.8 : 1.1), R); ca = mix(ca, rc, R); ft = mix(ft, paws ? 0.12 : rc * (l.front ? 1.05 : 0.95), R);
    }
    if (M.e && !R) switch (p.act) {
      case ACT.stretch: if (l.front) { tx += M.e * reach * 0.3; ca += M.e * 0.45; } else tx -= M.e * reach * 0.05; break;
      case ACT.stamp: if (l.front && mine) { const q = Math.sin(Math.PI * Math.min(1, ((p.k * 2) % 1) / 0.72)); ty += M.e * q * r.hip * 0.26; ca -= M.e * q * 0.9; ft -= M.e * q * 0.7; } break;
      case ACT.scratch: if (!l.front && mine) {
        // the hind foot goes up behind the ear and beats there
        const q = Math.sin(p.at * TAU * 5.6), sx = mix(l.nx, r.legs[0].nx, M.sits ? 0.7 : 0.62) + q * 0.03 * r.h, sy = r.hip * (M.sits ? 0.62 : 0.4) + q * 0.045 * r.h;
        tx = mix(tx, sx, M.e); ty = mix(ty, sy, M.e); tz = mix(tz, l.nz * 1.3, M.e); ca += M.e * (M.sits ? 1.25 : 0.9); ft += M.e * 0.3;
      } break;
      case ACT.rise: if (l.front) {
        // the front feet hang before the chest
        attach(r, l.up);
        const q = l.up * 3, L = l.l1 + l.l2;
        const F = G === 'bound' ? 0.12 : 0.5;
        tx = mix(tx, P[q] + L * (G === 'bound' ? 0.5 : 0.42), M.rise); ty = mix(ty, P[q + 1] - L * F, M.rise); tz = mix(tz, P[q + 2] * 0.8, M.rise); ca = mix(ca, G === 'bound' ? -0.2 : -0.5, M.rise); ft = mix(ft, -0.9, M.rise);
      } break;
    }
    leg(r, l, tx, ty, tz, ca, ft + Math.atan(p.slopeX) * (1 - R) * (f < duty || move < 0.5 ? 1 : 0));
  }
  tail(r, p, G === 'ungulate' ? run * 1.1 : G === 'carnivore' ? run * 0.55 : small ? run * 0.3 : 0, w * (gal > 0.5 ? 1 : 2), move);
  ears(r, p);
  if (r.trunk.length) trunk(r, p, move, w);
}

function tail(r: Rig, p: Pose, raise: number, w: number, move: number) {
  // cats and monkeys: a long tail that lives by itself, its tip most of all; hoofed animals: it beats at flies
  const n = r.tail.length, long = n >= 4, up = raise + p.flag * (long ? 0.5 : 1.7) + M.tail;
  for (let i = 0; i < n; i++) {
    const b = r.tail[i], k = (i + 1) / n;
    const idle = Math.sin(p.t * (long ? 1.05 : 1.35) + p.seed * 50 - i * 0.9) * (long ? 0.2 : 0.12) * k * (1 - 0.4 * move);
    const swish = p.wag * (long ? 0.62 * k * k * Math.sin(p.t * 6.4 - i * 1.1) : 0.5 * Math.sin(p.t * 7.4 - i * 0.9 + p.seed * 9));
    attach(r, b);
    turn(b, r.parent[b], 0, idle + swish + move * (long ? 0.11 : 0.08) * Math.sin(w - i * 0.9) + p.bend * -0.25, -up / n + 0.05 * Math.sin(p.t * 0.9 - i) + move * 0.05 * Math.sin(2 * w - i * 0.8));
  }
}

function ears(r: Rig, p: Pose) {
  if (r.earL < 0) return;
  const big = r.gait === 'elephant';
  const flick = (o: number) => Math.max(0, Math.sin(p.t * 0.83 + p.seed * 70 + o)) ** 24 * 0.7;
  // an elephant fans itself, more when it is warm, and spreads its ears at what worries it
  const fan = big ? 0.14 + (0.3 + 0.14 * p.heat) * Math.sin(p.t * 2.1 + p.seed * 6) * (0.55 + 0.45 * Math.sin(p.t * 0.23 + p.seed * 3)) + p.alert * 0.45 : 0;
  const back = Math.max(0, -p.perk) * 0.85 - Math.max(0, p.perk) * 0.12, flap = M.tilt * 0.9;
  attach(r, r.earL); turn(r.earL, r.head, flap, big ? -fan : flick(0), big ? 0 : flick(1) * 0.4 + back);
  attach(r, r.earR); turn(r.earR, r.head, flap, big ? fan : -flick(2.4), big ? 0 : flick(3) * 0.4 + back);
}

// angle of each trunk segment from straight down, forward positive: at the grass, at the mouth, up in the wind, over the back
const REACH = [0.30, 0.12, 0.0, -0.12, -0.75], CURL = [0.7, 0.3, -0.9, -2.2, -3.3], WIND = [1.05, 1.5, 1.95, 1.85, 1.25], OVER = [1.75, 2.35, 2.95, 3.55, 4.2];

/** Elephant's trunk: swings with the walk; while feeding it reaches down, curls round a tuft and brings it to the mouth. */
function trunk(r: Rig, p: Pose, move: number, w: number) {
  const c = (p.t / 7.5 + p.seed * 7) % 1, wind = Math.max(p.act === ACT.reach ? M.e : 0, p.fear * smooth(0.15, 0.7, 0.5 + 0.5 * Math.sin(p.t * 0.9 + p.seed * 40)));
  // dust: down, a pinch of it, and in one go over the head
  const d = p.act === ACT.dust ? p.k : 0, over = p.much * smooth(0.44, 0.58, d) * (1 - smooth(0.74, 0.98, d)), pinch = p.much * smooth(0.26, 0.4, d) * (1 - smooth(0.42, 0.54, d)), down = p.much * smooth(0, 0.2, d) * (1 - smooth(0.28, 0.42, d));
  const own = 1 - Math.min(1, wind + over + pinch + down), g = p.graze * own;
  const curl = g * smooth(0.42, 0.6, c) * (1 - smooth(0.84, 1, c)), reach = g - curl, free = Math.max(0, 1 - g - wind - over - pinch - down);
  r.trunk.forEach((b, i) => {
    attach(r, b);
    const bind = Math.atan2(r.d[b * 3], -r.d[b * 3 + 1]), sway = Math.sin(p.t * 0.8 + p.seed * 9 - i * 0.6);
    const z = bind * free + REACH[i] * (reach + down) + CURL[i] * (curl + pinch * 0.55) + WIND[i] * wind + OVER[i] * over - bind + 0.07 * sway * free * (0.5 + i * 0.25) + 0.05 * wind * Math.sin(p.at * 3.2 - i) + move * free * 0.13 * Math.sin(w - i * 0.7);
    // turned about the animal's own axes, so the segments keep these angles whatever the head does
    turn(b, r.spine[2], 0, (0.09 * Math.sin(p.t * 0.55 + p.seed * 20 - i * 0.5) + 0.09 * reach * Math.sin(p.t * 1.6 - i) + 0.2 * wind * Math.sin(p.at * 1.5 - i * 0.4) + move * 0.06 * Math.cos(w - i * 0.7)) * (1 - curl), z);
  });
}
function croc(r: Rig, p: Pose) {
  moment(r, p);
  const fr = p.speed / Math.sqrt(9.81 * r.hip * p.size), move = smooth(0.01, 0.08, fr), w = p.phase * TAU, light = r.h < 0.25 ? 1 : 0; // light: a monitor, not a crocodile
  // a monitor pushes its front up to look round; a crocodile lifts its head
  const e = M.rise * (1 - move), up = e * (light ? 0.24 : 0.05), breath = (1 - move) * 0.012 * Math.sin(p.t * (light ? 1.9 : 0.9) + p.seed * 9);
  const [pel, spi, che] = r.spine, wave = 0.18 * move, low = (1 - move) * Math.max(0, r.belly - r.h * 0.02);
  turn(pel, -1, 0, wave * Math.sin(w) + p.bend * 0.3, Math.atan(p.slopeX) + up * 0.5 + breath * 0.5);
  P[pel * 3] = r.a[pel * 3]; P[pel * 3 + 1] = r.a[pel * 3 + 1] - low + p.slopeX * r.a[pel * 3]; P[pel * 3 + 2] = r.a[pel * 3 + 2];
  attach(r, spi); turn(spi, pel, 0, -wave * Math.sin(w) + p.bend * 0.3, up * 0.3 + breath);
  attach(r, che); turn(che, spi, 0, -wave * Math.sin(w) + p.bend * 0.3, up * 0.3 - breath);
  const [n1, n2] = r.neck, look = p.look + M.look, nod = p.nod * 0.5 + M.nod + e * (light ? 0.1 : 0.34);
  attach(r, n1); turn(n1, che, 0, wave * 0.6 * Math.sin(w) + look * 0.36 + p.bend * 0.3, 0.05 * move + nod * 0.4);
  attach(r, n2); turn(n2, n1, 0, wave * 0.4 * Math.sin(w) + look * 0.3 + p.bend * 0.2, nod * 0.2);
  attach(r, r.head); turn(r.head, n2, 0, look * 0.34 - wave * 0.7 * Math.sin(w), nod * 0.3 - up * 0.8);
  const S = strideLength(r, p.speed, p.size) / p.size * 0.68;
  for (let i = 0; i < r.legs.length; i++) {
    const l = r.legs[i];
    let f = p.phase - TROT[i] + 0.06 * (l.front ? 1 : 0); f -= Math.floor(f);
    const s = f < 0.68 ? f / 0.68 : (f - 0.68) / 0.32;
    const x = (f < 0.68 ? S * (0.5 - s) : S * (smooth(0, 1, s) - 0.5)) * move, lift = f < 0.68 ? 0 : Math.sin(Math.PI * s) * r.h * 0.2 * move;
    leg(r, l, l.nx + x, l.ny + lift + p.slopeX * (l.nx + x) + p.slopeZ * l.nz, l.nz, 0, f < 0.68 ? 0 : -0.4 * Math.sin(Math.PI * s) * move);
  }
  const idle = (0.05 + 0.4 * p.wag) * (1 - move);
  r.tail.forEach((b, i) => { attach(r, b); turn(b, r.parent[b], 0, 0.24 * move * Math.sin(w - 0.9 * (i + 1)) - p.bend * 0.3 + idle * Math.sin(p.t * 0.55 - i * 0.7 + p.seed * 9), -up * 0.6 * (i === 0 ? 1 : 0.1)); });
  ears(r, p);
}

function bird(r: Rig, p: Pose) {
  moment(r, p);
  const fr = p.speed / Math.sqrt(9.81 * r.hip * p.size), move = smooth(0.02, 0.12, fr), w = p.phase * TAU;
  // the head is held still while the body passes under it, then thrown forward: the walk of all fowl
  const thrust = Math.sin(2 * w) * 0.17 * move;
  // pecking: a few quick ones, a short pause, and on
  const burst = smooth(-0.1, 0.35, Math.sin(p.t * 1.3 + 0.8 * Math.sin(p.t * 0.47 + p.seed * 7) + p.seed * 5)), tap = Math.max(0, Math.sin(p.t * 14.5 + p.seed * 8)) * burst;
  const peck = p.graze * (0.78 + 0.22 * tap), fluff = p.act === ACT.shake ? M.e : 0, crow = p.act === ACT.toss ? M.e : 0;
  const breath = (1 - move) * 0.012 * r.h * Math.sin(p.t * 2.6 + p.seed * 9);
  body(r, p, move * 0.025 * r.h * Math.cos(2 * w) + breath + fluff * 0.03 * r.h, -TIP * peck, move * 0.07 * Math.sin(w), 0, 0);
  settle(r, p, 1 - move);
  const [n1, n2] = r.neck, look = p.look + M.look, nod = p.nod * (1 - p.graze) + M.nod * (1 - crow) + crow * 0.5;
  attach(r, n1); turn(n1, r.spine[2], 0, look * 0.36, -peck * r.down.neck * LOWER - thrust + nod * 0.4);
  attachOut(r, n2, 1 + crow * 0.22); turn(n2, n1, 0, look * 0.32, -peck * r.down.neck * (1 - LOWER) + thrust * 1.6 + nod * 0.2);
  attachOut(r, r.head, 1 + crow * 0.22); turn(r.head, n2, M.tilt * 0.6, look * 0.32, peck * r.down.head - thrust * 0.6 + nod * 0.3);
  const stride = strideLength(r, p.speed, p.size) / p.size, duty = Math.min(0.62, (r.hip * 1.1) / stride), S = stride * duty;
  for (const l of r.legs) {
    let f = p.phase - (l.side > 0 ? 0 : 0.5); f -= Math.floor(f);
    const s = f < duty ? f / duty : (f - duty) / (1 - duty);
    const x = f < duty ? S * (0.5 - s) : S * (smooth(0, 1, s) - 0.5), up = f < duty ? 0 : Math.sin(Math.PI * s) * r.hip * 0.32;
    const ca = f < duty ? (0.5 - s) * (S / r.hip) * 0.7 : mix(-0.35, 0.35, s) * (S / r.hip) - Math.sin(Math.PI * s) * 0.7;
    leg(r, l, l.nx + x * move, l.ny + up * move + p.slopeX * (l.nx + x * move) + p.slopeZ * l.nz, l.nz * 0.8, ca * move, f < duty ? 0 : -Math.sin(Math.PI * s) * 1.1 * move);
  }
  // the train of a peacock stays level while the bird bends down, and rustles when it shakes itself
  r.tail.forEach((b, i) => { attach(r, b); turn(b, r.parent[b], fluff * 0.12 * Math.sin(p.at * 42 - i), 0.05 * Math.sin(p.t * 0.8 - i) - p.bend * 0.3 + move * 0.05 * Math.sin(w - i * 0.7), p.slopeX * 0.3 - (i === 0 ? tipped * 0.96 : 0) + move * 0.035 * Math.sin(2 * w - i) - fluff * 0.12); });
}

function wings(r: Rig, p: Pose) {
  moment(r, p);
  const glide = r.gait === 'soar', w = p.phase * TAU;
  // hornbills beat a few times and glide a little; eagles and vultures hardly ever beat, but climbing costs them some
  const beat = glide ? (p.act === ACT.flap ? p.much * smooth(0, 0.18, p.k) * (1 - smooth(0.7, 1, p.k)) : 0) : Math.max(p.act === ACT.flap ? p.much * smooth(0, 0.12, p.k) * (1 - smooth(0.82, 1, p.k)) : 0, smooth(0.02, 0.12, p.slopeX));
  const gust = 0.5 * Math.sin(p.t * 1.3 + p.seed * 9) + 0.5 * Math.sin(p.t * 2.9 + p.seed * 23), steer = Math.sin(p.t * 0.5 + p.seed * 30);
  const [pel, spi, che] = r.spine;
  turn(pel, -1, p.bank + 0.05 * gust * (glide ? 1 : 0.4), 0, p.slopeX + (glide ? 0.02 * steer : 0) + beat * 0.05);
  P[pel * 3] = r.a[pel * 3]; P[pel * 3 + 1] = r.a[pel * 3 + 1] - beat * (glide ? 0.16 : 0.11) * r.h * Math.sin(w) + (glide ? 0.05 * r.h * gust : 0); P[pel * 3 + 2] = r.a[pel * 3 + 2];
  attach(r, spi); turn(spi, pel, 0, 0, 0);
  attach(r, che); turn(che, spi, 0, 0, 0);
  // the head stays level and looks down and about
  const [n1, n2] = r.neck, look = p.look, nod = p.nod - p.slopeX * 0.7 - beat * 0.05;
  attach(r, n1); turn(n1, che, -p.bank * 0.25, look * 0.3, nod * 0.3);
  attach(r, n2); turn(n2, n1, -p.bank * 0.25, look * 0.3, nod * 0.2);
  attach(r, r.head); turn(r.head, n2, -p.bank * 0.35, look * 0.4, (glide ? -0.18 : 0) + nod * 0.4);
  // hornbill wings were modelled raised: glide with them level
  const rest = glide ? 0.03 : -0.42, far = glide ? 0.5 : 0.76;
  const lift = [rest + beat * far * Math.sin(w) + (glide ? 0.03 * gust : 0), (glide ? 0.035 * gust : -0.1) + beat * (glide ? 0.3 : 0.4) * Math.sin(w - 0.9), (glide ? 0.07 + 0.06 * gust : -0.05) + beat * 0.32 * Math.sin(w - 1.5)];
  for (const [chain, s] of [[r.wingL, 1], [r.wingR, -1]] as const) {
    // on the way up a wing is folded a little, on the way down it is spread
    chain.forEach((b, i) => { attach(r, b); const sg = Math.sign(r.a[r.wingL[0] * 3 + 2]) * s; turn(b, r.parent[b], -sg * (lift[i] + (i === 2 ? sg * 0.05 * steer * (glide ? 1 : 0) : 0)), i ? sg * beat * 0.16 * Math.max(0, Math.cos(w - 0.4 * i)) : 0, 0); });
  }
  r.tail.forEach((b, i) => { attach(r, b); turn(b, r.parent[b], (i ? 0 : -p.bank * 0.35 + 0.16 * steer * (glide ? 1 : 0.4)), 0, 0.05 * Math.sin(p.t * 0.7 + i) + beat * 0.07 * Math.sin(w + 1)); });
}

function snake(r: Rig, p: Pose) {
  moment(r, p);
  // every part of the body passes over the same track
  const L = r.len[0], N = r.n, A = 0.055 * N * L * mix(1.25, 1, Math.min(1, p.speed * 2)), k = TAU / (0.42 * N * L);
  // a cobra that is worried, or looks round, raises the front third of its body and sways; a python only lifts its head
  const cobra = r.h < 0.09, e = smooth(0, 1, Math.max(p.alert, M.rise)), m = cobra ? Math.round(N * 0.24) : 4, top = e * (cobra ? 1.25 : 0.5), sway = e * (cobra ? 0.16 : 0.05) * Math.sin(p.t * 1.15 + p.seed * 9);
  let x = 0, z = A * Math.sin(p.phase * TAU);
  for (let i = 0; i < N; i++) {
    const ease = Math.min(1, 0.25 + i * 0.12), at = (q: number) => A * ease * Math.sin(p.phase * TAU + k * q);
    const nx = x - L * 0.9, nz = at(nx) , d = Math.hypot(nx - x, nz - z) || 1;
    const dx = (nx - x) / d, dz = (nz - z) / d;
    P[i * 3] = x; P[i * 3 + 1] = r.a[i * 3 + 1] + p.slopeX * x + p.slopeZ * z; P[i * 3 + 2] = z;
    setQ(MAX_BONES - 1, 0, 0, 0, 1);
    aim(r, i, MAX_BONES - 1, dx, p.slopeX * dx + p.slopeZ * dz, dz);
    x += dx * L; z += dz * L;
  }
  // from the lowest raised joint up to the head: steep in the middle, level again at the head, which turns by itself while it lies
  const look = p.look + M.look;
  if (e === 0 && Math.abs(look) < 0.01) return;
  for (let i = m - 1; i >= 0; i--) {
    const q = i * 3, o = q + 3, f = 1 - (i + 0.5) / m, steep = top * Math.sin(Math.PI * Math.min(1, 0.03 + f * (cobra ? 0.94 : 0.75)));
    const a = Math.atan2(P[q + 2] - P[o + 2], P[q] - P[o]) * (1 - e * f * 0.8) + (sway - look * 0.8 * e) * f - look * (1 - e) * (i === 0 ? 0.65 : i === 1 ? 0.35 : 0);
    const c = Math.cos(steep), dx = Math.cos(a) * c, dy = Math.sin(steep) + p.slopeX * Math.cos(a) * c, dz = Math.sin(a) * c;
    turned[i * 3] = dx; turned[i * 3 + 1] = dy; turned[i * 3 + 2] = dz;
  }
  for (let i = m - 1; i >= 0; i--) {
    const q = i * 3, o = q + 3, dx = turned[q], dy = turned[q + 1], dz = turned[q + 2];
    P[q] = P[o] + dx * L; P[q + 1] = P[o + 1] + dy * L; P[q + 2] = P[o + 2] + dz * L;
    setQ(MAX_BONES - 1, 0, 0, 0, 1);
    aim(r, i, MAX_BONES - 1, -dx, -dy, -dz);
  }
}
const turned = new Float64Array(MAX_BONES * 3);

function sitting(r: Rig, p: Pose) {
  moment(r, p);
  const [pel, spi, che] = r.spine, breath = 0.018 * Math.sin(p.t * 1.9 + p.seed * 9), eats = p.act === ACT.eat ? M.e : 0, look = p.look + M.look * 0.7, nod = p.nod * (1 - eats) + M.nod * 0.8 - eats * (0.72 + 0.05 * Math.sin(p.at * 17));
  // it leans to one side, and into whatever it does
  turn(pel, -1, p.lean * 0.05 + M.roll * 0.5, 0, 0);
  P[pel * 3] = r.a[pel * 3]; P[pel * 3 + 1] = r.a[pel * 3 + 1]; P[pel * 3 + 2] = r.a[pel * 3 + 2];
  attach(r, spi); turn(spi, pel, p.lean * 0.03, look * 0.08, breath - eats * 0.09);
  attach(r, che); turn(che, spi, -p.lean * 0.03 + M.roll * 0.5, look * 0.14, breath - eats * 0.1);
  const [n1, n2] = r.neck;
  attach(r, n1); turn(n1, che, 0, look * 0.24, nod * 0.3);
  attach(r, n2); turn(n2, n1, M.tilt * 0.3, look * 0.24, nod * 0.25);
  attach(r, r.head); turn(r.head, n2, M.tilt * 0.5, look * 0.32, nod * 0.45 + 0.03 * Math.sin(p.t * 0.7 + p.seed * 11));
  for (let i = 0; i < r.n; i++) {
    if (i === pel || i === spi || i === che || i === n1 || i === n2 || i === r.head) continue;
    attach(r, i);
    // (the hands rest on the feet)
    if (r.legs.some((l) => l.front && l.up === i)) { setQ(i, 0, 0, 0, 1); continue; }
    const q = r.parent[i], n = r.tail.indexOf(i);
    turn(i, q, 0, n >= 0 ? 0.13 * Math.sin(p.t * 0.8 + p.seed * 5 - n * 0.8) + p.wag * 0.5 * Math.sin(p.t * 4.6 - n) : 0, n >= 0 ? 0.05 * Math.sin(p.t * 0.6 - n) : 0);
  }
  ears(r, p);
}

/** Solves the pose and writes 3 x 4 matrices (12 numbers per bone, row by row) into out at the given offset. */
export function solve(r: Rig, p: Pose, out: Float32Array, offset: number) {
  switch (r.gait) {
    case 'sit': sitting(r, p); break;
    case 'croc': croc(r, p); break;
    case 'bird': bird(r, p); break;
    case 'flap': case 'soar': wings(r, p); break;
    case 'snake': snake(r, p); break;
    default: quad(r, p);
  }
  const c = Math.cos(p.yaw), s = Math.sin(p.yaw), k = p.size, a = r.a;
  for (let i = 0; i < r.n; i++) {
    const q = i * 4, x = Q[q], y = Q[q + 1], z = Q[q + 2], w = Q[q + 3];
    const r00 = 1 - 2 * (y * y + z * z), r01 = 2 * (x * y - z * w), r02 = 2 * (x * z + y * w);
    const r10 = 2 * (x * y + z * w), r11 = 1 - 2 * (x * x + z * z), r12 = 2 * (y * z - x * w);
    const r20 = 2 * (x * z - y * w), r21 = 2 * (y * z + x * w), r22 = 1 - 2 * (x * x + y * y);
    const ax = a[i * 3], ay = a[i * 3 + 1], az = a[i * 3 + 2];
    const tx = P[i * 3] - (r00 * ax + r01 * ay + r02 * az), ty = P[i * 3 + 1] - (r10 * ax + r11 * ay + r12 * az), tz = P[i * 3 + 2] - (r20 * ax + r21 * ay + r22 * az);
    const o = offset + i * 12;
    out[o] = k * (c * r00 - s * r20); out[o + 1] = k * (c * r01 - s * r21); out[o + 2] = k * (c * r02 - s * r22); out[o + 3] = p.x + k * (c * tx - s * tz);
    out[o + 4] = k * r10; out[o + 5] = k * r11; out[o + 6] = k * r12; out[o + 7] = p.y + k * ty;
    out[o + 8] = k * (s * r00 + c * r20); out[o + 9] = k * (s * r01 + c * r21); out[o + 10] = k * (s * r02 + c * r22); out[o + 11] = p.z + k * (s * tx + c * tz);
  }
}
