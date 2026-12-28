// People at work. Their models came without joints, in one frozen pose each. Here is where the joints of each one are, measured in its
// model, and what the people do with them: walk, run, rake, saw, beat flames, dig, hold a hose, look, point, call. A movement is a list
// of numbers (where the feet, the hands and the tool are, how the body leans), so that one passes smoothly into the next; the limbs
// follow from it. joints.ts says which part of a model moves with which joint. No three.js: movetest.ts checks it in Node.
//
// Model axes: x forwards, y up, z to the right, metres. `a` is the left side (z below 0), `b` the right one.

type V = readonly [number, number, number];
export interface PersonRig {
  pelvis: V; waist: V; neck: V; top: V;
  sa: V; ea: V; ha: V; sb: V; eb: V; hb: V;
  pa: V; ka: V; aa: V; ta: V; pb: V; kb: V; ab: V; tb: V;
  /** how far the head nods in the model, radians */
  nod: number;
  /** heights between which small loose pieces hang on the belt, not on a hand beside it */
  belt?: readonly [number, number];
  /** what they carry: where it is held, the direction of its shaft (radians up, and round to the right), its working end, where the wrists are when both hands hold it, and which loose pieces of the model belong to it */
  tool?: { hold: V; up: number; round: number; tip: V; ga: V; gb: V; is: (lo: V, hi: V) => boolean };
}

/** The bones, in the order of the matrices. */
export const BONE = { hips: 0, chest: 1, head: 2, armA: 3, foreA: 4, armB: 5, foreB: 6, thighA: 7, shinA: 8, footA: 9, thighB: 10, shinB: 11, footB: 12, tool: 13 } as const;
export const BONES = 14;

export const PEOPLE: Record<string, PersonRig> = {
  crew_rake: {
    pelvis: [0, 0.95, 0], waist: [0, 1.05, 0], neck: [0.12, 1.42, 0], top: [0.24, 1.69, 0], sa: [0.07, 1.38, -0.17], ea: [0.022, 1.157, -0.305], ha: [0.24, 1.09, -0.09], sb: [0.08, 1.38, 0.18], eb: [0.2, 1.126, 0.22], hb: [0.47, 0.9, 0.08],
    pa: [-0.02, 0.92, -0.1], ka: [-0.137, 0.523, -0.128], aa: [-0.425, 0.168, -0.126], ta: [-0.23, 0.03, -0.17], pb: [0.02, 0.92, 0.1], kb: [0.113, 0.499, 0.117], ab: [0.05, 0.098, 0.127], tb: [0.27, 0.04, 0.17], nod: 0.24,
    tool: { hold: [0.3, 1.092, -0.063], up: -0.5475, round: 0.6495, tip: [1.68, 0, 0.99], ga: [0.24, 1.09, -0.09], gb: [0.47, 0.9, 0.08], is: (_, hi) => hi[0] > 0.7 },
  },
  crew_walk: {
    pelvis: [0, 0.95, 0], waist: [0, 1.05, 0], neck: [0.03, 1.44, 0], top: [0.08, 1.71, 0], sa: [0, 1.38, -0.18], ea: [0.118, 1.143, -0.223], ha: [0.4, 0.98, -0.31], sb: [0, 1.38, 0.18], eb: [-0.067, 1.119, 0.242], hb: [-0.02, 0.84, 0.3],
    pa: [-0.02, 0.92, -0.1], ka: [-0.134, 0.528, -0.125], aa: [-0.461, 0.249, -0.131], ta: [-0.36, 0.09, -0.17], pb: [0.02, 0.92, 0.1], kb: [0.126, 0.499, 0.115], ab: [0.162, 0.1, 0.125], tb: [0.37, 0.11, 0.15], nod: 0,
    tool: { hold: [0.47, 1.002, -0.315], up: 0.161, round: 0, tip: [1.26, 1.02, -0.315], ga: [0.4, 0.98, -0.31], gb: [0.03, 1.0, -0.235], is: (_, hi) => hi[0] > 0.7 },
  },
  crew_saw: {
    pelvis: [-0.17, 0.92, -0.03], waist: [-0.17, 1.03, -0.03], neck: [-0.15, 1.47, -0.03], top: [-0.12, 1.76, -0.02], sa: [-0.19, 1.4, -0.24], ea: [-0.128, 1.169, -0.232], ha: [0.1, 1.14, -0.2], sb: [-0.17, 1.4, 0.17], eb: [-0.068, 1.168, 0.153], hb: [0.26, 1.15, 0.16],
    pa: [-0.15, 0.9, -0.13], ka: [0.056, 0.55, -0.191], aa: [-0.005, 0.118, -0.236], ta: [0.15, 0.04, -0.24], pb: [-0.2, 0.9, 0.08], kb: [-0.351, 0.505, 0.11], ab: [-0.646, 0.175, 0.153], tb: [-0.57, 0.05, 0.17], nod: 0,
    // (the gloves on it belong to the hands)
    tool: { hold: [0.2, 1.15, -0.02], up: -0.068, round: 0.7, tip: [0.6, 1.045, 0.19], ga: [0.1, 1.14, -0.2], gb: [0.26, 1.15, 0.16], is: (lo, hi) => lo[0] > 0.08 && lo[1] > 1.03 && !(lo[2] > 0.1 || (hi[2] < -0.115 && hi[0] < 0.27)) },
  },
  guard: {
    pelvis: [-0.03, 0.93, 0], waist: [-0.03, 1.03, 0], neck: [-0.04, 1.48, 0], top: [-0.02, 1.74, 0], sa: [-0.07, 1.42, -0.19], ea: [-0.049, 1.129, -0.2], ha: [-0.01, 0.82, -0.24], sb: [-0.07, 1.42, 0.19], eb: [-0.052, 1.129, 0.194], hb: [-0.01, 0.82, 0.23],
    pa: [-0.04, 0.9, -0.09], ka: [-0.043, 0.499, -0.073], aa: [-0.085, 0.099, -0.067], ta: [0.12, 0.04, -0.1], pb: [-0.04, 0.9, 0.09], kb: [-0.05, 0.499, 0.075], ab: [-0.084, 0.099, 0.063], tb: [0.12, 0.04, 0.1], nod: 0, belt: [0.74, 1.12],
  },
  villager_a: {
    pelvis: [0, 0.92, 0], waist: [0, 1.03, 0], neck: [0, 1.45, 0], top: [0.04, 1.68, 0], sa: [0, 1.38, -0.2], ea: [0.055, 1.123, -0.228], ha: [0.17, 0.88, -0.29], sb: [-0.02, 1.38, 0.2], eb: [-0.141, 1.137, 0.232], hb: [-0.24, 0.89, 0.28],
    pa: [0, 0.88, -0.08], ka: [-0.097, 0.554, -0.088], aa: [-0.401, 0.171, -0.1], ta: [-0.35, 0.02, -0.1], pb: [0, 0.88, 0.08], kb: [0.086, 0.527, 0.1], ab: [0.249, 0.1, 0.081], tb: [0.42, 0.09, 0.09], nod: 0,
  },
};

// ------------------------------------------------------------------ what a movement consists of

/** Places in the list of numbers. Metres and radians; lean and nod: forwards; turn and round: to the right; up: towards the sky. */
export const S = {
  /** the hips, from where they are when somebody stands upright */
  hx: 0, hy: 1, hz: 2, hlean: 3, hturn: 4, hroll: 5,
  /** the chest, on top of the hips; the head by itself */
  lean: 6, turn: 7, roll: 8, nod: 9, look: 10,
  /** the feet: forwards, to the side, off the ground, toes up, turned out */
  ax: 11, az: 12, ay: 13, aup: 14, aout: 15, bx: 16, bz: 17, by: 18, bup: 19, bout: 20,
  /** the free hands, from their shoulder: forwards, up, outwards */
  lx: 21, ly: 22, lo: 23, rx: 24, ry: 25, ro: 26,
  /** the tool: where it is held, the direction of its shaft, how far it is rolled over; how firmly each hand holds it; whether it is there at all */
  tx: 27, ty: 28, tz: 29, tup: 30, tround: 31, troll: 32, ga: 33, gb: 34, has: 35,
} as const;
export const LONG = 36;

export type Act = 'stand' | 'look' | 'point' | 'radio' | 'signal' | 'wave' | 'talk' | 'walk' | 'run' | 'rake' | 'saw' | 'beat' | 'dig' | 'hose' | 'haul';
/** Seconds that one round of a movement takes. */
export const ROUND: Partial<Record<Act, number>> = { rake: 2.5, saw: 5.2, beat: 1.35, dig: 1.9, signal: 1.1, wave: 0.9 };

const TAU = Math.PI * 2, { sin, cos, abs, min, max, hypot, sqrt, atan2 } = Math;
const frac = (v: number) => v - Math.floor(v), clamp = (v: number, a: number, b: number) => (v < a ? a : v > b ? b : v);
const ease = (a: number, b: number, v: number) => { const t = clamp((v - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
const mix = (a: number, b: number, k: number) => a + (b - a) * k;
/** Wanders between -1 and 1. */
const drift = (t: number, s: number) => 0.6 * sin(t * 0.9 + s * 41) + 0.4 * sin(t * 1.73 + s * 97);
/** Looks here, then there, and stays for a while in between. */
const glance = (t: number, s: number, every: number) => { const n = Math.floor(t / every + s * 7), a = frac(sin((n + s * 13.7) * 78.233) * 43758.5453), b = frac(sin((n + 1 + s * 13.7) * 78.233) * 43758.5453); return (mix(a, b, ease(0.72, 1, frac(t / every + s * 7))) - 0.5) * 2; };

/** Metres that two steps take at a speed (metres per second). */
export const stride = (speed: number, runs = speed > 2.2) => (runs ? clamp(0.9 + 0.45 * speed, 1.6, 3) : clamp(0.62 + 0.6 * speed, 0.75, 1.7));

/** Where the feet are at a moment of a walk (phase 0 to 1: two steps). The one that bears weight moves back as fast as the body goes forward. */
function gait(P: Float64Array, phase: number, speed: number, runs: boolean) {
  const L = stride(speed, runs), duty = runs ? 0.36 : 0.62, half = (L * duty) / 2;
  for (const b of [false, true]) {
    const p = frac(phase + (b ? 0.5 : 0)), o = b ? S.bx : S.ax;
    let x: number, up: number, lift = 0;
    if (p < duty) {
      const u = p / duty;
      x = half * (1 - 2 * u); up = (runs ? 0.1 : 0.3) * (1 - ease(0, 0.18, u)) - (runs ? 0.8 : 0.62) * ease(0.62, 1, u) ** 1.4;
    } else {
      const u = (p - duty) / (1 - duty);
      x = half * (2 * ease(0, 1, u) - 1) + (runs ? 0.12 : 0) * sin(Math.PI * u); up = mix(runs ? -0.8 : -0.62, runs ? 0.1 : 0.3, ease(0.05, 0.85, u)); lift = (runs ? 0.26 : 0.06) * sin(Math.PI * min(1, u * 1.08));
    }
    P[o] = x; P[o + 1] = 0.085; P[o + 2] = lift + (up < 0 ? 0.2 * sin(-up) : 0.05 * sin(up)); P[o + 3] = up;
  }
}

export interface Doing {
  /** seconds; and a number between 0 and 1 that belongs to the person */
  t: number; seed: number;
  /** two steps are 1: how far they have walked; and metres per second */
  phase?: number; speed?: number;
  /** radians up and to the right in which a hose points; and radians to the right in which somebody looks or points */
  up?: number; round?: number;
  /** their tool stays away: they carry something else */
  bare?: boolean;
}

/** The movement `act` at a moment, as a list of numbers. */
export function pose(act: Act, d: Doing, P: Float64Array): Float64Array {
  const { t, seed } = d, b = drift(t, seed), breath = sin(t * 1.7 + seed * 9);
  P.fill(0);
  P[S.az] = 0.1; P[S.bz] = 0.1; P[S.aout] = P[S.bout] = 0.12;
  P[S.lx] = 0.04; P[S.ly] = -0.52; P[S.lo] = 0.07; P[S.rx] = 0.04; P[S.ry] = -0.52; P[S.ro] = 0.07;
  P[S.tx] = 0.16; P[S.ty] = 0.8; P[S.tz] = -0.29; P[S.tup] = 0.08; P[S.ga] = 1; P[S.has] = 1;
  P[S.hz] = 0.022 * b; P[S.hroll] = 0.02 * b; P[S.roll] = -0.03 * b; P[S.hy] = -0.006; P[S.lean] = 0.02 + 0.012 * breath; P[S.nod] = 0.03;
  P[S.look] = 0.35 * glance(t, seed, 3.1);
  const round = ROUND[act], u = round ? frac(t / round + seed) : 0;
  switch (act) {
    case 'stand': break;
    case 'look': {
      const g = glance(t, seed, 2.3) * 0.95, shade = ease(0.55, 0.62, frac(t / 9.5 + seed)) * (1 - ease(0.93, 1, frac(t / 9.5 + seed)));
      P[S.look] = (d.round ?? 0) * 0.6 + g; P[S.turn] = P[S.look] * 0.35; P[S.nod] = 0.04 - 0.09 * shade;
      // a hand over the eyes
      P[S.rx] = mix(0.04, 0.2, shade); P[S.ry] = mix(-0.52, 0.21, shade); P[S.ro] = mix(0.07, -0.1, shade);
      break;
    }
    case 'point': {
      const w = clamp(d.round ?? 0, -0.6, 1.1), k = ease(0, 0.1, frac(t / 5.4 + seed)) * (1 - ease(0.72, 0.82, frac(t / 5.4 + seed))), jab = 0.03 * sin(t * 7.5) * ease(0.25, 0.3, frac(t / 5.4 + seed)) * k;
      P[S.turn] = w * 0.45; P[S.look] = w; P[S.lean] = 0.06 * k;
      P[S.rx] = mix(0.05, 0.53 * cos(w * 0.55) + jab, k); P[S.ry] = mix(-0.5, 0.07 + jab, k); P[S.ro] = mix(0.08, 0.53 * sin(w * 0.55), k);
      // the other hand on the hip
      P[S.lx] = 0.02; P[S.ly] = -0.36; P[S.lo] = 0.1; P[S.bx] = 0.12;
      break;
    }
    case 'radio':
      P[S.rx] = 0.2; P[S.ry] = -0.045 + 0.01 * sin(t * 5); P[S.ro] = -0.07; P[S.nod] = 0.12 + 0.05 * sin(t * 2.6) * (0.5 + 0.5 * sin(t * 0.7)); P[S.look] = 0.12 + 0.25 * glance(t, seed, 4);
      // the free hand goes along with the words
      P[S.lx] = 0.16 + 0.1 * drift(t * 2.2, seed); P[S.ly] = -0.36 + 0.08 * drift(t * 2.7, seed + 0.3); P[S.lo] = 0.1;
      break;
    case 'signal': {
      // both forearms: this way, come on
      const k = 0.5 - 0.5 * cos(u * TAU);
      P[S.lx] = P[S.rx] = mix(0.42, 0.2, k); P[S.ly] = P[S.ry] = mix(-0.02, 0.24, k); P[S.lo] = P[S.ro] = 0.07; P[S.hy] = -0.015 - 0.012 * k; P[S.look] = 0.1 * b; P[S.ga] = P[S.has] = 0; P[S.ax] = 0.1;
      break;
    }
    case 'wave': {
      const w = sin(u * TAU), q = frac(t / 11 + seed), both = ease(0.4, 0.46, q) * (1 - ease(0.94, 1, q));
      P[S.rx] = 0.06; P[S.ry] = 0.5; P[S.ro] = 0.12 + 0.17 * w; P[S.hy] = -0.02 + 0.018 * abs(w); P[S.roll] = 0.05 * w; P[S.look] = 0.1 * w; P[S.nod] = -0.08; P[S.ga] = P[S.has] = 0;
      P[S.lx] = mix(0.04, 0.06, both) + 0.2 * both * (1 - both); P[S.ly] = mix(-0.52, 0.5, both); P[S.lo] = mix(0.07, 0.12 - 0.17 * w, both) + 0.5 * both * (1 - both);
      break;
    }
    case 'talk':
      P[S.rx] = 0.24 + 0.09 * drift(t * 2.4, seed); P[S.ry] = -0.26 + 0.1 * drift(t * 2.1, seed + 0.2); P[S.ro] = 0.03; P[S.lx] = 0.2 + 0.1 * drift(t * 1.9, seed + 0.5); P[S.ly] = -0.32 + 0.1 * drift(t * 2.6, seed + 0.7); P[S.lo] = 0.03;
      P[S.turn] = 0.1 * b; P[S.nod] = 0.05 + 0.06 * drift(t * 3.1, seed); P[S.look] = 0.3 * drift(t * 0.8, seed + 0.1); P[S.ga] = P[S.has] = 0;
      break;
    case 'walk': case 'run': {
      const p = d.phase ?? 0, v = d.speed ?? 1.2, runs = act === 'run', c = cos(p * TAU), swing = runs ? 0.75 : clamp(0.16 + 0.2 * v, 0.2, 0.48);
      gait(P, p, v, runs);
      P[S.hy] = runs ? -0.07 + 0.045 * cos(p * TAU * 2 + 0.5) : -0.028 - 0.02 * cos(p * TAU * 2);
      P[S.hz] = 0.022 * sin(p * TAU); P[S.hroll] = 0.03 * sin(p * TAU); P[S.hturn] = -0.09 * c; P[S.turn] = 0.2 * c; P[S.roll] = -0.03 * sin(p * TAU); P[S.lean] = runs ? 0.17 : 0.05; P[S.nod] = 0.03; P[S.look] = runs ? 0 : 0.25 * glance(t, seed, 3.7);
      // the arm swings with the other leg
      for (const [o, k] of [[S.lx, -1], [S.rx, 1]] as const) {
        const w = k * c * swing, reach = runs ? 0.33 : 0.52;
        P[o] = runs ? 0.17 + 0.2 * k * c : 0.05 + reach * sin(w); P[o + 1] = runs ? -0.24 + 0.13 * k * c : -reach * cos(w) + 0.05 * max(0, w); P[o + 2] = runs ? 0.03 : 0.07;
      }
      P[S.tx] = 0.16 - 0.12 * c * swing; P[S.ty] = 0.8 + P[S.hy]; P[S.tup] = 0.08 + 0.05 * c;
      break;
    }
    case 'rake': {
      // out over the ground, down, and back towards the feet with the leaves
      const pull = ease(0.42, 0.95, u), out = ease(0, 0.36, u), k = u < 0.4 ? out : 1 - pull, up = sin(Math.PI * ease(0, 0.42, u)) * 0.2 * (u < 0.42 ? 1 : 0);
      P[S.ax] = -0.34; P[S.bx] = 0.2; P[S.az] = 0.12; P[S.bz] = 0.12; P[S.aup] = -0.3 * k; P[S.ay] = 0.2 * sin(0.3 * k);
      P[S.hx] = mix(-0.13, 0.1, k); P[S.hy] = -0.075 - 0.03 * k; P[S.hlean] = 0.05; P[S.lean] = mix(0.12, 0.42, k); P[S.turn] = mix(-0.22, 0.2, k); P[S.nod] = 0.42; P[S.look] = 0.2;
      P[S.tx] = mix(-0.02, 0.36, k); P[S.ty] = mix(1.03, 0.98, k) + up * 0.5; P[S.tz] = -0.06; P[S.tround] = 0.3; P[S.tup] = -Math.asin(clamp((P[S.ty] - up) / 2.12, -1, 1)); P[S.gb] = 1;
      break;
    }
    case 'saw': {
      const down = ease(0.08, 0.66, u) * (1 - ease(0.74, 0.92, u)), buzz = 0.0035 * sin(t * 131) + 0.0025 * sin(t * 171 + 1), rock = 0.05 * sin(t * 4.2) * down;
      P[S.ax] = 0.24; P[S.bx] = -0.3; P[S.az] = 0.15; P[S.bz] = 0.15; P[S.bup] = -0.25; P[S.by] = 0.05;
      P[S.hx] = 0.02 + 0.05 * down; P[S.hy] = -0.09 - 0.13 * down; P[S.hlean] = 0.08 + 0.1 * down; P[S.lean] = 0.12 + 0.3 * down; P[S.turn] = -0.06; P[S.nod] = 0.42 + 0.16 * down; P[S.look] = 0.3;
      P[S.tx] = 0.42 + 0.04 * down + buzz; P[S.ty] = mix(1.0, 0.54, down) + buzz; P[S.tz] = -0.03; P[S.tround] = 0.45; P[S.tup] = -0.1 - 0.14 * down + rock; P[S.gb] = 1;
      break;
    }
    case 'beat': case 'dig': {
      // up over the shoulder, then down hard; a digger pulls the earth towards himself afterwards
      const dig = act === 'dig', hit = 0.52, k = u < hit ? 1 - ease(0.36, hit, u) ** 2 : ease(dig ? 0.7 : 0.62, 1, u), drag = dig ? ease(hit, 0.72, u) * (1 - ease(0.74, 0.95, u)) : 0;
      P[S.ax] = 0.22; P[S.bx] = -0.24; P[S.az] = 0.13; P[S.bz] = 0.13; P[S.bup] = -0.35 * (1 - k); P[S.by] = 0.2 * sin(0.35 * (1 - k));
      P[S.hx] = mix(0.07, -0.05, k) - 0.05 * drag; P[S.hy] = mix(dig ? -0.15 : -0.13, -0.035, k); P[S.hlean] = mix(0.2, -0.02, k); P[S.lean] = mix(0.46, -0.07, k) - 0.05 * drag; P[S.turn] = mix(0.1, -0.16, k); P[S.nod] = mix(0.5, 0.12, k); P[S.look] = 0;
      P[S.tx] = mix(0.55, 0.3, k) - 0.16 * drag; P[S.ty] = mix(dig ? 0.6 : 0.64, dig ? 1.34 : 1.46, k); P[S.tz] = -0.08; P[S.tround] = 0.1; P[S.tup] = mix(dig ? -0.62 : -0.68, dig ? 0.95 : 1.45, k); P[S.gb] = 1;
      break;
    }
    case 'hose': {
      // braced against the water that pushes back; the whole body turns with the jet
      const w = d.round ?? 0, push = 0.006 * sin(t * 23) + 0.005 * sin(t * 31.7 + 2);
      P[S.ax] = 0.3; P[S.bx] = -0.32; P[S.az] = 0.12; P[S.bz] = 0.14; P[S.bup] = -0.12; P[S.by] = 0.025; P[S.bout] = 0.4;
      P[S.hx] = 0.06 + push; P[S.hy] = -0.1 + 0.01 * b; P[S.hturn] = w * 0.3; P[S.hlean] = 0.06; P[S.lean] = 0.13 - push * 2; P[S.turn] = w * 0.5; P[S.nod] = 0.04; P[S.look] = w;
      P[S.tx] = 0.5 * cos(w * 0.8) + push; P[S.ty] = 1.02 + push; P[S.tz] = -0.03 + 0.4 * sin(w * 0.8); P[S.tround] = w; P[S.tup] = d.up ?? 0.35; P[S.gb] = 1; P[S.has] = 0;
      break;
    }
    case 'haul':
      // the second one at the hose: carries its weight, at the hip
      P[S.ax] = 0.24; P[S.bx] = -0.26; P[S.bup] = -0.1; P[S.by] = 0.02; P[S.bout] = 0.35; P[S.hx] = 0.03; P[S.hy] = -0.07 + 0.012 * b; P[S.lean] = 0.14 + 0.02 * sin(t * 3.1); P[S.turn] = 0.22; P[S.nod] = 0.05; P[S.look] = 0.25 * glance(t, seed, 2.6);
      P[S.lx] = 0.37; P[S.ly] = -0.33 + 0.012 * sin(t * 5.3); P[S.lo] = -0.18; P[S.rx] = 0.14; P[S.ry] = -0.43 + 0.012 * sin(t * 5.3 + 1); P[S.ro] = 0.0; P[S.ga] = 0; P[S.has] = 0;
      break;
  }
  if (d.bare) { P[S.has] = 0; if (act !== 'hose') P[S.ga] = 0; }
  return P;
}

// ------------------------------------------------------------------ from the list of numbers to the limbs

type M = Float64Array; // 3 x 3, row by row
const m3 = (): M => new Float64Array(9);
function times(a: M, b: M, o: M): M { for (let r = 0; r < 3; r++) for (let c = 0; c < 3; c++) o[r * 3 + c] = a[r * 3] * b[c] + a[r * 3 + 1] * b[3 + c] + a[r * 3 + 2] * b[6 + c]; return o; }
const A = m3(), B = m3(), C = m3(), D = m3();
/** First rolled over to the right, then tilted forwards, then turned to the right. */
function turned(round: number, lean: number, roll: number, o: M): M {
  const c = cos(round), s = sin(round), l = cos(lean), n = sin(lean), r = cos(roll), q = sin(roll);
  A.set([c, 0, -s, 0, 1, 0, s, 0, c]); B.set([l, n, 0, -n, l, 0, 0, 0, 1]); C.set([1, 0, 0, 0, r, -q, 0, q, r]);
  return times(times(A, B, D), C, o);
}
/** The smallest turn that brings one direction to another (both of length 1). */
function between(ax: number, ay: number, az: number, bx: number, by: number, bz: number, o: M): M {
  const c = ax * bx + ay * by + az * bz, x = ay * bz - az * by, y = az * bx - ax * bz, z = ax * by - ay * bx, k = 1 / max(0.02, 1 + c);
  o[0] = c + k * x * x; o[1] = k * x * y - z; o[2] = k * x * z + y; o[3] = k * x * y + z; o[4] = c + k * y * y; o[5] = k * y * z - x; o[6] = k * x * z - y; o[7] = k * y * z + x; o[8] = c + k * z * z;
  return o;
}

/** What the solver works out besides the matrices, in the person's own axes. */
export interface Reach { /** working end of the tool, or the mouth of the hose */ tip: [number, number, number]; /** where the tool is held, and the direction of its shaft */ hold: [number, number, number]; dir: [number, number, number]; /** both wrists and ankles as they came out */ a: [number, number, number]; b: [number, number, number]; fa: [number, number, number]; fb: [number, number, number] }
export const newReach = (): Reach => ({ tip: [0, 0, 0], hold: [0, 0, 0], dir: [1, 0, 0], a: [0, 0, 0], b: [0, 0, 0], fa: [0, 0, 0], fb: [0, 0, 0] });
/** Height of the ankle over the sole, and how far the foot points down in a boot that stands flat. */
const ANKLE = 0.1, SOLE = -0.28;
const Rh = m3(), Rt = m3(), Rc = m3(), Rk = m3(), Rw = m3(), Ru = m3(), Rl = m3(), Rq = m3(), Rm = m3(), back = m3();

/** Writes one matrix (3 rows of 4) for each bone. up: how the ground rises towards the front and the right of the person, metres per metre. */
export function solvePerson(r: PersonRig, P: Float64Array, out: Float32Array, at = 0, reach?: Reach, up: readonly [number, number] = [0, 0]) {
  const put = (bone: number, R: M, fx: number, fy: number, fz: number, tx: number, ty: number, tz: number) => {
    const o = at + bone * 12;
    out[o] = R[0]; out[o + 1] = R[1]; out[o + 2] = R[2]; out[o + 3] = tx - (R[0] * fx + R[1] * fy + R[2] * fz);
    out[o + 4] = R[3]; out[o + 5] = R[4]; out[o + 6] = R[5]; out[o + 7] = ty - (R[3] * fx + R[4] * fy + R[5] * fz);
    out[o + 8] = R[6]; out[o + 9] = R[7]; out[o + 10] = R[8]; out[o + 11] = tz - (R[6] * fx + R[7] * fy + R[8] * fz);
  };
  const len = (a: V, b: V) => hypot(b[0] - a[0], b[1] - a[1], b[2] - a[2]);
  /** Two bones from s to a place it should reach; the middle joint bends towards the pole. */
  const limb = (upper: number, R: M, s: V, e: V, h: V, sx: number, sy: number, sz: number, gx: number, gy: number, gz: number, px: number, py: number, pz: number, end: [number, number, number]) => {
    const a = len(s, e), b = len(e, h);
    let dx = gx - sx, dy = gy - sy, dz = gz - sz; const d = hypot(dx, dy, dz) || 1e-6, L = clamp(d, abs(a - b) + 0.02, (a + b) * 0.999);
    dx /= d; dy /= d; dz /= d;
    const c = clamp((a * a + L * L - b * b) / (2 * a * L), -1, 1), n = sqrt(1 - c * c), q = px * dx + py * dy + pz * dz;
    let ux = px - q * dx, uy = py - q * dy, uz = pz - q * dz; const w = hypot(ux, uy, uz) || 1e-6; ux /= w; uy /= w; uz /= w;
    const ex = sx + a * (c * dx + n * ux), ey = sy + a * (c * dy + n * uy), ez = sz + a * (c * dz + n * uz), hx = sx + dx * L, hy = sy + dy * L, hz = sz + dz * L;
    const u0 = (e[0] - s[0]) / a, u1 = (e[1] - s[1]) / a, u2 = (e[2] - s[2]) / a, f0 = (h[0] - e[0]) / b, f1 = (h[1] - e[1]) / b, f2 = (h[2] - e[2]) / b;
    between(R[0] * u0 + R[1] * u1 + R[2] * u2, R[3] * u0 + R[4] * u1 + R[5] * u2, R[6] * u0 + R[7] * u1 + R[8] * u2, (ex - sx) / a, (ey - sy) / a, (ez - sz) / a, Rq); times(Rq, R, Ru);
    between(Ru[0] * f0 + Ru[1] * f1 + Ru[2] * f2, Ru[3] * f0 + Ru[4] * f1 + Ru[5] * f2, Ru[6] * f0 + Ru[7] * f1 + Ru[8] * f2, (hx - ex) / b, (hy - ey) / b, (hz - ez) / b, Rq); times(Rq, Ru, Rl);
    put(upper, Ru, s[0], s[1], s[2], sx, sy, sz); put(upper + 1, Rl, e[0], e[1], e[2], ex, ey, ez);
    end[0] = hx; end[1] = hy; end[2] = hz;
  };
  const Q = reach ?? newReach(), leg = min(len(r.pa, r.ka) + len(r.ka, r.aa), len(r.pb, r.kb) + len(r.kb, r.ab)), high = ANKLE + leg * 0.985 + (r.pelvis[1] - r.pa[1]);
  // on a slope the hips go down until the lower foot reaches the ground
  const ga = up[0] * P[S.ax] - up[1] * P[S.az], gb = up[0] * P[S.bx] + up[1] * P[S.bz], sink = min(0, ga, gb) * 0.8;
  const px = P[S.hx], py = high + P[S.hy] + sink, pz = P[S.hz];
  turned(P[S.hturn], P[S.hlean], P[S.hroll], Rh);
  put(BONE.hips, Rh, r.pelvis[0], r.pelvis[1], r.pelvis[2], px, py, pz);
  const on = (R: M, a: V, b: V, x: number, y: number, z: number): [number, number, number] => { const u = b[0] - a[0], v = b[1] - a[1], w = b[2] - a[2]; return [x + R[0] * u + R[1] * v + R[2] * w, y + R[3] * u + R[4] * v + R[5] * w, z + R[6] * u + R[7] * v + R[8] * w]; };
  // the chest: the model leans already
  const [wx, wy, wz] = on(Rh, r.pelvis, r.waist, px, py, pz), leant = atan2(r.neck[0] - r.waist[0], r.neck[1] - r.waist[1]);
  turned(P[S.hturn] + P[S.turn], P[S.hlean] + P[S.lean], P[S.hroll] + P[S.roll], Rt); times(Rt, turned(0, -leant, 0, back), Rc);
  put(BONE.chest, Rc, r.waist[0], r.waist[1], r.waist[2], wx, wy, wz);
  const [nx, ny, nz] = on(Rc, r.waist, r.neck, wx, wy, wz);
  put(BONE.head, turned(P[S.look], P[S.nod] - r.nod, P[S.roll] * 0.4, Rk), r.neck[0], r.neck[1], r.neck[2], nx, ny, nz);
  // the tool, and the hands on it
  const T = r.tool, a0 = on(Rc, r.waist, r.sa, wx, wy, wz), b0 = on(Rc, r.waist, r.sb, wx, wy, wz);
  let la: [number, number, number] | null = null, lb: [number, number, number] | null = null;
  if (T) {
    const y = P[S.ty] + sink;
    turned(P[S.tround], -P[S.tup], P[S.troll], Rw);
    Q.dir = [Rw[0], Rw[3], Rw[6]]; Q.hold = [P[S.tx], y, P[S.tz]];
    times(Rw, times(turned(0, T.up, 0, back), turned(-T.round, 0, 0, Rm), Rq), Ru); Rw.set(Ru);
    Q.tip = on(Rw, T.hold, T.tip, P[S.tx], y, P[S.tz]);
    la = on(Rw, T.hold, T.ga, P[S.tx], y, P[S.tz]); lb = on(Rw, T.hold, T.gb, P[S.tx], y, P[S.tz]);
    // put away: it shrinks into the hand
    const k = P[S.has];
    if (k < 1) for (let i = 0; i < 9; i++) Rw[i] *= k;
    put(BONE.tool, Rw, T.hold[0], T.hold[1], T.hold[2], P[S.tx], y, P[S.tz]);
  } else put(BONE.tool, Rc, r.waist[0], r.waist[1], r.waist[2], wx, wy, wz);
  for (const [s, e, h, from, o, k, side, bone, grip, end] of [[r.sa, r.ea, r.ha, a0, S.lx, P[S.ga], -1, BONE.armA, la, Q.a], [r.sb, r.eb, r.hb, b0, S.rx, P[S.gb], 1, BONE.armB, lb, Q.b]] as const) {
    const arm = (len(s, e) + len(e, h)) / 0.565, fx = P[o] * arm, fy = P[o + 1] * arm, fz = P[o + 2] * side; // (as the chest is turned)
    let gx = from[0] + Rt[0] * fx + Rt[1] * fy + Rt[2] * fz, gy = from[1] + Rt[3] * fx + Rt[4] * fy + Rt[5] * fz, gz = from[2] + Rt[6] * fx + Rt[7] * fy + Rt[8] * fz;
    if (grip && k > 0) { gx = mix(gx, grip[0], k); gy = mix(gy, grip[1], k); gz = mix(gz, grip[2], k); }
    // elbows point down, back and a little outwards
    const qx = -0.6, qy = -0.8, qz = 0.26 * side;
    limb(bone, Rc, s, e, h, from[0], from[1], from[2], gx, gy, gz, Rt[0] * qx + Rt[1] * qy + Rt[2] * qz, Rt[3] * qx + Rt[4] * qy + Rt[5] * qz, Rt[6] * qx + Rt[7] * qy + Rt[8] * qz, end);
  }
  for (const [p, k, a, t, o, side, bone, ground, end] of [[r.pa, r.ka, r.aa, r.ta, S.ax, -1, BONE.thighA, ga, Q.fa], [r.pb, r.kb, r.ab, r.tb, S.bx, 1, BONE.thighB, gb, Q.fb]] as const) {
    const [qx, qy, qz] = on(Rh, r.pelvis, p, px, py, pz), out1 = P[o + 4] * side;
    limb(bone, Rh, p, k, a, qx, qy, qz, P[o], ANKLE + P[o + 2] + ground, P[o + 1] * side, 1, 0.05, 0.12 * side + sin(out1) * 0.5, end);
    const rest = atan2(t[1] - a[1], hypot(t[0] - a[0], t[2] - a[2])) - SOLE, slant = Math.atan(up[0]) * (P[o + 2] > 0.02 ? 0.5 : 1);
    times(turned(out1, -(P[o + 3] + slant), 0, Rw), turned(0, rest, 0, back), Rm);
    put(bone + 2, Rm, a[0], a[1], a[2], end[0], end[1], end[2]);
  }
}

// ------------------------------------------------------------------ one person who passes from one movement to the next

/** Seconds it takes to change over. */
const OVER = 0.45;
export class Mover {
  act: Act = 'stand';
  readonly P = new Float64Array(LONG); private from = new Float64Array(LONG); private to = new Float64Array(LONG); private k = 1; private fresh = true;
  /** two steps are 1 */
  phase = 0;
  /** still on the way into the movement */
  get changing() { return this.k < 0.8; }
  constructor(readonly seed: number) {}
  /** One picture later. d: without t and seed they are this person's own. */
  step(act: Act, t: number, dt: number, d: Partial<Doing> = {}): Float64Array {
    if (act !== this.act && !this.fresh) { this.from.set(this.P); this.k = 0; }
    this.act = act; this.fresh = false;
    if ((act === 'walk' || act === 'run') && d.speed) this.phase = frac(this.phase + (d.speed * dt) / stride(d.speed, act === 'run'));
    this.k = min(1, this.k + dt / OVER);
    pose(act, { t, seed: this.seed, phase: this.phase, ...d }, this.to);
    const q = this.k * this.k * (3 - 2 * this.k);
    for (let i = 0; i < LONG; i++) this.P[i] = q < 1 ? mix(this.from[i], this.to[i], q) : this.to[i];
    return this.P;
  }
}
