// What makes an animal look alive between its walks. The wildlife simulation says where it is and that it feeds, rests or watches; this
// says where it looks, that it lifts its head between two bites, takes a step to the next tuft, shifts its weight, pricks its ears, and
// now and then does what its kind does: a deer stamps, a tiger stretches, an elephant throws dust over its back, a mongoose stands up.
//
// It runs in real seconds and is part of the picture only: nothing in a simulation reads it, and no animal gets further than a few
// steps from the place the simulation gives it. rig.ts turns these numbers into bones. No three.js: liferigtest.ts checks it in Node.
import type { Gait, Pose } from './rig';

/** Moments that an animal has now and then. */
export const ACT = {
  none: 0,
  /** shakes itself */ shake: 1, /** front low, back high, tail up */ stretch: 2, /** a hind foot behind the ear */ scratch: 3,
  /** head back to its flank or wing */ groom: 4, /** a front foot beats the ground */ stamp: 5, /** nose in the wind */ scent: 6,
  /** nose along the ground */ nose: 7, /** throws its head up */ toss: 8, /** an elephant throws dust over its back */ dust: 9,
  /** an elephant raises its trunk to smell */ reach: 10, /** stands up on its hind legs; a cobra raises its front */ rise: 11,
  /** bows down to what it holds in its hands */ eat: 12, /** a few beats of the wings */ flap: 13, /** a high leap in full flight */ leap: 14,
} as const;
export type Act = (typeof ACT)[keyof typeof ACT];
const { shake, stretch, scratch, groom, stamp, scent, nose, toss, dust, reach, rise, eat, flap, leap } = ACT;

/** Seconds that a moment lasts. */
const LONG: Record<number, number> = { [shake]: 1, [stretch]: 3, [scratch]: 2.1, [groom]: 3.6, [stamp]: 1.3, [scent]: 3, [nose]: 3.6, [toss]: 1.1, [dust]: 4.8, [reach]: 3.8, [rise]: 3.6, [eat]: 2.6, [flap]: 1.9, [leap]: 0.62 };

/** How a kind of animal behaves. All times in seconds, from and to. */
export interface Manner {
  /** how long it looks at one thing, how quickly its head gets there (per second), and how far it turns, radians */
  every: readonly [number, number]; quick: number; far: number;
  /** its moments with how often each of them comes, and the time between two */
  does: readonly (readonly [Act, number])[]; pause: readonly [number, number];
  /** feeding with the head down, and looking up between; metres it moves on now and then while it feeds or stands */
  feeds: readonly [number, number]; looks: readonly [number, number]; steps: number;
  /** a tail that goes up when it runs away or is worried, 0 to 1; how much it swishes otherwise */
  flag: number; wag: number;
  /** its ears when it runs in fear: -1 laid back, 1 spread */
  ears?: number;
}
const base: Manner = { every: [1.8, 5], quick: 5, far: 0.9, does: [[shake, 1], [scratch, 1], [groom, 1]], pause: [7, 17], feeds: [7, 17], looks: [1.6, 4], steps: 0.8, flag: 0, wag: 0.35 };
const make = (o: Partial<Manner>): Manner => ({ ...base, ...o });

const BY_GAIT: Record<Gait, Manner> = {
  ungulate: make({ every: [1.4, 4.2], quick: 7.5, far: 1, does: [[shake, 1.6], [scratch, 1.6], [groom, 2.2], [stamp, 1.4], [toss, 0.6], [leap, 3]], pause: [5, 14], feeds: [6, 15], looks: [1.6, 4.4], steps: 0.9, flag: 0.7, wag: 0.5 }),
  bovine: make({ every: [2.4, 6], quick: 3.4, far: 0.7, does: [[toss, 2], [groom, 1.6], [stamp, 1.2], [shake, 1], [scent, 0.8]], pause: [7, 17], feeds: [9, 21], looks: [2.4, 6], steps: 1, flag: 0.35, wag: 0.8 }),
  pig: make({ every: [1.2, 3.2], quick: 6, far: 0.6, does: [[scent, 2], [shake, 1.6], [scratch, 0.8]], pause: [6, 14], feeds: [8, 18], looks: [1.1, 2.6], steps: 1.3, flag: 0.9, wag: 0.9 }),
  carnivore: make({ every: [1.6, 4.6], quick: 5.5, far: 1.05, does: [[groom, 2.2], [scent, 2], [nose, 2.2], [scratch, 1.3], [stretch, 1.3], [shake, 1]], pause: [4, 11], steps: 0, flag: 0, wag: 0.45 }),
  bear: make({ every: [1.5, 4], quick: 3.8, far: 0.8, does: [[scent, 2.6], [nose, 1.8], [scratch, 1.6], [shake, 1.4], [rise, 1.1]], pause: [6, 14], feeds: [8, 18], looks: [2, 4.5], steps: 1, wag: 0 }),
  elephant: make({ every: [2.8, 7], quick: 2, far: 0.42, does: [[dust, 2.6], [reach, 2.2], [toss, 1.2]], pause: [6, 15], feeds: [14, 30], looks: [3, 7], steps: 1.3, flag: 0.3, wag: 0.8, ears: 0.7 }),
  low: make({ every: [1.4, 3.6], quick: 5, far: 0.7, does: [[shake, 2.4], [scratch, 1], [scent, 1]], pause: [5, 12], feeds: [6, 14], looks: [1, 2.6], steps: 0.5 }),
  slink: make({ every: [0.7, 2.2], quick: 11, far: 0.95, does: [[nose, 2.6], [rise, 2], [groom, 1.6], [scratch, 1.2], [shake, 0.8]], pause: [3, 8], steps: 0, wag: 0.3 }),
  bound: make({ every: [0.6, 2], quick: 13, far: 0.9, does: [[groom, 2], [scent, 2], [shake, 1]], pause: [3.5, 9], feeds: [4, 9], looks: [1.2, 3], steps: 0.35, wag: 0.5 }),
  primate: make({ every: [0.7, 2.2], quick: 11, far: 1.1, does: [[scratch, 1.6], [groom, 1.4], [nose, 0.8], [shake, 0.5]], pause: [3.5, 9], steps: 0, wag: 0.25 }),
  sit: make({ every: [0.6, 2.4], quick: 11, far: 1.25, does: [[eat, 3], [groom, 2], [shake, 0.8]], pause: [2, 6.5], steps: 0, wag: 0.3 }),
  croc: make({ every: [4, 11], quick: 1.6, far: 0.45, does: [[rise, 1]], pause: [12, 30], steps: 0, wag: 0.12 }),
  bird: make({ every: [0.45, 1.5], quick: 24, far: 1.15, does: [[groom, 2.4], [shake, 1.6], [toss, 0.6]], pause: [3.5, 9], feeds: [3, 8], looks: [0.9, 2.6], steps: 0.4, wag: 0.2 }),
  flap: make({ every: [1.2, 3.5], quick: 7, far: 0.5, does: [[flap, 1]], pause: [0.5, 1.5], steps: 0 }),
  soar: make({ every: [1.2, 4], quick: 6, far: 0.8, does: [[flap, 1]], pause: [7, 19], steps: 0 }),
  snake: make({ every: [2.5, 7], quick: 2, far: 0.5, does: [[rise, 0.6]], pause: [14, 30], steps: 0 }),
};
const hoof = BY_GAIT.ungulate, cat = BY_GAIT.carnivore, slinky = BY_GAIT.slink;
const dog = make({ ...cat, quick: 7, does: [[nose, 3], [scent, 2], [shake, 1.6], [scratch, 1.8], [stretch, 0.8]], pause: [3.5, 9], wag: 0.8 }), prowler = make({ ...slinky, does: [[nose, 2.6], [groom, 1.8], [scratch, 1.2], [scent, 1.4]] });
/** Kinds that differ from others which walk like them. */
const BY_ID: Record<string, Manner> = {
  dhole: dog, jackal: dog, hyena: make({ ...dog, quick: 5, does: [[nose, 3], [scent, 2.4], [shake, 1.4], [stretch, 0.8]], wag: 0.3 }),
  muntjac: make({ ...hoof, pause: [4, 11], flag: 1 }), chital: make({ ...hoof, flag: 1 }), chital_doe: make({ ...hoof, flag: 1 }), chevrotain: make({ ...hoof, quick: 11, steps: 0.4, does: [[stamp, 2.4], [groom, 1.4], [shake, 1]] }),
  tahr: make({ ...hoof, quick: 5.5, flag: 0.2 }), tahr_doe: make({ ...hoof, quick: 6, flag: 0.2 }),
  civet_small: prowler, civet_palm: prowler, civet_brown: prowler, pangolin: make({ ...prowler, every: [1.6, 4], quick: 4, does: [[nose, 2], [rise, 1.6]] }),
  monitor: make({ ...BY_GAIT.croc, every: [1, 3], quick: 6, far: 0.9, does: [[rise, 2], [nose, 1]], pause: [5, 13], wag: 0.2 }),
  kingcobra: make({ ...BY_GAIT.snake, every: [1.6, 4.5], quick: 2.6, far: 0.8, does: [[rise, 3]], pause: [5, 13] }),
  elephant_calf: make({ ...BY_GAIT.elephant, every: [1.6, 4.4], quick: 3.6, far: 0.6, does: [[reach, 2.4], [toss, 2], [dust, 1.4]], pause: [4, 10], wag: 1.1 }),
};
export const mannerOf = (id: string, gait: Gait): Manner => BY_ID[id] ?? BY_GAIT[gait];

/** What an animal has in mind. */
export interface Life {
  /** its own chance */
  r: number;
  /** head: radians to its left (below 0: right) and up, how fast they change, where they go, and seconds until it looks at something else */
  look: number; nod: number; vl: number; vn: number; toL: number; toN: number; until: number;
  /** 1: the head is up between two bites; seconds until that changes */
  up: number; bite: number;
  /** what it is doing, seconds since it began, how long it lasts, on which side; seconds until the next one */
  act: Act; at: number; long: number; side: 1 | -1; next: number;
  /** how much of it can be seen, 0 to 1: whoever is interrupted stops it quickly, but not at once */
  much: number;
  /** metres from the place the simulation gives it, where it means to go, seconds until it goes, and by how much it has turned for that */
  ox: number; oz: number; gx: number; gz: number; wait: number; turn: number;
  /** weight on the left (1) or on the right legs (-1), where it goes, seconds until then */
  lean: number; toLean: number; shift: number;
  /** ears: 1 forward, -1 laid back; out of breath, 0 to 1; seconds for which the tail swishes, below 0: until it does again */
  perk: number; heat: number; swish: number;
  /** head on the ground while it lies, 0 to 1 */
  doze: number;
  /** in fear: 1 while it looks back at the fire, and seconds until that changes */
  back: number; dart: number;
  /** how much of the fear can be seen, 0 to 1 */
  fear: number;
  /** metres per second at which its legs move */
  pace: number;
}
/** seed: 0 to 1, its own. */
export function newLife(seed: number): Life {
  const L: Life = { r: Math.floor(seed * 4294967295) >>> 0, look: 0, nod: 0, vl: 0, vn: 0, toL: 0, toN: 0, until: 0, up: 0, bite: 0, act: ACT.none, back: 0, dart: seed, fear: 0, at: 0, long: 1, side: 1, next: 0, much: 0, ox: 0, oz: 0, gx: 0, gz: 0, wait: 0, turn: 0, lean: 0, toLean: 0, shift: 0, perk: 0, heat: 0, swish: 0, doze: 0, pace: 0 };
  // everybody is somewhere in the middle of something
  L.until = chance(L) * 2; L.bite = chance(L) * 9; L.next = 1 + chance(L) * 9; L.wait = chance(L) * 9; L.shift = chance(L) * 6; L.swish = -chance(L) * 5; L.toLean = chance(L) * 2 - 1;
  return L;
}
const chance = (L: Life) => (L.r = (Math.imul(L.r, 1664525) + 1013904223) >>> 0) / 4294967296;
const from = (L: Life, r: readonly [number, number]) => r[0] + (r[1] - r[0]) * chance(L);
const clamp = (v: number, a: number, b: number) => (v < a ? a : v > b ? b : v);
const wrap = (a: number) => a - Math.PI * 2 * Math.round(a / (Math.PI * 2));

/** What the simulation says about it now. */
export interface Now {
  /** 0 to 1 each, as in Body; metres per second and above the ground */
  graze: number; rest: number; alert: number; speed: number; air: number;
  /** speed from which on it runs */
  run: number;
  /** its own direction, that of something it worries about, and that of the viewer when he is close (NaN: none), radians on the map */
  yaw: number; worry: number; eye: number;
  /** it runs for its life */
  fear?: boolean;
  /** metres from chest to tail: a step is measured by that */
  body: number;
  /** its foot would find ground there: dry, no trunk in the way */
  free: ((x: number, z: number) => boolean) | null;
}
/** What it makes of it. */
export interface Doing { /** head on the ground, 0 to 1 */ graze: number; /** steps of its own: metres per second */ speed: number }
const out: Doing = { graze: 0, speed: 0 };

/** One moment later: dt real seconds. calm: the clock races, and nobody does anything but go where he has to. */
export function live(L: Life, M: Manner, n: Now, dt: number, calm: boolean): Doing {
  const walks = n.speed > 0.12, runs = n.speed > n.run, fear = !!n.fear && walks, lies = n.rest > 0.5, feeds = n.graze > 0.5 && !walks, worried = n.alert > 0.5 && !walks, flies = n.air > 0;
  out.speed = 0; out.graze = n.graze;
  if (calm) {
    L.look *= Math.exp(-dt * 5); L.nod *= Math.exp(-dt * 5); L.vl = L.vn = 0; if (L.act && (L.much -= dt * 4) <= 0) L.act = ACT.none; L.up = 0; L.lean *= Math.exp(-dt * 3); L.ox *= Math.exp(-dt); L.oz *= Math.exp(-dt); L.gx = L.ox; L.gz = L.oz; L.turn *= Math.exp(-dt * 3); L.doze = 0; L.perk = runs ? -1 : 0;
    return out;
  }

  // ---- a moment of its own
  if (L.act) {
    L.at += dt;
    // (whoever starts to walk or to run has other things to do)
    const stop = (walks && !runs && !WALKING.has(L.act)) || (runs && L.act !== leap) || (!runs && L.act === leap);
    L.much = clamp(L.much + (stop ? -4 : 8) * dt, 0, 1);
    if (L.at >= L.long || (stop && L.much === 0)) { L.act = ACT.none; L.next = from(L, M.pause) * (worried ? 0.6 : 1); }
  } else if ((L.next -= fear ? dt * 2.4 : dt) <= 0) {
    const may = (a: Act) => (runs ? a === leap : a === leap ? false : flies ? a === flap : walks ? WALKING.has(a) : lies ? LYING.has(a) : worried ? WORRIED.has(a) : feeds ? a !== nose && a !== scent : true);
    let sum = 0;
    for (const [a, w] of M.does) if (may(a)) sum += worried && a === stamp ? w * 3 : w;
    let u = chance(L) * sum;
    L.next = from(L, M.pause);
    if (sum > 0) for (const [a, w] of M.does) {
      if (!may(a)) continue;
      u -= worried && a === stamp ? w * 3 : w;
      if (u <= 0) { L.act = a; L.at = 0; L.much = 1; L.long = LONG[a] * (0.85 + 0.35 * chance(L)); L.side = chance(L) < 0.5 ? 1 : -1; break; }
    }
  }
  const busy = L.act !== ACT.none && !(L.act === toss || L.act === stamp);

  // ---- head up between two bites
  if (!feeds) { L.up = 0; L.bite = Math.min(L.bite, M.feeds[1]); } else if ((L.bite -= dt) <= 0) { L.up = L.up ? 0 : 1; L.bite = from(L, L.up ? M.looks : M.feeds); if (L.up) L.until = 0; }
  const high = L.up > 0 || busy;
  if (feeds && high) out.graze = 0;
  if (L.act === nose) out.graze = Math.max(out.graze, 0.94 * Math.min(1, L.at * 3) * Math.min(1, (L.long - L.at) * 3) * L.much);

  // ---- where it looks
  if ((L.until -= dt) <= 0) {
    const u = chance(L), F = M.far * (runs ? 0.12 : walks ? 0.4 : feeds && !high ? 0.3 : lies ? 0.7 : 1);
    L.until = from(L, M.every) * (worried ? 0.8 : 1);
    L.toN = (chance(L) - 0.45) * 0.3 * (feeds && !high ? 0.3 : 1); L.doze = 0;
    if (!Number.isNaN(n.worry) && u < (worried || runs ? 0.72 : 0.3) && !runs) { L.toL = clamp(wrap(n.yaw - n.worry), -M.far, M.far); L.toN = 0.06; } else if (!Number.isNaN(n.eye) && u > 0.68 && !(feeds && !high) && !runs) { L.toL = clamp(wrap(n.yaw - n.eye), -M.far, M.far); L.toN = 0.03; L.until = Math.max(L.until, 1.6); } else if (lies && u < 0.3) { L.toL = 0; L.doze = 1; L.until = 5 + 9 * chance(L); } else L.toL = chance(L) < (walks ? 0.55 : 0.22) ? 0 : (chance(L) * 2 - 1) * F;
  }
  // (it turns the head quickly and stops without swinging past)
  // (in fear it throws its head round to the fire for a moment, and looks ahead again)
  if (fear && (L.dart -= dt) <= 0) { L.back = L.back ? 0 : 1; L.dart = L.back ? 0.35 + 0.35 * chance(L) : 0.7 + 1.9 * chance(L); L.toL = L.back && !Number.isNaN(n.worry) ? clamp(wrap(n.yaw - n.worry), -M.far, M.far) * 0.9 : (chance(L) - 0.5) * 0.35; }
  [L.look, L.vl] = glide(L.look, L.vl, runs && !fear ? 0 : L.toL, (fear ? 1.3 : 2) / M.quick, dt);
  [L.nod, L.vn] = glide(L.nod, L.vn, runs || fear ? (fear ? -0.08 : 0) : L.toN - (lies ? L.doze * 0.62 : 0), 2.6 / M.quick + (L.doze ? 0.5 : 0), dt);

  // ---- a few steps to the next tuft, or for no reason at all
  if (walks || lies || flies || !M.steps) { L.gx = L.ox; L.gz = L.oz; L.wait = Math.max(L.wait, 2); L.turn *= Math.exp(-dt * 1.5); } else {
    const dx = L.gx - L.ox, dz = L.gz - L.oz, d = Math.hypot(dx, dz), v = 0.26 + 0.12 * n.body;
    if (d > 0.02) {
      const go = Math.min(d, v * dt * Math.min(1, 0.25 + d * 6)), a = Math.atan2(dz, dx);
      L.ox += (dx / d) * go; L.oz += (dz / d) * go; out.speed = go / Math.max(dt, 1e-4);
      L.turn += wrap(a - n.yaw - L.turn) * (1 - Math.exp(-dt * 1.4));
    } else if ((L.wait -= dt) <= 0 && !busy && !worried) {
      const far = Math.hypot(L.ox, L.oz), max = M.steps * 1.7, s = M.steps * (0.35 + 0.75 * chance(L)), a = far > max * 0.75 ? Math.atan2(-L.oz, -L.ox) + (chance(L) - 0.5) : n.yaw + L.turn + (chance(L) - 0.5) * 1.3, x = L.ox + Math.cos(a) * s, z = L.oz + Math.sin(a) * s;
      if (Math.hypot(x, z) < max && (!n.free || n.free(x, z))) { L.gx = x; L.gz = z; }
      L.wait = 2.5 + 7 * chance(L);
    }
  }

  // ---- weight, ears, tail, breath
  if ((L.shift -= dt) <= 0) { L.shift = 3 + 8 * chance(L); L.toLean = L.toLean > 0 ? -0.4 - 0.6 * chance(L) : 0.4 + 0.6 * chance(L); }
  L.lean += ((walks || lies || out.speed > 0 ? 0 : L.toLean) - L.lean) * (1 - Math.exp(-dt * 1.3));
  L.perk += ((fear ? M.ears ?? -1 : runs ? -1 : worried || high || !Number.isNaN(n.worry) ? 1 : 0) - L.perk) * (1 - Math.exp(-dt * 5));
  L.fear += ((fear ? 1 : 0) - L.fear) * (1 - Math.exp(-dt * 2.5));
  L.heat += ((runs ? 1 : 0) - L.heat) * (1 - Math.exp(-dt / (runs ? 5 : 14)));
  if (L.swish > 0) { L.swish -= dt; if (L.swish <= 0) L.swish = -(1.5 + 6 * chance(L)) / (0.3 + M.wag); } else { L.swish += dt; if (L.swish >= 0) L.swish = 0.7 + 1.4 * chance(L); }
  return out;
}
const WALKING = new Set<Act>([nose, toss, reach, flap]), LYING = new Set<Act>([groom, shake, toss, reach]), WORRIED = new Set<Act>([stamp, scent, toss, reach, rise, shake]);
/** Goes to a value without overshooting: value and speed a moment later. time: seconds it takes, roughly. */
const glide = (p: number, v: number, to: number, time: number, dt: number): [number, number] => { const w = 2 / time, x = w * dt, e = 1 / (1 + x + 0.48 * x * x + 0.235 * x ** 3), d = p - to, t = (v + w * d) * dt; return [to + (d + t) * e, (v - w * t) * e]; };

/** The speed for its legs when the animal covers the ground at `v` metres per second: they come to rest gently, no foot snaps back. */
export const legs = (L: Life, v: number, dt: number) => (L.pace += (v - L.pace) * (1 - Math.exp(-dt * (v > L.pace ? 14 : 5))));

/** Hands it on to the skeleton. */
export function show(L: Life, M: Manner, p: Pose, runs: boolean, worried: boolean, fear = false) {
  p.look = L.look; p.nod = L.nod; p.lean = L.lean; p.perk = L.perk; p.heat = L.heat;
  p.fear = L.fear;
  p.flag = fear ? Math.max(M.flag, 0.7) : M.flag * (runs ? 1 : worried ? 0.4 : 0); p.wag = L.swish > 0 ? M.wag * Math.min(1, L.swish * 2.5) : 0;
  p.act = L.act; p.at = L.at; p.k = L.act ? clamp(L.at / L.long, 0, 1) : 0; p.much = L.much; p.side = L.side;
}
