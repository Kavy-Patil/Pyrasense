// What people and machines do while there is a fire: they get off, run to their places and work there. An engine crew sprays water, a
// hand crew rakes, saws, digs and beats flames, a bulldozer pushes earth and backs up, villagers look, call and run. All of it is a
// picture of what the simulation says about a unit (it drives, builds, holds, waits); nothing in the simulation reads it.
//
// No three.js and no scene: landscape.ts draws what this module works out, movetest.ts checks it in Node. Metres of the region: x to
// the east, z to the south; directions are radians, 0 east, growing towards the south.
import { Mover, newReach, ROUND, type Act, type Reach } from '../nilgiris/render/puppet';
import type { UnitKind } from '../types';
import { FALL } from './aim';

const TAU = Math.PI * 2, { sin, cos, abs, min, max, hypot, atan2, exp } = Math;
const clamp = (v: number, a: number, b: number) => (v < a ? a : v > b ? b : v);
const wrap = (a: number) => a - TAU * Math.round(a / TAU);
/** A number between 0 and 1 that belongs to a name. */
export function seedOf(name: string): number { let h = 2166136261; for (let i = 0; i < name.length; i++) h = Math.imul(h ^ name.charCodeAt(i), 16777619); return ((h >>> 0) % 9973) / 9973; }

/** Somewhere to be, and what to do there. to: another place, to go back and forth; face: something to turn to instead of `yaw`. */
export interface Post { model: string; act: Act; x: number; z: number; yaw: number; to?: { x: number; z: number }; round?: number }
/** What burns near a place: the nearest flames within `reach` metres, or null. */
export type Hot = (x: number, z: number, reach: number) => { x: number; z: number } | null;

// ------------------------------------------------------------------ one person

const WALK = 1.35, RUN = 3.3;
export class Person {
  x = 0; z = 0; yaw = 0; speed = 0;
  readonly mover: Mover; readonly reach: Reach = newReach();
  /** where a hose points: radians up, and to the right of the person */
  up = 0.35; round = 0;
  /** its tool hits the ground on this picture */
  hits = false;
  private goes = false; private back = false; private rests = 0; private set = false;
  constructor(readonly seed: number) { this.mover = new Mover(seed); }
  get act(): Act { return this.mover.act; }
  get going() { return this.goes; }

  /** At a place at once, without a way there: far away, or where nothing should move. */
  stay(post: Post, t: number) { this.x = post.x; this.z = post.z; this.yaw = post.yaw; this.set = true; this.goes = false; this.speed = 0; this.hits = false; this.mover.step(post.act, t, 1, { round: post.act === 'hose' ? this.round : post.round, up: this.up, bare: post.act === 'hose' || post.act === 'haul' }); }
  /** One picture later. from: where somebody appears who was not there yet (beside the vehicle). hurry: from how many metres on people run. */
  step(post: Post, t: number, dt: number, from: { x: number; z: number } | null, hurry = 9): void {
    const aim = this.back && post.to ? post.to : post;
    let dx = aim.x - this.x, dz = aim.z - this.z, d = hypot(dx, dz);
    // nobody walks across the hills to catch up with a vehicle
    if (!this.set || d > 36) { const p = from ?? aim; this.x = p.x; this.z = p.z; this.yaw = post.yaw; this.set = true; this.goes = false; dx = aim.x - p.x; dz = aim.z - p.z; d = hypot(dx, dz); }
    if (this.goes) { if (d < 0.12) { this.goes = false; this.rests = 1.6 + 2.4 * this.seed; } } else if (d > (post.to ? 2.5 : 0.9)) this.goes = true;
    else if (post.to) { this.rests -= dt; if (this.rests <= 0) { this.back = !this.back; this.goes = true; } }
    const goes = this.goes, bare = post.act === 'hose' || post.act === 'haul';
    this.hits = false;
    this.speed += ((goes ? min(d > hurry ? RUN : WALK, d * 2.2 + 0.25) : 0) - this.speed) * (1 - exp(-dt * 5));
    const face = goes ? atan2(dz, dx) : post.yaw, turn = wrap(face - this.yaw);
    this.yaw = wrap(this.yaw + clamp(turn, -5 * dt, 5 * dt));
    if (goes) {
      // they go where they look
      const v = this.speed * max(0, cos(turn)) * dt, k = min(1, v / max(d, 1e-6));
      this.x += dx * k; this.z += dz * k;
      const runs = this.speed > (this.mover.act === 'run' ? 1.9 : 2.3);
      this.mover.step(runs ? 'run' : 'walk', t, dt, { speed: max(0.35, this.speed * max(0.3, cos(turn))), bare });
    } else {
      this.speed = 0;
      const act = post.act, round = ROUND[act], u = round ? (t / round + this.seed) % 1 : 0;
      this.hits = (act === 'beat' || act === 'dig') && u >= 0.52 && u - dt / round! < 0.52;
      this.mover.step(post.act === 'walk' ? 'look' : post.act, t, dt, { round: post.act === 'hose' ? this.round : post.round, up: this.up, bare });
    }
  }
}

// ------------------------------------------------------------------ the jet of a hose

/** Metres per second at the nozzle; metres that it reaches at most, and from how many metres on it is used. */
export const JET = { speed: 28, reach: 26, least: 8 };
/** Where a jet comes down that leaves at an angle: metres away, on ground `drop` metres below the nozzle; wind: along its way. */
export function throws(up: number, drop: number, wind = 0): number {
  const dt = 1 / 30, drag = exp(-dt * FALL.drag), pull = 1 - exp(-dt * FALL.drift);
  let v = JET.speed * cos(up), w = JET.speed * sin(up), x = 0, y = 0;
  for (let i = 0; i < 240; i++) { v += (wind - v) * pull; w = max(-FALL.most, w * drag - 9.8 * dt); x += v * dt; y += w * dt; if (y < -drop && w < 0) break; }
  return x;
}
/** The flattest angle at which a jet reaches a place, radians up. */
export function aimJet(dist: number, drop: number, wind = 0): number {
  let best = 0.6, least = Infinity;
  for (let up = -0.55; up <= 0.75; up += 0.03) { const off = abs(throws(up, drop, wind) - dist) + up * 0.6; if (off < least) { least = off; best = up; } }
  return best;
}

// ------------------------------------------------------------------ the bulldozer

/** It goes forwards with its blade in the ground, lifts it, backs up and starts again, a little further on. */
export class Dozer {
  /** metres along its way, metres per second (backwards below 0), how far the blade is up (0 to 1), how much earth lies in front of it (0 to 1), metres the tracks have run */
  a = 0; v = 0; lift = 0; load = 0; ran = 0;
  private push = true; private set = false; private rest = 0;
  /** from, to: where it works at the moment, metres along its line */
  step(from: number, to: number, dt: number) {
    if (!this.set || this.a < from - 60 || this.a > to + 60) { this.a = from + (to - from) * 0.35; this.set = true; this.push = true; this.lift = 0; this.load = 0.25; }
    const goal = this.push ? to : from, left = (goal - this.a) * (this.push ? 1 : -1);
    if (left < 0.25 && this.rest <= 0) { this.push = !this.push; this.rest = 0.7; }
    this.rest -= dt;
    const ready = this.push ? this.lift < 0.12 : this.lift > 0.8, want = this.rest > 0 || !ready ? 0 : this.push ? min(1.7, 0.35 + left * 0.8) * (1 - 0.28 * this.load) : -min(2.6, 0.4 - (goal - this.a) * 0.8);
    this.v += (want - this.v) * (1 - exp(-dt * 2.4));
    this.lift += clamp((this.push ? 0 : 1) - this.lift, -dt * 0.9, dt * 0.9);
    const go = this.v * dt;
    this.a += go; this.ran += go;
    this.load = this.push ? min(1, this.load + max(0, go) * 0.11) : max(0, this.load - dt * 0.8);
  }
  /** It digs just now. */
  get digs() { return this.push && this.lift < 0.2 && this.v > 0.25; }
}

// ------------------------------------------------------------------ who does what, and where

export interface Crew {
  id: string; kind: UnitKind; crew: number;
  /** drives: they are in the vehicle; builds, holds: at a line; waits: anywhere else */
  does: 'drives' | 'builds' | 'holds' | 'waits';
  /** the vehicle; of a bulldozer the middle of the stretch on which it works */
  x: number; z: number; yaw: number;
  /** its line: the middle, its direction, metres to each end, and the side the fire reaches last (1: to the right of the direction, -1) */
  line?: { x: number; z: number; e: number; s: number; half: number; side: number };
}

/** Where the people of a crew should be. */
export function postsOf(c: Crew, hot: Hot): Post[] {
  const out: Post[] = [], L = c.line, spray = c.kind === 'engine' || c.kind === 'water_tender';
  if (c.does === 'drives') return out;
  if (!L) {
    // round their vehicle, with an eye on the fire
    const f = hot(c.x, c.z, 2600), to = f ? atan2(f.z - c.z, f.x - c.x) : c.yaw;
    const acts: Act[] = f ? ['point', 'radio', 'look', 'talk'] : ['talk', 'look', 'talk', 'radio'];
    for (let i = 0; i < c.crew; i++) {
      const q = to + (i % 2 ? 1 : -1) * (0.35 + 0.42 * Math.floor(i / 2)) + 0.2, r = 6.2 + 0.7 * (i % 3), x = c.x + cos(q) * r, z = c.z + sin(q) * r, act = acts[i % acts.length];
      // the last one walks up and down beside the vehicle
      const walks = i === c.crew - 1 && i > 1, n = to + Math.PI / 2;
      out.push({ model: act === 'talk' || act === 'point' ? 'guard' : i % 2 ? 'crew_walk' : 'guard', act: walks ? 'look' : act, x, z, yaw: act === 'talk' ? q + Math.PI * 0.6 * (i % 4 < 2 ? 1 : -1) : to, ...(walks ? { to: { x: x + cos(n) * 7, z: z + sin(n) * 7 } } : {}) });
    }
    return out;
  }
  const { e, s, half, side } = L, out0 = atan2(s, e);
  /** a: metres along the line, off: metres from it, towards the side that is safe */
  const at = (a: number, off: number) => ({ x: L.x + e * a - s * off * side, z: L.z + s * a + e * off * side });
  const fire = atan2(-e * side, s * side), beside = (c.x - L.x) * e + (c.z - L.z) * s, near = clamp(beside, -max(half, 6), max(half, 6)), builds = c.does === 'builds';
  let i = 0;
  if (spray) {
    // two at the hose, in front of their vehicle; what burns nearby gets the water, or the ground beyond the line gets wet
    const p = at(near + 1.5, 2.2), f = hot(p.x, p.z, JET.reach), to = f && hypot(f.x - p.x, f.z - p.z) > 5 ? atan2(f.z - p.z, f.x - p.x) : fire;
    out.push({ model: 'crew_walk', act: 'hose', ...p, yaw: to }, { model: 'crew_walk', act: 'haul', x: p.x - cos(to) * 1.35 + sin(to) * 0.12, z: p.z - sin(to) * 1.35 - cos(to) * 0.12, yaw: to });
    i = 2;
  }
  // hand tools: near the vehicle, or where the line grows
  const TOOLS: [string, Act][] = c.kind === 'dozer' ? [['guard', 'signal'], ['crew_rake', 'rake'], ['crew_walk', 'dig']] : spray ? [['crew_rake', 'rake'], ['guard', 'radio'], ['crew_walk', 'dig']] : [['crew_rake', 'rake'], ['crew_walk', 'dig'], ['crew_saw', 'saw'], ['crew_walk', 'beat'], ['guard', 'radio'], ['crew_rake', 'rake'], ['crew_walk', 'beat'], ['crew_rake', 'rake'], ['guard', 'point'], ['crew_walk', 'dig'], ['crew_rake', 'rake'], ['crew_walk', 'beat']];
  const mid = builds && !spray && c.kind !== 'dozer' ? half : near;
  for (let k = 0; i < c.crew; i++, k++) {
    const [model, tool] = TOOLS[k % TOOLS.length], n = c.crew - (spray ? 2 : 0), a = mid + (k - (n - 1) / 2) * 2.7 + (spray ? 6.5 : builds ? -n * 1.2 : 0), r = seedOf(c.id + k);
    if (c.kind === 'dozer') {
      // one shows it the way, the others clean up beside its track
      const p = k ? at(near + 1.5 - k * 4.4, 5 + r) : at(near + 13.5, 4.6);
      out.push({ model, act: tool, ...p, yaw: k ? fire + (k % 2 ? 0.5 : -0.4) : atan2(c.z - p.z, c.x - p.x) });
      continue;
    }
    const guides = tool === 'radio' || tool === 'point', p = at(a, guides ? 4.4 : tool === 'beat' ? -2.2 : (r - 0.5) * 2.2), f = hot(p.x, p.z, guides ? 500 : 26);
    const act: Act = tool === 'beat' && !f ? 'dig' : tool, yaw = f && act !== 'rake' && act !== 'saw' ? atan2(f.z - p.z, f.x - p.x) : guides || act === 'beat' ? fire : out0 + (builds ? 0 : Math.PI / 2 * (k % 2 ? 1 : -1) * 0.7) + (r - 0.5) * 0.7;
    // at a finished line somebody always goes along it to see whether the fire gets across
    const walks = !builds && tool === 'dig' && k % 2 === 1;
    out.push({ model, act: walks ? 'look' : act, ...p, yaw, ...(walks ? { to: at(a + 12, 0.6) } : {}) });
  }
  return out;
}

/** What people in a village or at a crossing do, n of them: when something burns nearby they look, point, call and run, otherwise they talk and walk about. */
export function villagePosts(x: number, z: number, n: number, room: number, seed: number, hot: Hot): Post[] {
  const f = hot(x, z, 2600), out: Post[] = [];
  for (let i = 0; i < n; i++) {
    const a = (i / n) * TAU + seed * 6, r = room * (0.45 + 0.5 * seedOf(`${seed}:${i}`)), p = { x: x + cos(a) * r, z: z + sin(a) * r };
    if (f) { const to = atan2(f.z - p.z, f.x - p.x); out.push({ model: 'villager_a', act: (['point', 'wave', 'look', 'talk'] as Act[])[i % 4], ...p, yaw: to, ...(i % 4 === 2 ? { to: { x: x - cos(a) * room, z: z - sin(a) * room } } : {}) }); } else {
      // two of them stand together, the others walk about
      const pair = i < 2, b = seed * 6 + 0.8, q = pair ? { x: x + cos(b) * 1.5 + (i ? 1.1 : 0) * cos(b + 1.4), z: z + sin(b) * 1.5 + (i ? 1.1 : 0) * sin(b + 1.4) } : p;
      out.push({ model: 'villager_a', act: pair ? 'talk' : 'look', ...q, yaw: pair ? b + 1.4 + (i ? Math.PI : 0) : a + Math.PI, ...(pair ? {} : { to: { x: x - cos(a + 0.5) * r, z: z - sin(a + 0.5) * r } }) });
    }
  }
  return out;
}
