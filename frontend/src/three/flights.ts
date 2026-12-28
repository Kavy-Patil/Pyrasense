// How aircraft fly on the maps. In the simulation a helicopter needs about 16 minutes for a load: 14 km to the reservoir, a full
// bucket, 14 km back. While a run plays, that is less than a second, a flash. So the picture lets every aircraft fly its round at a
// pace the eye can follow: from its real reservoir, over the cell its water really goes to, and back, slowly near the fire and fast
// on the long way between. There are fewer rounds on the picture than loads in the simulation; the numbers count the loads, and
// nothing reads the picture back.
//
// On the last stretch they aim (`aim` in Flights): the map that draws the fire tells them where flames stand just then, and they come in
// along the burning edge and let their water go early enough for it to land there.
//
// Pure functions without a scene. The 2D map and the 3D views use the same ones; airtest.ts checks them in Node.
import { GRID } from '../config';
import { PARAMS } from '../sim/params';
import type { AircraftKind, AircraftView } from '../sim/types';

/** An aircraft on the picture. */
export interface Flight {
  v: AircraftView;
  /** where it is, in cells (whole numbers are the middle of a cell) */
  row: number; col: number;
  /** direction of its nose in radians: 0 east, growing towards the south; tilt forward and to the right */
  yaw: number; pitch: number; bank: number;
  /** metres above the ground, or above the water; and metres by which it is higher than that just now, to keep clear of somebody */
  height: number; over: number;
  /** water on board, 0 to 1, and water that is falling just now, 0 to 1 */
  full: number; falls: number;
  /** it is over the reservoir, taking on water */
  fills: boolean;
  /** out of sight: at its base, or beyond the land that is shown */
  away: boolean;
  /** seconds of its round until its water falls, below 0 since then; Infinity when it brings none */
  due: number;
}

/** What the picture shows of one round, in seconds while the simulation stands still. */
const ROUND = {
  helicopter: { near: 800, slow: 1.5, come: 15, drop: 4.5, go: 13, fill: 4, radius: 0, low: 58, high: 150, dip: 15, circle: 260, speed: 42, side: 90, run: 60 },
  water_plane: { near: 1000, slow: 1, come: 15, drop: 1.1, go: 15, fill: 5, radius: 420, low: 45, high: 240, dip: 0.6, circle: 480, speed: 88, side: 160, run: 160 },
} as const;
/**
 * Everybody has a height of its own on the long way: helicopters in, helicopters back, the plane in, the plane back, and above them
 * those who wait to be let in. Metres by which the way back and the waiting are higher than the way in.
 */
const BACK = 45, WAITS = 190;
/** It leaves the reservoir and comes to it gently: power of the time on the way. */
const GENTLE = 1.35;
/** Metres per second with which a plane passes over the fire, and seconds of its turn behind it. */
const passing = (kind: AircraftKind) => (ROUND[kind].near / ROUND[kind].come) * GENTLE, turning = (kind: AircraftKind) => (Math.PI * ROUND[kind].radius) / passing(kind);
/** Bearings of the open stretches of water along which they fill up: Glenmorgan reservoir is long and narrow, Pykara has its longest clear run here. */
const LAKE_AXIS = { helicopter: (17 * Math.PI) / 180, water_plane: (35 * Math.PI) / 180 };
/** The middle of each one's own stretch, in metres east and south of the place the simulation counts from; placetest.ts checks that it is water. */
const STRETCH = { helicopter: [[100, -130], [25, 70]], water_plane: [[-200, 100]] } as const;

type Pt = { x: number; z: number };
const lerp = (a: number, b: number, k: number) => a + (b - a) * k;
const ease = (a: number, b: number, v: number) => { const k = Math.min(1, Math.max(0, (v - a) / (b - a))); return k * k * (3 - 2 * k); };
const turn = (a: number, b: number) => { const d = b - a; return d - Math.PI * 2 * Math.round(d / (Math.PI * 2)); };
const m = GRID.cellMeters;
/** Metres covered while the water falls, and the share of them at which the middle of it has been let go. */
const runOf = (kind: AircraftKind) => (kind === 'helicopter' ? 34 : passing(kind) * ROUND[kind].drop), MIDDLE = 0.44;
/** What the maps have to know to aim: metres and seconds from the first drop to the middle of a load, how long and wide the strip is that it wets, height above the ground and metres per second along its way. */
export const loadOf = (kind: AircraftKind) => ({ ahead: runOf(kind) * MIDDLE, secs: ROUND[kind].drop * MIDDLE, long: runOf(kind) * 0.74 + 6, wide: kind === 'helicopter' ? 7 : 13, height: ROUND[kind].low, speed: runOf(kind) / ROUND[kind].drop });
/** Metres before the fire from which it flies straight along the burning edge. */
const ALONG = { helicopter: 150, water_plane: 620 };
const at = (cell: [number, number]): Pt => ({ x: cell[1] * m, z: cell[0] * m });
/** A place given in kilometres from the middle of the study area, in metres from the middle of the first cell. */
export const placeOf = (p: { east_km: number; south_km: number }): Pt => ({ x: ((GRID.cols - 1) / 2) * m + p.east_km * 1000, z: ((GRID.rows - 1) / 2) * m + p.south_km * 1000 });
export const lakeOf = (kind: AircraftKind): Pt => placeOf(PARAMS.air[kind].reservoir);
export const baseOf = (kind: AircraftKind): Pt => placeOf(PARAMS.air[kind].base);
/** Where aircraft number i of its kind takes on water. */
export function fillAt(kind: AircraftKind, i: number): Pt { const p = lakeOf(kind), s = STRETCH[kind][i % STRETCH[kind].length]; return { x: p.x + s[0], z: p.z + s[1] }; }
/** Both ends of the stretch over which it does. */
export function fillRun(kind: AircraftKind, lake: Pt): [Pt, Pt] { const r = ROUND[kind].run, e = Math.sin(LAKE_AXIS[kind]) * r, s = -Math.cos(LAKE_AXIS[kind]) * r; return [{ x: lake.x - e, z: lake.z - s }, { x: lake.x + e, z: lake.z + s }]; }

interface Spot extends Pt { height: number; full: number; falls: number; fills: boolean }

/** Seconds of a whole round. */
export const roundOf = (kind: AircraftKind) => { const r = ROUND[kind]; return r.come + r.drop + turning(kind) + r.go + r.fill; };
/** The second of a round at which the water starts to fall. */
export const dropAt = (kind: AircraftKind) => ROUND[kind].come;

/** Where an aircraft is `s` seconds into its round: in from the reservoir, over the fire, back, and a new load. dir: the direction in which it flies over the fire; without one it comes straight from the lake. */
export function round(kind: AircraftKind, lake: Pt, fire: Pt, s: number, dir = NaN): Spot {
  const R = ROUND[kind], D = Math.max(1, Math.hypot(fire.x - lake.x, fire.z - lake.z)), aims = !Number.isNaN(dir);
  const a = { x: (fire.x - lake.x) / D, z: (fire.z - lake.z) / D }, b = { x: -a.z, z: a.x };
  // over the fire: along u, with v to its right
  const u = aims ? { x: Math.cos(dir), z: Math.sin(dir) } : a, v = { x: -u.z, z: u.x };
  // both ends of the stretch on which it takes on water; the way in and the way out keep apart
  const [first, last] = fillRun(kind, lake);
  /** metres still to go when a share x of the time is left: a steady last stretch, and the rest of the way in a hurry */
  const far = (x: number, whole: number) => Math.min(R.near, whole) * x ** R.slow + Math.max(0, whole - R.near) * x ** 14;
  const above = (d: number, whole: number, top: number) => lerp(lerp(R.low, top, ease(0, R.near * 0.9, d)), R.dip, ease(whole - 700, whole, d));
  let t = s;
  if (t < R.come) {
    const w = Math.hypot(fire.x - last.x, fire.z - last.z), d = far(1 - (t / R.come) ** GENTLE, w), k = d / w, lane = R.side * 0.6 * ease(0, 900, d) * (1 - k), height = above(d, w, R.high);
    if (!aims) return { x: lerp(fire.x, last.x, k) + b.x * lane, z: lerp(fire.z, last.z, k) + b.z * lane, height, full: 1, falls: 0, fills: false };
    // a wide curve from the lake that ends along the burning edge
    const n = Math.min(ALONG[kind], w * 0.4), e = { x: fire.x - u.x * n, z: fire.z - u.z * n };
    if (d <= n) return { x: fire.x - u.x * d, z: fire.z - u.z * d, height, full: 1, falls: 0, fills: false };
    const q = (d - n) / (w - n), q2 = q * q, q3 = q2 * q, cx = last.x - e.x, cz = last.z - e.z, M = Math.hypot(cx, cz), h1 = 3 * q2 - 2 * q3, h2 = q3 - 2 * q2 + q, h3 = q3 - q2;
    return { x: e.x + cx * (h1 + h3) - u.x * M * h2, z: e.z + cz * (h1 + h3) - u.z * M * h2, height, full: 1, falls: 0, fills: false };
  }
  t -= R.come;
  const run = runOf(kind);
  if (t < R.drop) {
    const k = t / R.drop, out = ease(0.06, 0.86, k);
    return { x: fire.x + u.x * run * k, z: fire.z + u.z * run * k, height: R.low, full: 1 - out, falls: ease(0.02, 0.12, k) * (1 - ease(0.72, 0.9, k)), fills: false };
  }
  t -= R.drop;
  const end = { x: fire.x + u.x * run, z: fire.z + u.z * run }, bend = turning(kind);
  // a plane cannot stop: it turns, climbing, until it heads for its lake; half a circle if it came straight from there. The way is always as long
  const round2 = aims ? turn(dir, Math.atan2(first.z - end.z, first.x - end.x)) : -Math.PI, side = round2 < 0 ? -1 : 1, arc = Math.max(0.3, Math.abs(round2)), wide = R.radius ? (R.radius * Math.PI) / arc : 0;
  const curve = (q2: number): Pt => ({ x: end.x + side * v.x * wide * (1 - Math.cos(q2)) + u.x * wide * Math.sin(q2), z: end.z + side * v.z * wide * (1 - Math.cos(q2)) + u.z * wide * Math.sin(q2) });
  if (t < bend) return { ...curve((t / bend) * arc), height: lerp(R.low, R.high + BACK, ease(0, 1, t / bend)), full: 0, falls: 0, fills: false };
  t -= bend;
  if (t < R.go) {
    const from = curve(arc), w = Math.hypot(from.x - first.x, from.z - first.z), d = far(1 - (1 - t / R.go) ** GENTLE, w), k = d / w, top = R.high + BACK, h = above(d, w, top), lane = R.radius ? 0 : R.side * 0.6 * ease(0, 900, d) * (1 - k);
    return { x: lerp(from.x, first.x, k) - b.x * lane, z: lerp(from.z, first.z, k) - b.z * lane, height: R.radius ? Math.max(h, lerp(top, R.dip, ease(w - 700, w, d))) : h, full: 0, falls: 0, fills: false };
  }
  t -= R.go;
  const k = Math.min(1, t / R.fill);
  return { x: lerp(first.x, last.x, k), z: lerp(first.z, last.z, k), height: R.dip, full: ease(0.15, 0.85, k), falls: 0, fills: true };
}

type Way = 'round' | 'circle' | 'home' | 'shore' | 'away';
const WAY: Record<AircraftView['phase'], Way> = { base: 'away', home: 'away', preparing: 'away', inbound: 'circle', working: 'round', watching: 'circle', waiting: 'shore', refuel: 'shore', leaving: 'home' };
interface State {
  way: Way; s: number; fire: Pt;
  /** where it was when it took this way, and what is left of the difference to it */
  from: Pt & { height: number }; off: Pt & { height: number };
  x: number; z: number; height: number; yaw: number; pitch: number; bank: number; full: number; falls: number; fills: boolean;
  /** metres before the fire around which it circles: on its way in it keeps off */
  back: number;
  /** seconds it still has to wait for the others, seconds until it looks again, and seconds for which it has waited */
  hold: number; look: number; idle: number;
  /** somebody wants to look at it: it cuts its next long way short */
  asked: boolean;
  /** direction in which it flies over the fire (NaN: straight on from the lake), what it aims at, seconds until it looks again, and that there is nothing to put out: it keeps its water */
  dir: number; goal: Release | null; looks: number; dry: boolean;
  /** seconds until the last of its water has reached the ground */
  wets: number;
  /** metres by which it flies higher to keep clear of somebody */
  lift: number;
}
/** How an aircraft looks for flames: anew, for a new load or at another fire; all round, while there is time; or only near what it aims at, on its last stretch. */
export type Look = 'new' | 'round' | 'near';
/** Seconds of a round before its water falls from which on it only corrects its aim. */
const LATE = 9;
/** Where an aircraft begins to let its water go, and the direction in which it flies then. */
export interface Release { x: number; z: number; yaw: number }
/** Seconds of a round before its water falls at which it begins to aim, and how often it looks again. */
const AIMS = 12.5, LOOKS = 0.3;
/** How quickly it follows its aim, per second, and the most metres per second it moves sideways for that: further away, and at the end. */
const FOLLOWS = 1.4, SLIDES = [38, 20];
/** How fast it closes up to its way while it aims, per second. */
const CLOSES = 0.95;
/** Metres from the fire within which an aircraft is seen there. */
const IN_SIGHT = 900;
/** Metres before the fire at which they circle until they are let in. */
const OFF = 700;
/** Metres that aircraft keep between them, and the steps in seconds in which they look ahead for that. */
const CLEAR = 55, AHEAD = 0.125;
/** What they aim at may bring two of them together after all: then one flies so many metres above the other, bucket and line included, if they would come nearer than this. */
const ABOVE = 62, NEARER = [50, 110];
/** Seconds of a round for which one that circles waits for a free way before it goes in all the same: the fire is what they are there for, and one flies over the other. */
const PATIENT = 5;
/** The next seconds of a round in which they look for that. */
const SOON = [0, 0.7, 1.4, 2.1, 2.8, 3.5, 4.2, 5];
/** How fast it closes up to its way after a change of plan, per second; from far away in metres per second, and a little more for every metre. */
const CATCH = 0.55, CRUISE = 95, MORE = 0.09;
/** Metres by which a new target may be away from the place round which it circles for it to go in from there. */
const MOVED = 300, NEARBY = 200;
/** Metres between what an aircraft aims at and the place that the simulation names from which on that is another fire. */
const ELSEWHERE = 1000;
/** Metres from the fire at which an aircraft that has been called comes into the picture, no bigger than a dot. */
const COMES = 3200;
/** Seconds of a round that water needs from an aircraft to the ground, and metres a second for what it flies higher. */
const DOWN = 2.7, FALLS = 17;
/** Seconds of a round after which the water that fell first has reached the ground, most of the load with it. */
const LANDED = 6;
/** The second of its round at which a circling aircraft goes in: it is as far from the fire then as when it circles. */
const enter = (kind: AircraftKind) => ROUND[kind].come * 0.6;

export class Flights {
  private all = new Map<string, State>();
  /** of two that would meet (the first one's name before the second one's): the second one goes over the first, or the other way round */
  private over = new Map<string, boolean>();
  private views: readonly AircraftView[] = [];
  private minute = NaN; private told = 0; private pace = 0; private left = 0; private rate = 1;
  /** seconds flown so far: whoever circles goes by this clock, so that two of them stay on opposite sides */
  private clock = 0;
  /** seconds of a round since water first fell on the picture; below 0: none has */
  private poured = -1;
  /** no movement on the picture (the visitor's system asks for that) */
  still = false;
  /**
   * Where an aircraft lets its water go so that it lands on flames. The map that draws the fire sets this, because only the map knows where
   * flames stand on its picture at that moment. near: the place the simulation names (metres from the middle of the first cell); secs:
   * real seconds until then; dir: the direction in which it flies; over: metres by which it flies higher than usual. null: nothing burns there any more, and
   * it keeps its water. Without this the water falls over the middle of the cell the simulation names. (three/aim.ts has the answer.)
   */
  aim: ((v: AircraftView, near: { x: number; z: number }, secs: number, dir: number, look: Look, over: number) => Release | null) | null = null;

  /** What the simulation says at a minute. Aircraft fly on from where they are on the picture; after a jump in time they are there at once. now: seconds. */
  set(views: readonly AircraftView[], minute: number, now: number) {
    const gone = minute - this.minute, secs = Math.min(2.4, Math.max(0.05, now - this.told));
    this.views = views;
    if (!(gone >= 0) || gone > 25) { this.all.clear(); this.over.clear(); this.pace = 0; this.rate = 1; this.poured = -1; } else if (gone > 0) { this.pace = gone / secs; this.left = secs * 1.6; }
    if (gone !== 0) this.told = now;
    this.minute = minute;
    for (const id of this.all.keys()) if (!views.some((v) => v.id === id)) this.all.delete(id);
  }

  /**
   * The minute that the picture must not pass yet. `first` is the one at which the first water lands in the simulation. On the picture
   * the aircraft may still be on its way in then, and ground that is wet before any water has fallen on it looks wrong. So the picture
   * waits for it, for four and a half steps of the run at most.
   */
  until(first: number): number {
    const waits = this.poured < LANDED && !this.still && this.minute - first <= 45 && this.views.some((v) => v.phase === 'inbound' || v.phase === 'working' || this.all.get(v.id)?.way === 'round');
    return waits ? first - 0.1 : Infinity;
  }

  /**
   * Somebody wants to look at this aircraft (the Aircraft button). If it is far out on its way, or as soon as it is, its round is cut
   * short and it comes in. Rounds are only there to be looked at, so nothing that is counted changes. Returns the place to look at:
   * where its water goes next on the picture, which can be the place before the one the simulation names.
   */
  bring(id: string): Pt | null {
    const q = this.all.get(id), v = this.views.find((x) => x.id === id);
    if (!q || !v) return null;
    q.asked = true;
    return v.target && Math.hypot(q.x - q.fire.x, q.z - q.fire.z) > IN_SIGHT ? at(v.target) : q.fire;
  }

  /**
   * Seconds aircraft number i has to wait before it goes on from second s of a round to `fire`, so that it meets nobody on its way
   * there and back. The others fly on as they do; whoever is filling up waits for this one, unless it is ready earlier. left: seconds
   * until this one has filled up, if it is doing that. from: where it is now, if it starts from somewhere else than its round does.
   */
  private wait(v: AircraftView, i: number, fire: Pt, s: number, left = -1, from?: Pt & { height: number }): number {
    const lake = fillAt(v.kind, i), whole = roundOf(v.kind), others: Spot[][] = [], mine: Spot[] = [];
    const shifted = (p: Spot, off: Pt & { height: number }, t: number) => { const k = Math.exp(-CATCH * t); p.x += off.x * k; p.z += off.z * k; p.height += off.height * k; return p; };
    this.views.forEach((o, n) => {
      const p = this.all.get(o.id);
      if (n === i || p?.way !== 'round') return;
      const all = roundOf(o.kind), fills = all - p.s <= ROUND[o.kind].fill, rest = all - p.s + (fills ? p.hold : 0);
      if (fills && !(rest < left || (rest === left && n < i))) return;
      const lake2 = fillAt(o.kind, n), next = o.target ? at(o.target) : p.fire, way: Spot[] = [];
      if (fills) for (let t = 0; t < rest + all; t += AHEAD) way.push(round(o.kind, lake2, next, Math.max(0, t - rest))); else for (let t = 0; t < rest; t += AHEAD) way.push(shifted(round(o.kind, lake2, p.fire, p.s + t, p.dir), p.off, t));
      others.push(way);
    });
    if (!others.length) return 0;
    const g = this.all.get(v.id)?.goal, to = g ?? fire, yaw = g ? g.yaw : NaN, p0 = round(v.kind, lake, to, s, yaw), off = from ? { x: from.x - p0.x, z: from.z - p0.z, height: from.height - p0.height } : { x: 0, z: 0, height: 0 };
    for (let t = 0; s + t < whole; t += AHEAD) mine.push(shifted(round(v.kind, lake, to, s + t, yaw), off, t));
    const meets = (k: number) => others.some((w) => mine.some((a, j) => { const b = w[j + k]; return b !== undefined && Math.abs(a.height - b.height) < CLEAR && Math.hypot(a.x - b.x, a.z - b.z, a.height - b.height) < CLEAR; }));
    let more = 0;
    while (more < 30 && meets(Math.round((Math.max(0, left) + more) / AHEAD))) more += AHEAD * 4;
    return more;
  }
  /** The same, looked up a few times a second, and once more at the moment in which it goes in from its circle. */
  private holds(v: AircraftView, i: number, q: State, ds: number, fire: Pt, s: number, left = -1): number {
    q.look -= ds;
    q.hold = Math.max(0, q.hold - ds);
    if (q.look <= 0 || (left < 0 && q.hold === 0)) { q.hold = this.wait(v, i, fire, s, left, left < 0 ? q : undefined); q.look = 0.3; }
    if (left < 0 && this.aim) { q.hold = Math.min(q.hold, Math.max(0, PATIENT - q.idle)); q.idle += ds; }
    return q.hold;
  }

  /** Cuts short the round of an aircraft that is far out, for somebody who waits for it at the fire. */
  private shorten(v: AircraftView, i: number, q: State, lake: Pt) {
    const R = ROUND[v.kind], whole = roundOf(v.kind), left = (s: number) => (R.come - s + whole) % whole, fire = v.target ? at(v.target) : q.fire;
    if (Math.hypot(q.x - q.fire.x, q.z - q.fire.z) < IN_SIGHT) return; // it is there now: after its next drop
    q.asked = false;
    const s = (R.come * 0.3 - this.wait(v, i, fire, R.come * 0.3) + whole) % whole, p = round(v.kind, lake, fire, s);
    if (left(s) > left(q.s) - 1 || Math.hypot(p.x - fire.x, p.z - fire.z) < IN_SIGHT) return; // it is coming already
    Object.assign(q, p, { s, fire, dir: NaN, goal: null, looks: 0, dry: false, look: 0, off: { x: 0, z: 0, height: 0 }, yaw: Math.atan2(fire.z - lake.z, fire.x - lake.x), pitch: 0, bank: 0 });
  }

  /** Water is in the air: the fire should not run away under it. */
  get pours() { for (const q of this.all.values()) if (q.wets > 0) return true; return false; }
  /** Seconds of a round that pass in one second: one while the simulation stands still, up to three or so while it plays. More would be a blur. */
  get speed() { return this.rate; }

  /** Moves everybody on by dt seconds. */
  step(dt: number): Flight[] {
    this.left -= dt;
    if (this.left <= 0) this.pace = 0; // no new step for a while: the run is paused
    this.rate += (1 + 0.25 * Math.sqrt(this.pace) - this.rate) * (1 - Math.exp(-dt * 6));
    const ds = this.still ? 0 : Math.min(dt, 0.1) * this.rate;
    this.clock += ds;
    const list = this.views.map((v, i) => this.fly(v, i, ds));
    if (ds > 0) this.part(list, ds);
    if (this.poured >= 0) this.poured += ds; else if (list.some((f) => f.falls > 0.3)) this.poured = 0;
    return list;
  }

  /** Nobody flies through anybody: one of two that would meet goes over the other in good time, and stays there until they have passed. */
  private part(list: Flight[], ds: number) {
    if (list.length < 2) return;
    const Q = list.map((f) => this.all.get(f.v.id)!), want = list.map(() => 0);
    // the way each of them is going to fly
    const ways = list.map((f, i) => {
      const q = Q[i], R = ROUND[f.v.kind], lake = fillAt(f.v.kind, i), pull = q.goal && q.way === 'round' && q.s < R.come ? CLOSES : CATCH;
      if (f.away || f.height < 25) return null;
      return SOON.map((t) => { const p = this.spot(f.v, i, { ...q, s: q.way === 'round' ? Math.min(q.s + t, roundOf(f.v.kind) - 0.01) : q.s + t }, lake, t), k = Math.exp(-pull * t); return { x: p.x + q.off.x * k, z: p.z + q.off.z * k, height: p.height + q.off.height * k }; });
    });
    const pours = (f: Flight) => f.due < 2.5 && f.due > -ROUND[f.v.kind].drop;
    for (let i = 0; i < list.length; i++) for (let j = 0; j < i; j++) {
      const a = ways[i], b = ways[j], key = `${list[j].v.id} ${list[i].v.id}`;
      let near = Infinity, gap = 0;
      if (a && b) a.forEach((p, k) => { const d = Math.hypot(p.x - b[k].x, p.z - b[k].z); if (d < near) { near = d; gap = p.height - b[k].height; } });
      if (near > NEARER[1]) { this.over.delete(key); continue; }
      // whoever is higher anyway goes up, else whoever has not to let its water go just then, else the later one
      let up = this.over.get(key);
      if (up === undefined) this.over.set(key, (up = Math.abs(gap) > 15 ? gap > 0 : pours(list[i]) !== pours(list[j]) ? pours(list[j]) : true));
      const [m, n, M, N] = up ? [i, j, a!, b!] : [j, i, b!, a!];
      M.forEach((p, k) => { want[m] = Math.max(want[m], (ABOVE - (p.height - N[k].height - Q[n].lift)) * (1 - ease(NEARER[0], NEARER[1], Math.hypot(p.x - N[k].x, p.z - N[k].z)))); });
    }
    list.forEach((f, i) => { const q = Q[i]; q.lift += (want[i] - q.lift) * (1 - Math.exp(-ds * (want[i] > q.lift ? 3.4 : 0.7))); f.over = q.lift; });
  }

  private fly(v: AircraftView, i: number, ds: number): Flight {
    const R = ROUND[v.kind], lake = fillAt(v.kind, i), fire = v.target ? at(v.target) : null;
    let q = this.all.get(v.id), way = WAY[v.phase];
    const fresh = !q;
    if (!q) {
      // the second helicopter flies half a round behind the first one
      const start = v.kind === 'helicopter' ? ((i % 2) * roundOf(v.kind)) / 2 : roundOf(v.kind) * 0.8, x = v.col * m, z = v.row * m + this.aside(v, i);
      q = { way: 'away', s: start, fire: fire ?? { x, z }, from: { x, z, height: 0 }, off: { x: 0, z: 0, height: 0 }, x, z, height: 0, yaw: 0, pitch: 0, bank: 0, full: 0, falls: 0, fills: false, back: 0, hold: 0, look: 0, idle: 0, asked: false, dir: NaN, goal: null, looks: 0, dry: false, wets: 0, lift: 0 };
      this.all.set(v.id, q);
    }
    const back = v.phase === 'inbound' ? OFF : 0, early = v.kind === 'helicopter' ? 0.5 + (i % 2) * 3.5 : 3; // early: with reduced motion each one stands still a little further from the fire
    // whoever is on the way in with a load, or drops it, finishes that first
    if (way !== 'round' && way !== 'away' && q.way === 'round' && !this.still && q.s > 3.2 && q.s < R.come + R.drop + 0.8) way = 'round';
    // it comes all the way first, also to a new fire somewhere else, and goes on circling until its place is free
    const to = this.aim && q.goal ? q.goal : fire; // it circles round the place it aims at
    if (way === 'round' && q.way === 'circle' && !this.still && (Math.hypot(q.off.x, q.off.z) > 220 || (to && Math.hypot(q.fire.x - to.x, q.fire.z - to.z) > (to === fire ? MOVED : NEARBY)))) way = 'circle';
    if (way === 'round' && q.way === 'circle' && !this.still && this.holds(v, i, q, ds, fire ?? q.fire, enter(v.kind)) > 0) way = 'circle';
    if (q.way !== way) {
      const was = q.way;
      if (way === 'round') {
        q.dir = NaN; q.dry = false; q.idle = 0;
        // it goes in: where does it burn right now, seen from here?
        q.goal = was === 'circle' && this.aim && !this.still ? this.aim(v, fire ?? q.fire, (R.come - enter(v.kind)) / this.rate, Math.atan2(q.fire.z - q.z, q.fire.x - q.x), q.goal ? 'near' : 'new', q.lift) : null;
        if (q.goal) q.dir = q.goal.yaw;
      }
      q.looks = LOOKS;
      const D = fire ? Math.hypot(lake.x - fire.x, lake.z - fire.z) : 0, out = fire && D > COMES ? COMES / D : 1;
      q.from = was === 'away' && way === 'circle' ? { x: fire ? fire.x + (lake.x - fire.x) * out : lake.x, z: fire ? fire.z + (lake.z - fire.z) * out : lake.z, height: R.high + WAITS } : { x: q.x, z: q.z, height: q.height };
      q.way = way;
      if (fire) q.fire = way === 'round' && q.goal ? { x: q.goal.x, z: q.goal.z } : fire;
      // from the shore it starts with a new load; called back before it has got far, it flies there for one as after any drop, the second one behind the first
      const near = Math.hypot(q.x - q.fire.x, q.z - q.fire.z) < 3000;
      if (way !== 'round') { q.s = fresh && way === 'shore' ? HOME : 0; q.back = back; } else if (!fresh) q.s = was === 'circle' ? enter(v.kind) : near ? R.come + R.drop + turning(v.kind) + (i % 2) * 3.2 : roundOf(v.kind) - R.fill;
      q.look = 0;
      const p = this.spot(v, i, q, lake);
      // two that are called together come beside each other from the start, each on the side on which it will circle
      if (was === 'away' && way === 'circle' && fire && D > 1) {
        const e = -(fire.z - lake.z) / D, s = (fire.x - lake.x) / D, side = (p.x - fire.x) * e + (p.z - fire.z) * s >= 0 ? 90 : -90;
        q.from.x += e * side; q.from.z += s * side; q.from.height += i * 25;
      }
      q.off = fresh ? { x: 0, z: 0, height: 0 } : { x: q.from.x - p.x, z: q.from.z - p.z, height: q.from.height - p.height };
    }
    if (way !== 'round') { q.s += ds; if (way !== 'circle') q.asked = false; } else {
      const whole = roundOf(v.kind);
      if (q.asked && !this.still) this.shorten(v, i, q, lake);
      // it takes its time to fill up when somebody else is due at the fire
      const left = whole - q.s;
      q.s += left <= R.fill && ds > 0 ? (ds * left) / (left + this.holds(v, i, q, ds, fire ?? q.fire, 0, left)) : ds;
      // a new target counts from the next load on; the first one at once
      if (fire && (q.s >= whole || fresh || this.still)) { q.fire = fire; q.dir = NaN; q.goal = null; q.looks = 0; q.dry = false; }
      q.s %= whole;
      if (this.still) q.s = dropAt(v.kind) - early; else if (this.aim) this.steer(v, i, q, lake, fire ?? q.fire, ds);
    }
    // whoever waits for its turn looks for its place already
    if (way === 'circle' && this.aim && !this.still && fire) {
      q.looks -= ds;
      // (called to another fire, it begins anew)
      const anew = !q.goal || Math.hypot(q.goal.x - fire.x, q.goal.z - fire.z) > ELSEWHERE;
      if (q.looks <= 0) { q.looks = LOOKS * 2; q.goal = this.aim(v, fire, (q.hold + R.come - enter(v.kind)) / this.rate, Math.atan2(q.fire.z - q.z, q.fire.x - q.x), anew ? 'new' : 'round', 0); }
    }
    if (way === 'circle') { const k = 1 - Math.exp(-ds * 0.5), to = (this.aim ? q.goal : null) ?? fire ?? q.fire; q.fire = { x: lerp(q.fire.x, to.x, k), z: lerp(q.fire.z, to.z, k) }; q.back = lerp(q.back, back, k); }
    // a quick run leaves no time for a slow approach
    const gap = Math.hypot(q.off.x, q.off.z), aims = way === 'round' && !!q.goal && q.s < R.come, pull = Math.min(aims ? CLOSES : CATCH, (CRUISE / Math.max(1, gap) + MORE) * Math.min(4, Math.max(aims ? 1.5 : 1, this.pace / 6)));
    const p = this.spot(v, i, q, lake), keep = Math.exp(-ds * pull), x0 = q.x, z0 = q.z, h0 = q.height;
    q.off = { x: q.off.x * keep, z: q.off.z * keep, height: q.off.height * keep };
    q.x = p.x + q.off.x; q.z = p.z + q.off.z; q.height = Math.max(0, p.height + q.off.height);
    q.full = p.full; q.falls = q.dry ? 0 : p.falls; q.fills = p.fills;
    q.wets = q.falls > 0.05 ? DOWN + q.lift / FALLS : Math.max(0, q.wets - ds);
    // the nose follows the way; a hovering helicopter keeps its own direction
    const dx = q.x - x0, dz = q.z - z0, far = Math.hypot(dx, dz), going = fresh || ds <= 0 ? 0 : far / ds, before = q.yaw;
    if (fresh) q.yaw = Math.atan2(q.fire.z - lake.z, q.fire.x - lake.x); else if (going > 6) q.yaw += turn(q.yaw, Math.atan2(dz, dx)) * (1 - Math.exp(-ds * (v.kind === 'helicopter' ? 1.8 : 5)));
    const rate = ds > 0 ? turn(before, q.yaw) / ds : 0, soft = 1 - Math.exp(-ds * 2.2), climb = ds > 0 && !fresh ? (q.height - h0) / ds : 0;
    q.bank += (Math.max(-0.6, Math.min(0.6, rate * (v.kind === 'helicopter' ? 0.8 : 2.2))) - q.bank) * soft;
    q.pitch += ((v.kind === 'helicopter' ? Math.min(0.2, going / 420) : -Math.max(-0.16, Math.min(0.16, climb / 90))) - q.pitch) * soft;
    return { v, row: q.z / m, col: q.x / m, yaw: q.yaw, pitch: q.pitch, bank: q.bank, height: q.height, over: q.lift, full: q.full, falls: this.still ? 0 : q.falls, fills: q.fills, away: way === 'away' || (way === 'home' && q.s > HOME), due: this.due(v, q) };
  }

  /**
   * On its last stretch: turns towards the burning edge and moves its drop to where flames stand. near: the place the simulation names.
   * What is left of a detour (q.off) at the moment of the drop is counted in.
   */
  private steer(v: AircraftView, i: number, q: State, lake: Pt, near: Pt, ds: number) {
    const R = ROUND[v.kind], left = R.come - q.s, heli = v.kind === 'helicopter';
    if (left > AIMS || left < (heli ? -R.drop * 0.6 : 0)) return;
    q.looks -= ds;
    if (q.looks <= 0) {
      q.looks = LOOKS;
      // what it has begun here it finishes here; to another fire it brings the next load
      if (q.goal && Math.hypot(q.goal.x - near.x, q.goal.z - near.z) > ELSEWHERE) near = q.goal;
      const g = this.aim!(v, near, Math.max(0, left) / this.rate, Number.isNaN(q.dir) ? q.goal?.yaw ?? Math.atan2(q.fire.z - lake.z, q.fire.x - lake.x) : q.dir, !q.goal ? 'new' : left > LATE ? 'round' : 'near', q.lift);
      if (g) {
        q.dry = false;
        if (Number.isNaN(q.dir) || (left > 4 && Math.hypot(g.x - q.fire.x, g.z - q.fire.z) > 45)) {
          // the whole way moves over to the new place and bends towards the edge there: nobody jumps, the difference is closed on the way
          const p = this.spot(v, i, q, lake);
          q.dir = g.yaw; q.fire = { x: g.x, z: g.z };
          const r = this.spot(v, i, q, lake);
          q.off = { x: q.off.x + p.x - r.x, z: q.off.z + p.z - r.z, height: q.off.height + p.height - r.height };
        }
        q.goal = g;
      } else if (left < 4 && left > 0) q.dry = true;
    }
    const g = q.goal;
    if (!g || q.dry || (!heli && left < 0.7)) return; // a plane flies straight on in the end
    const rest = Math.exp(-CLOSES * Math.max(0, left)), dx = g.x - q.off.x * rest - q.fire.x, dz = g.z - q.off.z * rest - q.fire.z, far = Math.hypot(dx, dz), go = Math.min(far * (1 - Math.exp(-ds * FOLLOWS)), (left > 3 ? SLIDES[0] : SLIDES[1]) * ds);
    if (far > 1e-6) q.fire = { x: q.fire.x + (dx / far) * go, z: q.fire.z + (dz / far) * go };
    // the further away it is, the more slowly the whole way may turn
    const away = Math.hypot(q.x - q.fire.x, q.z - q.fire.z), most = Math.min(0.6, SLIDES[0] / Math.max(40, away)) * ds;
    q.dir += Math.max(-most, Math.min(most, turn(q.dir, g.yaw) * (1 - Math.exp(-ds * FOLLOWS))));
  }

  private due(v: AircraftView, q: State): number {
    const R = ROUND[v.kind], whole = roundOf(v.kind);
    // with the way it still has to come (the time to close a gap at the speed given above)
    const to = v.target && at(v.target), far = to ? Math.hypot(q.fire.x - to.x, q.fire.z - to.z) : 0;
    if (q.way === 'circle') return v.phase === 'working' ? q.hold + R.come - enter(v.kind) + (far > MOVED ? Math.log(far / MOVED) * 2 : 0) + Math.max(0, Math.log((CRUISE + MORE * Math.hypot(q.off.x, q.off.z)) / (CRUISE + MORE * 220)) / MORE) : Infinity;
    if (q.dry && q.way === 'round' && q.s < R.come) return Infinity; // it brings water, but there is nothing to put out
    return q.way !== 'round' ? Infinity : whole - q.s <= R.fill ? whole - q.s + q.hold + R.come : R.come - q.s;
  }

  /** Metres by which two helicopters stand and leave beside each other. */
  private aside(v: AircraftView, i: number) { return v.kind === 'helicopter' ? (i % 2 ? 130 : -130) : 0; }

  /** Where its way leads now, or `later` seconds of its round from now (q.s has to be that of then). */
  private spot(v: AircraftView, i: number, q: State, lake: Pt, later = 0): Spot {
    const R = ROUND[v.kind], second = v.kind === 'helicopter' && i % 2 === 1; // two helicopters keep to different sides
    if (q.way === 'round') return round(v.kind, lake, q.fire, q.s, q.dir);
    if (q.way === 'circle') {
      // over the fire, or a little before it on the way in
      const D = Math.max(1, Math.hypot(q.fire.x - lake.x, q.fire.z - lake.z)), w = ((this.clock + later) * R.speed) / R.circle + (v.kind === 'helicopter' ? (second ? Math.PI : 0) : 2);
      return { x: q.fire.x - ((q.fire.x - lake.x) / D) * q.back + Math.cos(w) * R.circle, z: q.fire.z - ((q.fire.z - lake.z) / D) * q.back + Math.sin(w) * R.circle, height: R.high + (WAITS * q.back) / OFF, full: 1, falls: 0, fills: false };
    }
    const home = q.way === 'shore' ? lakeOf(v.kind) : baseOf(v.kind), to = { x: home.x, z: home.z + this.aside(v, i) }, k = q.way === 'away' ? 1 : Math.min(1, q.s / HOME) ** 4, land = ease(0.82, 1, k);
    return { x: lerp(q.from.x, to.x, k), z: lerp(q.from.z, to.z, k), height: lerp(lerp(q.from.height, R.high, ease(0, 0.1, k)), 0, land), full: 0, falls: 0, fills: false };
  }
}
/** Seconds in which an aircraft leaves for its base or for the shore of its reservoir. */
const HOME = 15;
