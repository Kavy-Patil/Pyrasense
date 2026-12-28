// How water from the air finds the flames. An aircraft on its last stretch asks where to let its load go (three/flights.ts); the answer
// comes from the flames as they stand on the picture (nilgiris/flames.ts), at the minute at which the water will reach the ground: the
// front moves on while the load is on its way. In 3D the water also flies on with the aircraft and drifts with the wind.
import type { Flames, Hit } from '../nilgiris/flames';
import type { AircraftKind } from '../sim/types';
import { loadOf, type Look, type Release } from './flights';

/** How water falls: slowed down and carried off by the wind (shares per second), metres per second at most, and metres above the ground at which it has landed. */
export const FALL = { drag: 0.55, drift: 0.5, most: 19, land: 1.5 };
/** Where water lands that is let go at a height: metres from there, and the seconds it needs. vx, vz: its speed at first, vy: downwards. */
export function fall(height: number, vx: number, vz: number, wind: { x: number; z: number }, vy = -7.5): { x: number; z: number; secs: number } {
  const dt = 1 / 30, drag = Math.exp(-dt * FALL.drag), pull = 1 - Math.exp(-dt * FALL.drift);
  let x = 0, z = 0, y = height, secs = 0;
  for (; y > FALL.land && secs < 12; secs += dt) { vx += (wind.x - vx) * pull; vz += (wind.z - vz) * pull; vy = Math.max(-FALL.most, vy * drag - 9.8 * dt); x += vx * dt; y += vy * dt; z += vz * dt; }
  return { x, z, secs };
}
/** Metres per second with which water leaves the aircraft along its way, and metres below it: out of a bucket on a line, or out of the hull. */
export const LEAVES = { helicopter: { share: 0.35, below: 15.7 }, water_plane: { share: 62 / 90, below: 1 } } as const;

/** What the picture knows at this moment. minute: the minute it will show in so many seconds, during the last `falls` of which water is falling; speed: seconds of a round that pass in one second; wind: metres per second to the east and south, or null where water falls straight down (2D). */
export interface Sight { flames: Flames; cell: number; minute: (secs: number, falls: number) => number; speed: number; wind: { x: number; z: number } | null }

/** How far from the place the simulation names it looks for flames, metres: near first. */
const REACH = [190, 420, 900];
/** Metres that it can still move sideways when so many seconds of a round are left before the drop. */
const within = (left: number) => 15 + (left > 4 ? 22 : 15) * left;
/** Radians by which it can still turn then: a helicopter nearly on the spot. */
const bends = (kind: AircraftKind, left: number) => (kind === 'helicopter' ? 0.4 + 0.35 * left : 0.06 + 0.13 * left);
/** Metres between two places at which water falls at the same time. */
const ROOM = 100;
/** What an aircraft aims at, and seconds of its round until its water falls there. */
export type Aimed = Hit & { left: number };

/**
 * Where an aircraft lets its water go so that most of it lands on flames, or null when nothing burns near the place the simulation names.
 * near: that place, metres from the middle of the first cell; secs: until it lets go; dir: its direction now. hits: what everybody aims
 * at, by name; look: how freely it may choose; over: metres by which it flies higher than usual.
 */
export function release(s: Sight, v: { id: string; kind: AircraftKind }, near: { x: number; z: number }, secs: number, dir: number, hits: Map<string, Aimed>, look: Look, over = 0): Release | null {
  const L = loadOf(v.kind), out = LEAVES[v.kind], half = s.cell / 2, still = { x: 0, z: 0 }, speed = L.speed * out.share;
  const drop = (yaw: number) => (s.wind ? fall(L.height + over - out.below, Math.cos(yaw) * speed, Math.sin(yaw) * speed, s.wind) : { ...still, secs: 1 });
  if (look === 'new') hits.delete(v.id);
  const last = hits.get(v.id), falls = (L.secs + drop(dir).secs) / Math.max(1, s.speed), when = s.minute(secs + falls, falls), x = near.x + half, z = near.z + half;
  const size = { long: L.long, wide: L.wide }, left = secs * s.speed, 
    // whoever is there first keeps its place; two that come at the same time need room
    taken = [...hits].filter(([id, h]) => id !== v.id && h.left < left).map(([, h]) => ({ x: h.x, z: h.z, r: left - h.left < 9 ? ROOM : L.long * 0.6 + 22 }));
  let hit: Hit | null = null;
  // shortly before it lets go it changes its mind only as far as it can still get
  if (last && look === 'near') hit = s.flames.aim(last.x, last.z, when, { ...size, reach: Math.min(REACH[0], within(left)), dir, turn: bends(v.kind, left) }, last, taken);
  // before that: near the place that the simulation names, unless there is much more to put out a little further on
  else REACH.forEach((reach, i) => { if (hit && hit.share > 0.45) return; const h = s.flames.aim(x, z, when, { ...size, reach }, last, taken); if (h && (!hit || h.share > hit.share + 0.12 * i)) hit = h; });
  if (!hit) return null;
  hits.set(v.id, { ...hit, left });
  // along the edge in the direction that is the smaller turn
  let yaw = hit.yaw;
  if (Math.cos(yaw - dir) < 0) yaw += Math.PI;
  const d = drop(yaw);
  return { x: hit.x - half - Math.cos(yaw) * L.ahead - d.x, z: hit.z - half - Math.sin(yaw) * L.ahead - d.z, yaw };
}

/** Metres per second by which water may leave otherwise than its aircraft flies. */
const PUSH = { helicopter: 5, water_plane: 16 };
/**
 * The speed with which water leaves so that it comes down on the strip it is meant for. Nobody lets go exactly where he wants to, and over
 * hills they fly higher than over a plain: that is made good here, too little to be seen. since: seconds of the round since the first of
 * it fell; from: where it leaves, metres from the north-west corner like the aim; height: above the ground; vx, vz: speed without this.
 */
export function onto(kind: AircraftKind, hit: { x: number; z: number; yaw: number }, dir: number, since: number, from: { x: number; z: number }, height: number, vx: number, vz: number, wind: { x: number; z: number }): { vx: number; vz: number } {
  const L = loadOf(kind), d = fall(height, vx, vz, wind), yaw = Math.cos(hit.yaw - dir) < 0 ? hit.yaw + Math.PI : hit.yaw, along = L.speed * since - L.ahead;
  const x = hit.x + Math.cos(yaw) * along - from.x - d.x, z = hit.z + Math.sin(yaw) * along - from.z - d.z, reach = Math.max(0.5, (1 - Math.exp(-FALL.drift * d.secs)) / FALL.drift), k = Math.min(1, (PUSH[kind] * reach) / Math.max(1e-6, Math.hypot(x, z))) / reach;
  return { vx: vx + x * k, vz: vz + z * k };
}
