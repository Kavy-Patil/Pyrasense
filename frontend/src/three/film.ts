// The film camera of a run. It flies to the fire as it starts and goes on filming by itself: round the fire, low along its edge, the
// crews at work, animals that flee, and along with each aircraft that brings water. Every picture moves, and it moves on before it
// gets dull. It also says how fast the run should play: quickly while nothing happens, slowly when there is something to see.
//
// A class without a scene. landscape.ts tells it what there is and lends it the camera; placetest.ts checks it in Node. It only looks:
// nothing in the simulation reads it.
import { burningSpots } from '../components/maps/spots';
import { PARAMS } from '../sim/params';
import type { AircraftKind, Frame, Ignition } from '../sim/types';
import type { Flight } from './flights';

/** Metres: x to the east, z to the south, y above the sea. The point it looks at, how far away it is, and from where (render/orbit.ts). */
export interface FilmView { x: number; y: number; z: number; dist: number; yaw: number; pitch: number }

export interface FilmFire { x: number; z: number; /** metres from its middle to its edge */ r: number; /** somebody has reported it */ known: boolean }
export interface FilmAircraft {
  id: string; name: string; kind: AircraftKind; litres: number;
  x: number; y: number; z: number;
  /** direction of its nose: 0 east, growing towards the south */
  heading: number;
  /** seconds of its round until its water falls, below 0 since then; Infinity when it is not on its way to a fire with water */
  due: number;
  works: boolean;
  /** it is coming for the first time and can be seen already; and it is close enough for the camera to meet it */
  arrives: boolean; close: boolean;
}
/** works: it builds a line; holds: it stands at a finished one. */
export interface FilmUnit { id: string; name: string; x: number; z: number; works: boolean; holds: boolean }
/** stirs: something has driven it away or keeps it from resting. */
export interface FilmHerd { id: string; text: string; x: number; z: number; spread: number; flees: boolean; stirs: boolean }

/** What there is to film. */
export interface FilmScene {
  /** minute of the run on the picture */
  minute: number; over: boolean;
  /** where fires start, when (minutes), and that time in words; empty when the viewer does not want to know */
  starts: readonly { x: number; z: number; at: number; clock: string }[];
  fires: readonly FilmFire[];
  /** burning places with ground beside them that the fire has not taken; wet: water has just put them out */
  edge: readonly { x: number; z: number; wet?: boolean }[];
  /** hectares the fire has taken so far */
  area: number;
  units: readonly FilmUnit[]; herds: readonly FilmHerd[]; aircraft: readonly FilmAircraft[];
  /** aircraft have been called and are not there yet; and the run is past its first water already, which on the picture has not fallen yet */
  called: boolean; late: boolean;
  /** metres per second towards the east and the south */
  wind: { x: number; z: number };
  /** middle of the study area */
  middle: { x: number; z: number };
  ground: (x: number, z: number) => number;
  /** few trees stand there: the ground can be seen from the air */
  open: (x: number, z: number) => boolean;
  /** from where a camera `dist` away sees something on the ground between the trees, near the direction `want` and while it turns by `turn`; null: from nowhere */
  from: (x: number, z: number, dist: number, half: number, want: number, turn: number) => { yaw: number; pitch: number } | null;
  /** how much further away the camera must stand so that things fit into the part of the picture that no panel covers */
  wide: number;
  /** seconds of an aircraft's round that pass in one second */
  pace: number;
}

/** A moment of a run, as the maps have it. Places come from the map: it may let things glide between two steps. */
export interface Moment {
  frame: Frame;
  /** minute on the picture, whether the run is over, and whether the viewer wants to know what the system does not know */
  minute: number; over: boolean; truth: boolean;
  ignitions: readonly Ignition[]; startUtc: string;
  arrival: ArrayLike<number>; stay: ArrayLike<number>; wet: ArrayLike<number> | null | undefined;
  rows: number; cols: number; cell: number;
  /** a cell in metres on the map */
  at: (row: number, col: number) => { x: number; z: number };
  /** where a unit or a group of animals is on the picture, if not at its cell */
  moved?: (id: string) => { x: number; z: number } | undefined;
  /** half the width of a group of animals; and whether the ground at a place can be seen from the air */
  spread: (herd: string) => number; open: (x: number, z: number) => boolean; from: FilmScene['from'];
  /** aircraft on the picture, with their place in metres */
  sky: readonly { f: Flight; x: number; y: number; z: number }[]; pace: number; late?: boolean;
  wide: number; ground: (x: number, z: number) => number;
}

export type ShotKind = 'fire' | 'edge' | 'crew' | 'herd' | 'air' | 'end' | 'land';
interface Shot {
  kind: ShotKind; id: string;
  /** seconds it lasts */
  long: number;
  /** direction it starts with, and how it turns (radians per second) */
  yaw: number; turn: number;
  x: number; z: number; r: number;
  /** a side view of an aircraft from its left (-1) or its right (1) */
  side: number;
  /** a fire that has not started yet: when it will; and the second of the film at which the shot has shown enough of it */
  from?: { at: number; clock: string }; until?: number;
  wet?: boolean;
  /** tilt and distance of a view that was looked for between the trees; and which part of a group of animals it shows, metres from its middle */
  tilt?: number; far?: number; dx?: number; dz?: number;
}

const clamp = (v: number, a: number, b: number) => (v < a ? a : v > b ? b : v);
const lerp = (a: number, b: number, k: number) => a + (b - a) * k;
const ease = (a: number, b: number, v: number) => { const k = clamp((v - a) / (b - a), 0, 1); return k * k * (3 - 2 * k); };
const wrap = (a: number) => a - Math.PI * 2 * Math.round(a / (Math.PI * 2));
const smooth = (k: number, dt: number) => 1 - Math.exp(-k * dt);
const ha = (n: number) => `${Math.round(n)} ha`;
/** Places at which the fire still has somewhere to go: with two or fewer there is little to look at. */
const burns = (s: FilmScene) => s.edge.reduce((n, q) => n + (q.wet ? 0 : 1), 0);

/** What a group of animals does, for the caption. */
const HERD_WORDS: Record<Frame['herds'][number]['state'], string> = { normal: 'normal', fleeing: 'fleeing', displaced: 'displaced', disturbed: 'disturbed by people', aggregated: 'gathered' };
/** Seconds of a round after which an aircraft is no longer filmed, counted from the moment its water starts to fall. */
const AFTER: Record<AircraftKind, number> = { helicopter: 5.6, water_plane: 5 };
/** Seconds between two flights: they are filmed in pairs, one right after the other when they come like that, and then there is time for the fire and the crews; and before a kind of aircraft that has not been on the picture yet. */
const GAP = [12, 0], NEW = 2.5;
/** The fastest the camera turns with an aircraft, radians per second. */
const TURN = 0.8;
/** Metres to a crew, and how far the camera turns round it, radians. */
const CREW = 60, ROUND = 0.3;
/** Metres to a group of animals, by half its width. */
const HERD = (r: number) => Math.max(56, 18 + r * 2.4);
/** Milliseconds in which one step of the run plays at normal speed, by what is on the picture. */
export const BEAT = { wait: 700, calm: 420, lapse: 620, work: 1250, near: 1400, air: 1900, come: 2900 };
/** From where it looks at a fire, one picture after the other: radians beside the way the wind blows, so that the smoke drifts off. */
const SIDES = [0.35, -0.75, 0.95, -0.25];

export class Film {
  view: FilmView = { x: 0, y: 0, z: 0, dist: 5000, yaw: 0.25, pitch: 0.7 };
  /** what is on the picture, in words */
  caption = '';
  /** milliseconds one step of the run should take at normal speed */
  beat: number = BEAT.wait;
  /** an aircraft that should come in now, because the camera has time for it */
  calls: string | null = null;

  private shot: Shot | null = null;
  private t = 0; private clock = 0; private flown = -Infinity; private asked = -Infinity; private burnt = false;
  private seen = new Map<string, number>();
  private count = { fire: 0, edge: 0 };
  /** places at which crews have been on the picture */
  private posts: { x: number; z: number }[] = [];
  private heading = 0; private flights = 0; private rush = 3;

  /** What it films at the moment, and the id of the crew, herd or aircraft. */
  get now(): ShotKind | null { return this.shot?.kind ?? null; }
  get subject(): string { return this.shot?.id ?? ''; }

  private lit: { minute: number; of: ArrayLike<number>; list: ReturnType<typeof burnsAt> } | null = null;
  /** What there is to film at a moment of the run. */
  see(m: Moment): FilmScene {
    const f = m.frame, a = ((f.weather.wind_from_deg + 180) * Math.PI) / 180, v = f.weather.wind_speed_m_s;
    // the pattern of the fire changes slowly: every minute and a half is enough
    if (!this.lit || this.lit.of !== m.arrival || Math.abs(this.lit.minute - m.minute) >= 1.5) this.lit = { minute: m.minute, of: m.arrival, list: burnsAt(m.arrival, m.stay, m.wet, m.minute, m.rows, m.cols) };
    const B = this.lit.list, clock = (min: number) => `${new Date(Date.parse(m.startUtc) + (min + 330) * 60_000).toISOString().slice(11, 16)} IST`, place = (o: { id: string; row: number; col: number }) => m.moved?.(o.id) ?? m.at(o.row, o.col);
    return {
      minute: m.minute, over: m.over, area: (B.area * m.cell * m.cell) / 10_000,
      starts: m.truth ? m.ignitions.map((g) => ({ ...m.at(g.row, g.col), at: g.at_min, clock: clock(g.at_min) })) : [],
      fires: B.fires.map((q) => { const p = m.at(q.row, q.col), r = (q.reach * m.cell) / 2; return { ...p, r, known: f.alerts.some((o) => { const w = m.at(o.row, o.col); return o.state !== 'dismissed' && Math.hypot(w.x - p.x, w.z - p.z) < r + 1500; }) }; }),
      edge: B.edge.map((q) => ({ ...m.at(q.row, q.col), wet: q.wet })),
      units: f.units.map((u) => ({ id: u.id, name: u.name, ...place(u), works: u.phase === 'building_line' && !u.failed && u.kind !== 'dozer', holds: u.phase === 'holding' && !u.failed })),
      herds: m.truth ? f.herds.map((h) => { const p = place(h); return { id: h.id, text: `${h.species} ×${h.group_size}, ${HERD_WORDS[h.state]}`, ...p, spread: m.spread(h.id), flees: h.state === 'fleeing', stirs: h.state !== 'normal' && h.state !== 'aggregated' }; }) : [],
      aircraft: m.sky.filter((q) => !q.f.away).map(({ f: q, x, y, z }) => {
        const to = q.v.target && m.at(q.v.target[0], q.v.target[1]);
        return { id: q.v.id, name: q.v.name, kind: q.v.kind, litres: PARAMS.air[q.v.kind].litres, x, y, z, heading: q.yaw, due: q.due, works: q.v.phase === 'working', arrives: !Number.isFinite(q.due) && (q.v.phase === 'inbound' || q.v.phase === 'working') && !!to, close: !!to && Math.hypot(to.x - x, to.z - z) < 1700 };
      }),
      called: f.aircraft.some((q) => q.phase === 'preparing' || q.phase === 'inbound'), late: !!m.late,
      wind: { x: Math.sin(a) * v, z: -Math.cos(a) * v }, middle: m.at((m.rows - 1) / 2, (m.cols - 1) / 2), ground: m.ground, open: m.open, from: m.from, wide: m.wide, pace: m.pace,
    };
  }

  /** One picture later. True when a new shot begins: the camera then has to get there (see `travel`), after that it follows `view`. */
  step(dt: number, s: FilmScene): boolean {
    this.clock += dt; this.t += dt; this.calls = null;
    if (s.fires.length) this.burnt = true;
    const next = this.decide(s);
    if (next) { this.shot = next; this.t = 0; }
    this.look(dt, s, !!next);
    this.say(s);
    this.tempo(s);
    this.call(s);
    return !!next;
  }

  /** Seconds the camera takes to a new shot from where it is. */
  travel(from: { x: number; z: number; dist: number; yaw: number }): number {
    if (this.shot?.kind === 'air') return this.rush;
    // far away and turned round takes longer
    const v = this.view, far = Math.hypot(v.x - from.x, v.z - from.z) + Math.abs(from.dist - v.dist) * 0.5, round = Math.abs(wrap(v.yaw - from.yaw));
    return clamp(1.5 + 0.6 * Math.log2(1 + far / 150) + 0.6 * Math.max(0, round - 0.8), 2.2, 4.8);
  }

  // ---------------------------------------------------------------- what comes next

  private decide(s: FilmScene): Shot | null {
    const now = this.shot;
    if (!now) return this.pick(s);
    if (now.kind === 'air') {
      const a = s.aircraft.find((q) => q.id === now.id);
      if (a && this.t < 22 && a.due > -AFTER[a.kind] && (a.due < 40 || a.arrives)) return null;
      this.flown = this.clock;
      const b = this.coming(s, 9.5); // nothing else is worth beginning before it is there
      return b ? this.along(b, s) : s.over ? this.end(s) : this.after(s) ?? this.pick(s);
    }
    if (s.over) {
      if (now.kind === 'end' || (!this.burnt && now.kind === 'land')) return null;
      const a = this.t > 2.4 ? this.coming(s) : null; // the last water is still shown
      return a ? this.along(a, s) : this.end(s);
    }
    if (now.kind === 'end' || now.kind === 'land') return s.fires.length || this.t > now.long ? this.pick(s) : null;
    // a fire that has not started yet is waited for, and then it is looked at for a while
    if (now.from && now.until === undefined) {
      if (s.minute < now.from.at + 1) return this.t < 30 ? null : this.pick(s);
      now.until = this.clock + 6.5;
    }
    // whoever brings water does not have to wait long: every picture gets its time, a shorter one when the water would fall unseen or an aircraft comes for the first time
    if (this.t > 2.4) { const a = this.coming(s); if (a && (this.t > (a.due / s.pace < 2.8 ? 3.4 : 5) || !this.seen.has(a.kind))) return this.along(a, s); }
    if (now.until !== undefined) return this.clock > now.until ? this.pick(s) : null;
    if (now.kind === 'fire' && !s.fires.length && this.t > 3) return this.pick(s);
    return this.t > now.long ? this.pick(s) : null;
  }

  private pick(s: FilmScene): Shot {
    const last = this.shot?.kind;
    if (!s.fires.length) {
      const soon = [...s.starts].filter((q) => q.at > s.minute - 4).sort((a, b) => a.at - b.at)[0];
      if (soon && !s.over) return { ...this.shoot('fire', soon.x, soon.z, 60, s), from: { at: soon.at, clock: soon.clock }, long: 6 };
      if (this.burnt) return this.end(s);
      // no fire: over the hills, and to the animals
      const h = last === 'land' ? this.herd(s, true) : null;
      if (h) return h;
      const n = this.count.edge++, yaw = 0.6 + n * 2.2;
      return { kind: 'land', id: '', long: 9, x: s.middle.x - Math.sin(yaw) * 1500, z: s.middle.z + Math.cos(yaw) * 1500, r: 0, yaw, turn: n % 2 ? 0.025 : -0.025, side: 1 };
    }
    const a = this.coming(s);
    if (a) return this.along(a, s);
    // the first aircraft are on their way: nothing else begins that would keep the camera from them
    const wait = this.flown === -Infinity && s.called;
    const c = wait || last === 'crew' ? null : this.crew(s);
    if (c) return c;
    if (!wait && last !== 'crew' && last !== 'herd') { const h = this.herd(s); if (h) return h; }
    if (!wait && last === 'fire' && s.edge.length && (burns(s) > 2 || s.area < 8 || s.edge.some((q) => q.wet))) return this.edge(s);
    const f = s.fires[this.count.fire % s.fires.length];
    return { ...this.shoot('fire', f.x, f.z, f.r, s), long: 9 };
  }
  private shoot(kind: ShotKind, x: number, z: number, r: number, s: FilmScene): Shot {
    const n = kind === 'fire' ? this.count.fire++ : this.count.edge;
    return { kind, id: '', long: 8, x, z, r, yaw: this.along0(s) + SIDES[n % SIDES.length], turn: (n % 2 ? -1 : 1) * 0.055, side: 1 };
  }
  /** Direction of view along the wind; in calm air towards the north-east. */
  private along0(s: FilmScene) { return Math.hypot(s.wind.x, s.wind.z) > 0.3 ? Math.atan2(s.wind.x, -s.wind.z) : 0.6; }

  /** Low along the edge: first where the wind drives it, then its sides. */
  private edge(s: FilmScene): Shot {
    const n = this.count.edge++, f = s.fires[Math.max(0, this.count.fire - 1) % s.fires.length], out = this.along0(s) + [0, 1.5, -1.5, 3][n % 4], dx = Math.sin(out), dz = -Math.cos(out);
    const near = s.edge.filter((q) => (!q.wet || s.open(q.x, q.z)) && Math.hypot(q.x - f.x, q.z - f.z) < f.r * 1.6 + 250), all = near.length ? near : s.edge;
    const p = all.reduce((a, b) => ((b.x - f.x) * dx + (b.z - f.z) * dz > (a.x - f.x) * dx + (a.z - f.z) * dz ? b : a));
    return { kind: 'edge', id: '', long: 7.5, x: p.x, z: p.z, r: 50, yaw: out + (n % 2 ? -0.55 : 0.55), turn: (n % 2 ? 1 : -1) * 0.05, side: n % 2 ? -1 : 1, wet: p.wet };
  }
  /** A crew at its fire line, at a place that has not been on the picture yet: from where it can be seen between the trees, with the fire behind it. */
  private crew(s: FilmScene): Shot | null {
    for (const u of s.units) {
      if (!(u.works || u.holds) || this.seen.has(`u${u.id}`) || (u.holds && this.posts.length > 1) || this.posts.some((p) => Math.hypot(p.x - u.x, p.z - u.z) < 120)) continue;
      const f = s.fires.reduce((a, b) => (Math.hypot(b.x - u.x, b.z - u.z) < Math.hypot(a.x - u.x, a.z - u.z) ? b : a)), far = CREW * Math.min(1.35, s.wide), side = this.posts.length % 2 ? -1 : 1;
      const o = s.from(u.x, u.z, far * 1.12, 4, Math.atan2(f.x - u.x, u.z - f.z) + 0.5 * side, ROUND * side);
      if (!o) continue;
      this.posts.push({ x: u.x, z: u.z }); this.seen.set(`u${u.id}`, this.clock);
      return { ...this.shoot('crew', u.x, u.z, 20, s), id: u.id, long: 7, yaw: o.yaw, turn: (ROUND * side) / 7, tilt: o.pitch, far };
    }
    return null;
  }
  /** Animals, from where they can be seen between the trees: those that flee, each group once; any: first those that something disturbs, then whichever was not on the picture for longest. */
  private herd(s: FilmScene, any = false): Shot | null {
    const at = (q: FilmHerd) => this.seen.get(`h${q.id}`) ?? -1, rank = (q: FilmHerd) => (at(q) < 0 && q.stirs ? -2 : at(q));
    for (const h of any ? [...s.herds].sort((a, b) => rank(a) - rank(b)) : s.herds.filter((q) => q.flees && at(q) < 0)) {
      const p = this.shoot('herd', h.x, h.z, h.spread, s);
      // its middle, or one of its sides: the animals stand all over
      for (const [i, j] of [[0, 0], [1, 0], [-1, 0], [0, 1], [0, -1]]) {
        const dx = i * h.spread * 0.7, dz = j * h.spread * 0.7, o = s.from(h.x + dx, h.z + dz, HERD(h.spread) * s.wide, 7, p.yaw, 0.35);
        if (!o) continue;
        this.seen.set(`h${h.id}`, this.clock);
        return { ...p, id: h.id, x: h.x + dx, z: h.z + dz, long: 7, turn: 0.05, yaw: o.yaw, tilt: o.pitch, dx, dz };
      }
    }
    return null;
  }
  private end(s: FilmScene): Shot { const v = this.shot, f = s.fires[0]; return { kind: 'end', id: '', long: Infinity, x: f?.x ?? v?.x ?? s.middle.x, z: f?.z ?? v?.z ?? s.middle.z, r: Math.max(f?.r ?? 0, Math.sqrt(s.area * 10_000) * 0.6), yaw: this.view.yaw, turn: 0.055, side: 1 }; }

  /** The aircraft that is about to come in: one of a kind that has not been on the picture yet, a plane before a helicopter, else the one that was filmed longest ago. */
  private coming(s: FilmScene, soon = 7): FilmAircraft | null {
    const rest = this.clock - this.flown, gap = GAP[this.flights % 2], first = (a: FilmAircraft) => !this.seen.has(a.kind);
    const list = s.aircraft.filter((a) => a.id !== this.shot?.id && rest >= (first(a) ? Math.min(NEW, gap) : gap) && ((a.arrives && a.close) || (a.works && a.due / s.pace > 1.7 && a.due / s.pace < soon)));
    const rank = (a: FilmAircraft) => (first(a) ? (a.kind === 'water_plane' ? -3 : -2) : this.seen.get(a.id) ?? -1);
    return list.length ? list.reduce((a, b) => (rank(b) < rank(a) ? b : a)) : null;
  }
  private along(a: FilmAircraft, s: FilmScene): Shot {
    this.seen.set(a.id, this.clock); this.seen.set(a.kind, this.clock);
    this.heading = a.heading; this.flights++;
    // the camera has to be there before the water falls
    this.rush = a.arrives ? 3.2 : clamp(a.due / s.pace - 0.5, 1.9, 3.2);
    // at the end it looks at it from the side, over the fire and with the smoke drifting off; and it should not have to turn far now
    const y = this.ahead(a.heading), w = this.along0(s), cost = (q: number) => Math.abs(wrap(y + 1.25 * q - w)) + 0.9 * Math.abs(wrap(y + 0.42 * q - this.view.yaw)), side = cost(1) < cost(-1) ? 1 : -1;
    return { kind: 'air', id: a.id, long: 22, x: a.x, z: a.z, r: 20, yaw: 0, turn: 0, side };
  }
  /** What the water has done, right after an aircraft has left. */
  private after(s: FilmScene): Shot | null {
    const v = this.view, p = s.edge.filter((q) => q.wet && s.open(q.x, q.z)).sort((a, b) => Math.hypot(a.x - v.x, a.z - v.z) - Math.hypot(b.x - v.x, b.z - v.z))[0];
    if (!p || Math.hypot(p.x - v.x, p.z - v.z) > 500) return null;
    return { kind: 'edge', id: '', long: 5.5, x: p.x, z: p.z, r: 50, yaw: v.yaw, turn: 0.05, side: 1, wet: true };
  }
  /** Asks an aircraft to come in when none has been on the picture for a while. */
  private call(s: FilmScene) {
    const all = s.aircraft.filter((a) => a.works), fresh = all.filter((a) => !this.seen.has(a.kind));
    if (this.shot?.kind === 'air' || this.clock - Math.max(this.flown, this.asked) < (fresh.length ? NEW : Math.max(5, GAP[this.flights % 2]))) return;
    const from = fresh.length ? fresh : all;
    if (!from.length || from.some((a) => a.due / s.pace > 0 && a.due / s.pace < 8)) return;
    this.calls = from.reduce((a, b) => ((this.seen.get(b.id) ?? -1) < (this.seen.get(a.id) ?? -1) ? b : a)).id;
    this.asked = this.clock;
  }

  // ---------------------------------------------------------------- the picture itself

  /** The direction of view that looks the way something flies. */
  private ahead(heading: number) { return Math.atan2(Math.cos(heading), -Math.sin(heading)); }

  private look(dt: number, s: FilmScene, first: boolean) {
    const q = this.shot!, t = this.t, v = this.view, W = s.wide, soft = first ? 1 : smooth(0.9, dt);
    const at = (dist: number, pitch: number, up: number) => { const y = s.ground(q.x, q.z) + up; v.x = q.x; v.z = q.z; v.y = first ? y : v.y + (y - v.y) * smooth(1.6, dt); v.dist = dist * W; v.yaw = q.yaw + q.turn * t; v.pitch = pitch; };
    switch (q.kind) {
      case 'fire': {
        // the fire it has come for: it grows, and its middle moves
        const f = s.fires.length ? s.fires.reduce((a, b) => (Math.hypot(b.x - q.x, b.z - q.z) < Math.hypot(a.x - q.x, a.z - q.z) ? b : a)) : null;
        if (f && Math.hypot(f.x - q.x, f.z - q.z) < 1500) { q.x += (f.x - q.x) * soft; q.z += (f.z - q.z) * soft; q.r += (f.r - q.r) * soft; }
        at(clamp(q.r * 1.9 + 160, 220, 1250) * (1.06 - 0.012 * Math.min(12, t)), clamp(0.32 + q.r / 4200, 0.32, 0.44), 10);
        break;
      }
      case 'edge': {
        // it moves along the edge while it turns
        const x = q.x, z = q.z, go = (t - 3.5) * 5 * q.side, c = Math.cos(q.yaw), n = Math.sin(q.yaw);
        q.x = x + c * go; q.z = z + n * go;
        at(150 - Math.min(20, t * 2.2), 0.34, 9);
        q.x = x; q.z = z;
        break;
      }
      case 'crew': {
        const u = s.units.find((o) => o.id === q.id);
        if (u) { q.x += (u.x - q.x) * soft; q.z += (u.z - q.z) * soft; }
        at((q.far! / W) * (1.12 - 0.12 * ease(0, 7, t)), q.tilt!, 2);
        break;
      }
      case 'herd': {
        const h = s.herds.find((o) => o.id === q.id);
        if (h) { const k = first ? 1 : smooth(2.2, dt); q.x += (h.x + q.dx! - q.x) * k; q.z += (h.z + q.dz! - q.z) * k; }
        at(HERD(q.r), q.tilt!, 2);
        break;
      }
      case 'air': {
        const a = s.aircraft.find((o) => o.id === q.id);
        if (!a) break;
        // once its water falls the camera no longer turns with it: it flies out of the picture
        if (a.due > 0.3) this.heading += wrap(a.heading - this.heading) * smooth(1.7, dt);
        // from behind on the way in, round to its side for the drop, and lower, so that water and ground are in the picture
        const plane = a.kind === 'water_plane', k = 1 - ease(0.4, 6.4, a.due), late = ease(0, 4.5, -a.due);
        v.x = a.x; v.z = a.z; v.y = a.y - lerp(3, plane ? 20 : 25, k);
        // (where panels leave little room, further away: the aircraft stays below the buttons, and the place where the water lands above the bar)
        v.dist = lerp(plane ? 112 : 76, plane ? 158 : 116, k) * (W + 0.65 * Math.max(0, W - 1));
        const yaw = this.ahead(this.heading) + q.side * (lerp(0.42, plane ? 1.05 : 1.25, k) + 0.3 * late);
        v.yaw = first ? yaw : v.yaw + clamp(wrap(yaw - v.yaw), -TURN * dt, TURN * dt);
        v.pitch = lerp(0.1, 0.17, k);
        q.x = a.x; q.z = a.z;
        break;
      }
      case 'end': at(clamp(q.r * 3.2 + 640, 860, 2900), 0.5, 10); break;
      case 'land': {
        // low over the hills, straight on
        const y = q.yaw + q.turn * t;
        q.x += Math.sin(y) * dt * 130; q.z -= Math.cos(y) * dt * 130;
        at(1050, 0.3, 20);
        break;
      }
    }
  }

  private say(s: FilmScene) {
    const q = this.shot!;
    if (q.kind === 'fire') {
      const f = s.fires.find((o) => Math.hypot(o.x - q.x, o.z - q.z) < o.r + 400);
      this.caption = !f ? (q.from ? `Here a fire starts at ${q.from.clock}` : 'The fire has gone out') : f.known ? `Fire, ${ha(s.area)} so far` : 'Nobody has reported this fire yet';
    } else if (q.kind === 'edge') this.caption = q.wet ? 'Dark blue ground and steam: put out by water from the air' : 'Edge of the fire';
    else if (q.kind === 'crew') { const u = s.units.find((o) => o.id === q.id); if (u) this.caption = u.holds ? `${u.name} holds its fire line` : `${u.name} builds a fire line`; }
    else if (q.kind === 'herd') this.caption = s.herds.find((o) => o.id === q.id)?.text ?? '';
    else if (q.kind === 'air') { const a = s.aircraft.find((o) => o.id === q.id); if (a) this.caption = `${a.name} brings ${a.litres.toLocaleString('en-IN')} L of water`; } else this.caption = !this.burnt ? 'No fire at the moment' : q.kind === 'end' ? `${ha(s.area)} burned in this simulation` : '';
  }

  private tempo(s: FilmScene) {
    const k = this.shot!.kind;
    // while the aircraft fly in the run nearly waits for them, so that no water lies on the ground before they are there
    this.beat = s.late || s.aircraft.some((a) => a.arrives) ? BEAT.come : k === 'air' ? BEAT.air : s.called ? BEAT.work : k === 'crew' || k === 'herd' ? BEAT.near : !s.fires.length ? BEAT.wait : s.aircraft.some((a) => a.works) || (s.units.some((u) => u.works) && burns(s) > 2) ? BEAT.work : burns(s) > 2 || s.area < 3 ? BEAT.lapse : BEAT.calm;
  }
}

/** What burns at a minute: separate fires, and burning places at their edge, by row and column. `out` is the minute at which water put a cell out. */
function burnsAt(arrival: ArrayLike<number>, stay: ArrayLike<number>, out: ArrayLike<number> | null | undefined, minute: number, rows: number, cols: number) {
  const lit = (k: number) => arrival[k] <= minute && minute < arrival[k] + stay[k], edge: { row: number; col: number; wet?: boolean }[] = [];
  let area = 0;
  for (let k = 0; k < rows * cols; k++) {
    if (arrival[k] > minute) continue;
    area++;
    const wet = !!out && out[k] <= minute && minute - out[k] < 25;
    if (!wet && !lit(k)) continue;
    const r = Math.floor(k / cols), c = k % cols;
    if (wet || (r > 0 && arrival[k - cols] > minute) || (r < rows - 1 && arrival[k + cols] > minute) || (c > 0 && arrival[k - 1] > minute) || (c < cols - 1 && arrival[k + 1] > minute)) edge.push(wet ? { row: r, col: c, wet } : { row: r, col: c });
  }
  return { fires: burningSpots((k) => arrival[k] <= minute, lit, rows, cols), edge, area };
}
