// Where the simulation's cells lie on the real landscape of the Nilgiris, and what stands there: parked vehicles, crews at
// their line, houses, camera traps, herds. Pure functions without a scene; placetest.ts checks them in Node.
import { PLANTS, plantsIn, roll, STRIDE, trunksNear, type PlantId } from '../nilgiris/planting';
import type { Region } from '../nilgiris/region';
import type { Strip, Study } from '../nilgiris/render/burn';
import { SPECIES, type Look, type Species } from '../nilgiris/species';
import type { Body } from '../nilgiris/wildlife';
import { along, type BuiltLine } from './built';
import { xOf, zOf } from './study';

export { along, builtAt, type BuiltLine } from './built';
export { covered, studyAt, xOf, zOf } from './study';

/** Middle difference between the simulation's heights and the landscape: tells whether both show the same place. */
export function mismatch(r: Region, s: Study, elevation: (row: number, col: number) => number): number {
  const d: number[] = [];
  for (let row = 1; row < s.rows; row += 3) for (let col = 1; col < s.cols; col += 3) d.push(Math.abs(r.base(xOf(s, col), zOf(s, row)).y - elevation(row, col)));
  return d.sort((a, b) => a - b)[d.length >> 1] ?? Infinity;
}

// ------------------------------------------------------------------ fire lines

/** Ground scraped bare. A real fire line is a few metres wide, however large the simulation's cells are. */
export function stripOf(s: Study, l: BuiltLine, wide = 5): Strip {
  const [e, d] = along(l.axis_deg), x = xOf(s, l.target[1]), z = zOf(s, l.target[0]), k = l.half * s.cell;
  return { ax: x - e * k, az: z - d * k, bx: x + e * k, bz: z + d * k, wide };
}

/** Where a vehicle stands at its fire line: beside the middle, on the side the fire reaches last (1 or -1), next to the n that are there already. A dozer at work is at the end of it. */
export function besideLine(s: Study, l: BuiltLine, n: number, side: number, atEnd = false): { x: number; z: number; yaw: number } {
  const [e, d] = along(l.axis_deg), x = xOf(s, l.target[1]), z = zOf(s, l.target[0]), half = l.half * s.cell, yaw = Math.atan2(d, e), off = 10 + n * 5.5, shift = (n - 1) * 13 + 4;
  return atEnd ? { x: x + e * (half + 6), z: z + d * (half + 6), yaw } : { x: x - d * off * side + e * shift, z: z + e * off * side + d * shift, yaw: yaw + 0.12 };
}

// ------------------------------------------------------------------ places to look from

/** Height and half the width of the trees at size 1, metres, as their models have them. */
export const TREE_SHAPE: Partial<Record<PlantId, readonly [number, number]>> = {
  shola_a: [12, 6], shola_b: [9.7, 5.8], shola_c: [13.3, 6.2], evergreen_a: [28.8, 9.2], evergreen_b: [25.2, 8.2], gum_a: [38.3, 7], gum_b: [32.4, 7], wattle: [10.2, 4.8], pine: [19.9, 4.4], moist_a: [19.5, 8.8],
  moist_b: [17, 7.7], teak_a: [14.1, 6], teak_b: [11.9, 5.2], acacia_a: [7.3, 5.1], acacia_b: [5.9, 4.6], silver: [16.4, 4.1], rhodo: [6.8, 4.5], bare: [9.9, 4.5], bamboo: [10.2, 6.6],
};
const SHAPES = PLANTS.map((p) => TREE_SHAPE[p] ?? [0, 0]);

/**
 * From where a camera `dist` metres away sees something on the ground: a direction and a tilt at which hardly any crown and no hill
 * stands in between, close to the direction `want`, also while the view turns by `turn` radians. Trees on cleared ground (bare) are
 * gone. half: half the width of the thing. null: it cannot be seen from any side.
 */
export function lookout(region: Region, bare: readonly Strip[], x: number, z: number, dist: number, half: number, want: number, turn = 0): { yaw: number; pitch: number; free: number } | null {
  // (something small is looked at from close by, and then from lower down)
  const tilts = dist < 50 ? [0.28, 0.36, 0.46, 0.6, 0.78, 1] : [0.4, 0.55, 0.72, 0.9, 1.05];
  const r = dist + 10, P = plantsIn(region, 'trees', x - r, z - r, r * 2), y0 = region.height(x, z) + 1.6, T: number[] = [];
  for (let o = 0; o < P.length; o += STRIDE) {
    const px = P[o], pz = P[o + 2], [top, wide] = SHAPES[P[o + 5]], s = P[o + 3];
    if (Math.hypot(px - x, pz - z) > r) continue;
    if (bare.some((b) => { const dx = b.bx - b.ax, dz = b.bz - b.az, k = Math.min(1, Math.max(0, ((px - b.ax) * dx + (pz - b.az) * dz) / Math.max(0.001, dx * dx + dz * dz))); return Math.hypot(px - b.ax - dx * k, pz - b.az - dz * k) < b.wide; })) continue;
    // a crown as an egg: middle, half its height, half its width
    T.push(px, P[o + 1] + top * s * 0.66, pz, top * s * 0.36, wide * s * 0.92);
  }
  let best: { yaw: number; pitch: number; free: number } | null = null, least = Infinity;
  for (let i = 0; i < 24; i++) for (const pitch of tilts) {
    const yaw = want + (i / 24) * Math.PI * 2, cp = Math.cos(pitch), sp = Math.sin(pitch);
    let shut = 0;
    for (const k of [0, 0.5, 1]) {
      const a = yaw + turn * k, fx = Math.sin(a) * cp, fz = -Math.cos(a) * cp;
      // from the thing (its middle and both ends) up to the eye
      for (const side of [-1, 0, 1]) {
        const qx = x + Math.cos(a) * half * side, qz = z + Math.sin(a) * half * side;
        let hit = false;
        for (let o = 0; o < T.length && !hit; o += 5) {
          // the line of sight in a space in which the crown is a ball of radius 1
          const w = T[o + 4], h = T[o + 3], cx = (qx - T[o]) / w, cy = (y0 - T[o + 1]) / h, cz = (qz - T[o + 2]) / w, ux = -fx / w, uy = sp / h, uz = -fz / w, uu = ux * ux + uy * uy + uz * uz, m = Math.min(dist, Math.max(0, -(cx * ux + cy * uy + cz * uz) / uu));
          hit = (cx + ux * m) ** 2 + (cy + uy * m) ** 2 + (cz + uz * m) ** 2 < 0.8;
        }
        for (let q = 1; q < 6 && !hit; q++) { const m = (dist * q) / 6; hit = region.height(qx - fx * m, qz - fz * m) > y0 + sp * m; }
        if (hit) shut += side ? 0.75 : 1.5; // its middle counts most
      }
    }
    const off = Math.min(i, 24 - i) / 12, cost = shut * 1.4 + (pitch - tilts[0]) * 2.2 + off * 0.9;
    if (cost < least) { least = cost; best = { yaw, pitch, free: 1 - shut / 9 }; }
  }
  return best && best.free > 0.6 ? best : null;
}

// ------------------------------------------------------------------ places to stand

/** Free space for something `r` metres wide near a point: dry, not steep, and as few trunks as possible. */
export function parking(region: Region, x: number, z: number, r: number, reach = 42): { x: number; z: number } {
  let best = { x, z }, least = Infinity;
  for (let i = 0; i < 60; i++) {
    const d = reach * Math.sqrt(i / 60), a = i * 2.39996, px = x + Math.cos(a) * d, pz = z + Math.sin(a) * d, g = region.base(px, pz), T = trunksNear(region, px, pz, r);
    let cost = d * 0.02 + Math.hypot(g.dx, g.dz) * 4 + (region.shoreAt(px, pz) > -4 ? 60 : 0);
    for (let k = 0; k < T.length; k += 3) if (Math.hypot(T[k] - px, T[k + 1] - pz) < r + T[k + 2]) cost += 1;
    if (cost < least) { least = cost; best = { x: px, z: pz }; }
  }
  return best;
}

/** Landing places beside a lake, the best first: open, gentle, dry ground close to the water, well apart from each other. */
export function landings(region: Region, x: number, z: number, n: number, reach = 900): { x: number; z: number }[] {
  const all: { x: number; z: number; cost: number }[] = [];
  for (let i = 0; i < 1400; i++) {
    const d = reach * Math.sqrt(i / 1400), a = i * 2.39996, px = x + Math.cos(a) * d, pz = z + Math.sin(a) * d, wet = region.shoreAt(px, pz);
    if (wet > -17 || wet < -70) continue;
    let steep = 0;
    for (let k = 0; k < 6; k++) { const g = region.base(px + Math.cos(k * 1.047) * 9, pz + Math.sin(k * 1.047) * 9); steep = Math.max(steep, Math.hypot(g.dx, g.dz)); }
    if (steep > 0.3) continue;
    const T = trunksNear(region, px, pz, 15);
    let trees = 0;
    for (let k = 0; k < T.length; k += 3) if (Math.hypot(T[k] - px, T[k + 1] - pz) < 13 + T[k + 2]) trees++;
    all.push({ x: px, z: pz, cost: trees * 3 + steep * 12 + d * 0.004 - wet * 0.02 });
  }
  const out: { x: number; z: number }[] = [];
  for (const p of all.sort((a, b) => a.cost - b.cost)) { if (out.length >= n) break; if (out.every((o) => Math.hypot(o.x - p.x, o.z - p.z) > 38)) out.push({ x: p.x, z: p.z }); }
  return out;
}

export interface Hamlet { x: number; z: number; /** metres of cleared ground round the middle */ yard: number; houses: { x: number; z: number; yaw: number }[] }
/** Hamlets on the cells of a settlement: a few houses round a swept yard, on gentle dry ground, well apart from each other. */
export function hamlets(region: Region, s: Study, cells: readonly [number, number][], n: number, seed = 1): Hamlet[] {
  const out: Hamlet[] = [], places = cells.flatMap(([row, col], i) => [0, 1, 2].map((q) => { const x = xOf(s, col) + (roll(seed, i * 3 + q, 302) - 0.5) * 0.7 * s.cell, z = zOf(s, row) + (roll(seed, i * 3 + q, 303) - 0.5) * 0.7 * s.cell; let slope = 0; for (let k = 0; k < 8; k++) { const g = region.base(x + Math.cos(k * 0.785) * 22, z + Math.sin(k * 0.785) * 22); slope = Math.max(slope, Math.hypot(g.dx, g.dz)); } return { x, z, slope }; })).sort((a, b) => a.slope - b.slope);
  for (const p of places) {
    if (out.length >= n) break;
    if (p.slope > 0.34 || region.shoreAt(p.x, p.z) > -45 || out.some((o) => Math.hypot(o.x - p.x, o.z - p.z) < 130)) continue;
    const id = out.length, many = 5 + Math.floor(roll(seed, id, 305) * 3), houses: Hamlet['houses'] = [];
    for (let i = 0; i < many; i++) {
      const a = ((i + 0.3 * roll(seed + id, i, 306)) / many) * Math.PI * 2 + roll(seed, id, 307) * 6, r = 17 + 6 * roll(seed + id, i, 308);
      // the doors look into the yard
      houses.push({ x: p.x + Math.cos(a) * r, z: p.z + Math.sin(a) * r, yaw: a + Math.PI + (roll(seed + id, i, 309) - 0.5) * 0.5 });
    }
    out.push({ x: p.x, z: p.z, yard: 31, houses });
  }
  return out;
}

/** A camera trap hangs on the nearest good trunk, looking into the open; without one it stands on a post. */
export function trapPlace(region: Region, x: number, z: number): { x: number; z: number; yaw: number; post: boolean } {
  const T = trunksNear(region, x, z, 24);
  let best = -1, least = Infinity;
  for (let k = 0; k < T.length; k += 3) { const d = Math.hypot(T[k] - x, T[k + 1] - z) + (T[k + 2] < 0.18 || T[k + 2] > 0.7 ? 30 : 0); if (d < least) { least = d; best = k; } }
  const open = (px: number, pz: number) => {
    let yaw = 0, far = -1;
    for (let i = 0; i < 16; i++) { const a = (i / 16) * Math.PI * 2; let d = 14; for (let k = 0; k < T.length; k += 3) { const dx = T[k] - px, dz = T[k + 1] - pz, l = dx * Math.cos(a) + dz * Math.sin(a); if (l > 0.6 && Math.abs(dx * Math.sin(a) - dz * Math.cos(a)) < T[k + 2] + 0.5) d = Math.min(d, l); } if (d > far + 0.01) { far = d; yaw = a; } }
    return yaw;
  };
  if (best < 0 || least > 24) return { x, z, yaw: open(x, z), post: true };
  const yaw = open(T[best], T[best + 1]), r = T[best + 2] * 0.92 + 0.05;
  return { x: T[best] + Math.cos(yaw) * r, z: T[best + 1] + Math.sin(yaw) * r, yaw, post: false };
}

// ------------------------------------------------------------------ herds

/** The most open ground near a place, within its cell: hardly any crown over it, dry and not steep. There a herd can be seen from the air. */
export function glade(region: Region, x: number, z: number, reach = 46, r = 9): { x: number; z: number } {
  const w = reach + r + 10, P = plantsIn(region, 'trees', x - w, z - w, w * 2);
  let best = { x, z }, least = Infinity;
  for (let i = 0; i < 64; i++) {
    const d = reach * Math.sqrt(i / 64), a = i * 2.39996, px = x + Math.cos(a) * d, pz = z + Math.sin(a) * d, g = region.base(px, pz);
    let cost = d * 0.012 + Math.hypot(g.dx, g.dz) * 1.5 + (region.shoreAt(px, pz) > -6 ? 40 : 0);
    for (let o = 0; o < P.length; o += STRIDE) { const R = SHAPES[P[o + 5]][1] * P[o + 3] + r, q = Math.hypot(P[o] - px, P[o + 2] - pz); if (q < R) cost += 1 - q / R; }
    if (cost < least) { least = cost; best = { x: px, z: pz }; }
  }
  return best;
}

/** Metres per second at which a herd of this kind runs from a fire when somebody watches. */
export const runOf = (sp: Species) => Math.min(7.5, sp.run * 0.62);
/**
 * A herd on its way from one step of the simulation to the next. A run plays ten minutes in a second or two, so it glides along as a
 * whole. `watched`: the film camera is close to it. Then the animals walk, or run if they flee, as real ones do, and the herd is a
 * little behind its place in the simulation until the camera has gone. run: how fast they run then.
 */
export function herdWalk(p: { x: number; z: number }, to: { x: number; z: number }, dt: number, watched: boolean, flees: boolean, run = 7): { x: number; z: number } {
  const dx = to.x - p.x, dz = to.z - p.z, d = Math.hypot(dx, dz), go = Math.min(d * (1 - Math.exp((watched ? -1.3 : -2.2) * dt)), watched ? (flees ? run : 1.3) * dt : Infinity), k = d > 0 ? go / d : 0;
  return { x: p.x + dx * k, z: p.z + dz * k };
}

export interface Flock { id: string; sp: Species; animals: { look: Look; size: number; seed: number }[] }
const plain = (s: string) => s.toLowerCase().replace(/[^a-z ]/g, ' ').replace(/\s+/g, ' ').trim();
/** Words that name an animal, whatever the list calls it exactly ("Gaur (Indian bison)", "Chital (spotted deer)"). */
const WORDS: [RegExp, string][] = [[/chital|spotted deer|axis/, 'chital'], [/gaur|bison/, 'gaur'], [/elephant/, 'elephant'], [/boar|pig/, 'boar'], [/sambar/, 'sambar'], [/barking|muntjac/, 'muntjac'], [/dhole|wild dog/, 'dhole'], [/sloth/, 'sloth'], [/tiger/, 'tiger'], [/leopard/, 'leopard'], [/tahr/, 'tahr'], [/blackbuck/, 'blackbuck']];
export function speciesOf(name: string): Species {
  const n = plain(name), own = SPECIES.find((s) => plain(s.en) === n || plain(s.also ?? '-') === n), id = own?.id ?? WORDS.find(([w]) => w.test(n))?.[1];
  return SPECIES.find((s) => s.id === id) ?? SPECIES.find((s) => s.id === 'chital')!;
}
const code = (s: string) => { let h = 7; for (let i = 0; i < s.length; i++) h = (Math.imul(h, 31) + s.charCodeAt(i)) | 0; return h >>> 4; };
/** The single animals of a herd: a grown one leads, the others come in the shares of the species list. */
export function flock(id: string, species: string, n: number): Flock {
  const sp = speciesOf(species), key = code(id);
  return {
    id, sp, animals: Array.from({ length: Math.max(1, Math.round(n)) }, (_, i) => {
      const seed = Math.floor(roll(key, i, 311) * 2 ** 30), u = roll(seed, 1, 312), v = roll(seed, 2, 312);
      let look = sp.looks[0], sum = 0;
      if (i > 0) for (const l of sp.looks) { sum += l.share; look = l; if (u <= sum) break; }
      return { look, seed, size: look.size[0] + (look.size[1] - look.size[0]) * (i ? v : 0.7 + 0.3 * v) };
    }),
  };
}

const seat = (f: Flock, i: number, k: number): [number, number] => {
  const s = f.animals[i].seed, a = i * 2.39996 + (s % 628) / 100 / 6 + (roll(s, k, 321) - 0.5) * 0.9, r = f.sp.spread * (0.6 * Math.sqrt(i + 0.35) + (roll(s, k, 322) - 0.5) * 0.5);
  return [Math.cos(a) * r, Math.sin(a) * r];
};
const ease = (t: number) => { const k = Math.min(1, Math.max(0, t)); return k * k * (3 - 2 * k); };
/**
 * What one animal does at second t, relative to the middle of its herd (x east, z south, metres): it grazes or looks up, and
 * now and then walks a few steps to another spot. going: speed of the whole herd on the screen, heading: its direction. alarm: 0 to 1,
 * something has just frightened them: nobody feeds then. fear: they run for their lives, each a little for itself.
 */
export function stray(f: Flock, i: number, t: number, o: { tight: number; going: number; heading: number; still?: boolean; alarm?: number; fear?: boolean; /** radians a second by which the herd turns */ spin?: number }, out: Body): Body {
  const sp = f.sp, s = f.animals[i].seed, P = 26 + 36 * roll(s, 1, 331), u = (o.still ? 0 : t) / P + roll(s, 2, 331) * 9, k = Math.floor(u), at = (u - k) * P, a = seat(f, i, k), b = seat(f, i, k + 1), len = Math.hypot(b[0] - a[0], b[1] - a[1]) * o.tight, v = Math.max(sp.walk * 0.62, len / (P * 0.55)), time = len / v + 1.4;
  out.air = 0; out.bank = 0; out.worry = NaN; out.hidden = false; out.sit = false; out.graze = out.rest = out.alert = 0;
  const q = ease(at / time), run = Math.min(1, Math.max(0, (o.going - 0.25) / 0.5));
  out.x = (a[0] + (b[0] - a[0]) * q) * o.tight; out.z = (a[1] + (b[1] - a[1]) * q) * o.tight;
  if (o.fear && run > 0.5 && !o.still) {
    // in fear: they dash forwards, fall back and swerve; where each looks and how fast its legs go follows from the way it really takes
    const far = Math.min(1.9, sp.spread * o.tight * 0.3, sp.run < 5 ? 0.7 : 9), w1 = 0.8 + 0.5 * roll(s, 5, 331), w2 = 1.25 + 0.8 * roll(s, 7, 331), p1 = roll(s, 6, 331) * 9, p2 = roll(s, 8, 331) * 9, c = Math.cos(o.heading), n = Math.sin(o.heading);
    const along = far * Math.sin(t * w1 + p1), side = 0.75 * far * Math.sin(t * w2 + p2), m = at / time, dq = m < 1 ? (6 * m * (1 - m) * o.tight) / time : 0, sx = (b[0] - a[0]) * dq, sz = (b[1] - a[1]) * dq, va = far * w1 * Math.cos(t * w1 + p1) + sx * c + sz * n - (o.spin ?? 0) * side, vs = 0.75 * far * w2 * Math.cos(t * w2 + p2) - sx * n + sz * c + (o.spin ?? 0) * along, v2 = Math.max(o.going * 0.4, o.going + va);
    out.x += c * along - n * side; out.z += n * along + c * side;
    out.yaw = o.heading + Math.atan2(vs, v2); out.speed = Math.hypot(v2, vs); out.alert = 1; out.doing = 'fleeing';
    return out;
  }
  if (run > 0.5) {
    // the herd is on its way: everybody goes along, faces that way and keeps the head up
    // (each a little for itself: it swerves, falls back and catches up)
    const w = t * (0.7 + 0.5 * roll(s, 5, 331)) + roll(s, 6, 331) * 9, side = 0.7 * Math.sin(w) * run, along = 0.9 * Math.sin(w * 0.63 + 2) * run, c = Math.cos(o.heading), n = Math.sin(o.heading);
    if (!o.still) { out.x += c * along - n * side; out.z += n * along + c * side; }
    out.yaw = o.heading + (roll(s, 3, 331) - 0.5) * 0.2 + (o.still ? 0 : 0.7 * Math.cos(w) * 0.16); out.speed = Math.min(sp.run, o.going * (0.92 + 0.16 * roll(s, 4, 331))); out.alert = out.speed > sp.walk * 1.6 ? 0.4 : 0; out.doing = out.speed > sp.walk * 1.6 ? 'fleeing' : 'walking';
    return out;
  }
  out.yaw = Math.atan2(b[1] - a[1], b[0] - a[0]);
  if (at < time) { out.speed = o.still ? 0 : (v * 6 * (at / time) * (1 - at / time)) / 1.5; out.doing = 'walking'; return out; }
  const still = ease((at - time) / 2.5) * ease((P - at) / 2.5);
  out.speed = 0; out.doing = 'feeding';
  if (roll(s, k, 332) < 0.27 + 0.8 * (o.alarm ?? 0)) { out.alert = still; out.doing = 'watching'; } else out.graze = still;
  return out;
}
