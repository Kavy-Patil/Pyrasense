// Where flames stand on the picture. The graphics card works that out for every pixel (FIRE_FRAG in render/burn.ts); this is the same
// sum for a single place, so that water from the air can be aimed at flames that somebody really sees. It reads the simulation's fire
// and adds nothing to it. No three.js: the 2D map aims with it, too. placetest.ts compares both sums.
import { NOISE, noiseAt } from './noise';

const clamp = (v: number, a: number, b: number) => (v < a ? a : v > b ? b : v);
const smooth = (a: number, b: number, v: number) => { const t = clamp((v - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };

/** Where water should land: the middle of the strip it wets, the direction of that strip (0 east, growing towards the south), and how much of it lies on flames, 0 to 1. */
export interface Hit { x: number; z: number; yaw: number; share: number }
/** The strip that a load wets, in metres: length along its way and width; how far from a place it may fall; and the direction in which the aircraft comes, with the radians by which it can still turn. */
export interface Swath { long: number; wide: number; reach: number; dir?: number; turn?: number }

type Ragged = (x: number, z: number, out: { x: number; z: number }) => void;
/** How often the noise is halved for a picture with so many metres to a pixel, when it repeats every so many metres (noise.ts). */
const far = (pixel: number, every: number) => (pixel > 0 ? Math.max(0, Math.log2((pixel / every) * NOISE)) : 0);
/** The ragged edge of the 3D view (FIRE_FRAG), whose picture of the fire has so many metres to a pixel. */
function ragged3D(pixel: number): Ragged {
  const a = far(pixel, 900), b = far(pixel, 210);
  return (x, z, out) => {
    out.x = (noiseAt(x / 900, z / 900, 0, a) - 0.5) * 62 + (noiseAt(x / 210 + 0.3, z / 210 + 0.3, 1, b) - 0.5) * 24;
    out.z = (noiseAt(x / 900, z / 900, 1, a) - 0.5) * 62 + (noiseAt(x / 210 + 0.3, z / 210 + 0.3, 2, b) - 0.5) * 24;
  };
}

/** All places are metres from the north-west corner of the study area, x to the east and z to the south. */
export class Flames {
  private time: ArrayLike<number> = []; private known: ArrayLike<number> = []; private stay: ArrayLike<number> = [];
  /** some cell burns or will burn */
  any = false;
  /** metres from the edge of cleared ground, below 0 on it; and how thoroughly water has just put out a place, 0 to 1 */
  cleared: ((x: number, z: number) => number) | null = null;
  doused: ((x: number, z: number) => number) | null = null;
  /** how well flames can be seen at a place, 0 to 1: low ones hide under a closed forest */
  shows: ((x: number, z: number) => number) | null = null;
  /** after `at`: metres behind the front, and the direction in which the fire moves there */
  behind = -90; outX = 1; outZ = 0;

  private ragged: Ragged; private far: number;
  /**
   * The picture moves the fire a little at each place, so that its edge does not follow the cells. how: the metres to a pixel in the 3D
   * view's picture of the fire, which has this ragged edge from the noise it shares with the clouds; or a function, for the 2D map.
   */
  constructor(private rows: number, private cols: number, private cell: number, how: number | Ragged) {
    this.ragged = typeof how === 'number' ? ragged3D(how) : how;
    this.far = typeof how === 'number' ? far(how, 96) : 0;
    // (the smaller pictures of the noise are made now, not in the middle of a flight)
    if (typeof how === 'number') { ragged3D(how)(0, 0, this.moved); noiseAt(0, 0, 2, this.far); }
  }
  private moved = { x: 0, z: 0 };
  /** Minute the fire reaches each cell, without gaps (front.ts); 1 where it really does; minutes each cell burns. */
  set(time: ArrayLike<number>, known: ArrayLike<number>, stay: ArrayLike<number>) { this.warmAt = NaN; this.time = time; this.known = known; this.stay = stay; this.any = false; for (let k = 0; k < known.length && !this.any; k++) this.any = !!known[k]; }

  /** cells in or beside which something burns at a minute: everywhere else there is nothing to work out */
  private warm = new Uint8Array(0); private warmAt = NaN;
  private lately(minute: number) {
    const { rows, cols, time: T, known, stay } = this;
    if (this.warm.length !== rows * cols) this.warm = new Uint8Array(rows * cols);
    this.warmAt = Math.floor(minute); this.warm.fill(0);
    for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) {
      const k = r * cols + c;
      // (the noise moves the edge by less than a cell)
      if (!known[k] || T[k] > this.warmAt + 60 || this.warmAt - T[k] > stay[k] * 1.3 + 40) continue;
      for (let y = Math.max(0, r - 2); y <= Math.min(rows - 1, r + 2); y++) for (let x = Math.max(0, c - 2); x <= Math.min(cols - 1, c + 2); x++) this.warm[y * cols + x] = 1;
    }
  }

  /** How strongly something burns at a place, 0 to 1. */
  at(x: number, z: number, minute: number): number {
    const { rows, cols, cell, time: T } = this;
    this.behind = -90;
    if (!this.any || x < 0 || z < 0 || x >= cols * cell || z >= rows * cell) return 0;
    if (Math.floor(minute) !== this.warmAt) this.lately(minute);
    if (!this.warm[Math.floor(z / cell) * cols + Math.floor(x / cell)]) return 0;
    const w = this.moved;
    this.ragged(x, z, w);
    const gx = (x + w.x) / cell - 0.5, gz = (z + w.z) / cell - 0.5, cx = Math.floor(gx), cz = Math.floor(gz), u = gx - cx, v = gz - cz, u2 = u * u, u3 = u2 * u, v2 = v * v, v3 = v2 * v;
    // smooth curve through the arrival times, with its slope
    const w0 = -0.5 * u + u2 - 0.5 * u3, w1 = 1 - 2.5 * u2 + 1.5 * u3, w2 = 0.5 * u + 2 * u2 - 1.5 * u3, w3 = 0.5 * (u3 - u2), e0 = -0.5 + 2 * u - 1.5 * u2, e1 = -5 * u + 4.5 * u2, e2 = 0.5 + 4 * u - 4.5 * u2, e3 = 1.5 * u2 - u;
    let r = 0, rx = 0, rz = 0, lo = 1e9, hi = -1e9, reach = 0, stays = 0;
    for (let j = 0; j < 4; j++) {
      const row = clamp(cz + j - 1, 0, rows - 1) * cols, a = T[row + clamp(cx - 1, 0, cols - 1)], b = T[row + clamp(cx, 0, cols - 1)], c = T[row + clamp(cx + 1, 0, cols - 1)], d = T[row + clamp(cx + 2, 0, cols - 1)], s = a * w0 + b * w1 + c * w2 + d * w3;
      const V = j === 0 ? -0.5 * v + v2 - 0.5 * v3 : j === 1 ? 1 - 2.5 * v2 + 1.5 * v3 : j === 2 ? 0.5 * v + 2 * v2 - 1.5 * v3 : 0.5 * (v3 - v2), D = j === 0 ? -0.5 + 2 * v - 1.5 * v2 : j === 1 ? -5 * v + 4.5 * v2 : j === 2 ? 0.5 + 4 * v - 4.5 * v2 : 1.5 * v2 - v;
      r += s * V; rx += (a * e0 + b * e1 + c * e2 + d * e3) * V; rz += s * D;
      if (j === 1 || j === 2) {
        lo = Math.min(lo, b, c); hi = Math.max(hi, b, c);
        const q = j === 1 ? 1 - v : v, k = row + clamp(cx, 0, cols - 1), l = row + clamp(cx + 1, 0, cols - 1), p0 = (1 - u) * q * this.known[k], p1 = u * q * this.known[l];
        reach += p0 + p1; stays += p0 * this.stay[k] + p1 * this.stay[l];
      }
    }
    const slope = Math.hypot(rx, rz), age = minute - clamp(r, lo, hi), front = clamp(age / Math.max(slope / cell, 0.045), -90, 400), edge = (reach - 0.5) * cell, gone = age / Math.max(stays / Math.max(reach, 0.01), 4);
    this.behind = Math.min(front, edge);
    if (slope > 1e-6) { this.outX = rx / slope; this.outZ = rz / slope; }
    if (front < -2 || edge < -1 || gone > 1.1) return 0;
    const n = noiseAt(x / 96, z / 96, 2, this.far), fierce = smooth(0.4, 9, cell / Math.max(slope, 0.01));
    const lead = smooth(-2, 2, front) * (1 - smooth(4 + 7 * fierce, 11 + 26 * fierce, front)) * (0.42 + 0.58 * fierce) * (0.65 + 0.35 * n);
    const rest = front >= 0 ? 0.17 * (1 - smooth(0.1, 1, gone)) * smooth(0.5, 0.74, n) : 0;
    let f = Math.max(lead, rest) * smooth(-1, 3, edge) * (1 - smooth(0.85, 1.1, gone));
    if (f > 0 && this.cleared) f *= smooth(-1, 3, this.cleared(x, z));
    if (f > 0 && this.doused) f *= 1 - this.doused(x, z);
    return f;
  }

  /** Share of a strip's water that falls on flames: weak ones count for less. */
  private share(x: number, z: number, yaw: number, s: Swath, minute: number): number {
    const c = Math.cos(yaw), n = Math.sin(yaw), L = 8, W = 3;
    let sum = 0;
    for (let i = 0; i < L; i++) for (let j = 0; j < W; j++) {
      const a = (i / (L - 1) - 0.5) * s.long, b = (j / (W - 1) - 0.5) * s.wide;
      sum += Math.min(1, this.at(x + c * a - n * b, z + n * a + c * b, minute) / 0.35);
    }
    return sum / (L * W);
  }

  /**
   * The best place for a load near (x, z): along the burning edge, where most of the water falls on flames at that minute. A place
   * further away has to be much better to win, one that has been chosen before (last) is not given up for a little more, and places that
   * others aim at (taken, with the metres they need round them) are left to them. null: there is nothing to put out within reach.
   */
  aim(x: number, z: number, minute: number, s: Swath, last?: { x: number; z: number } | null, taken: readonly { x: number; z: number; r: number }[] = []): Hit | null {
    const step = Math.max(11, s.reach / 24), spots: { x: number; z: number; yaw: number; q: number }[] = [];
    for (let dz = -s.reach; dz <= s.reach; dz += step) for (let dx = -s.reach; dx <= s.reach; dx += step) {
      const far = Math.hypot(dx, dz);
      if (far > s.reach) continue;
      const f = this.at(x + dx, z + dz, minute);
      if (f > 0.08) spots.push({ x: x + dx, z: z + dz, yaw: Math.atan2(this.outX, -this.outZ), q: Math.min(1, f / 0.4) - (0.4 * far) / s.reach });
    }
    if (last) { const f = this.at(last.x, last.z, minute); if (f > 0.08) spots.push({ x: last.x, z: last.z, yaw: Math.atan2(this.outX, -this.outZ), q: 1.2 }); }
    spots.sort((a, b) => b.q - a.q);
    let best: Hit | null = null, top = -Infinity;
    const rate = (p: { x: number; z: number; yaw: number }, turn: number, side: number): number => {
      // (a strip has no front and no back: half a turn is no turn)
      const off = s.dir === undefined ? 0 : p.yaw + turn - s.dir, yaw = s.dir === undefined ? p.yaw + turn : s.dir + clamp(off - Math.PI * Math.round(off / Math.PI), -s.turn!, s.turn!), hx = p.x - Math.sin(yaw) * side, hz = p.z + Math.cos(yaw) * side, share = this.share(hx, hz, yaw, s, minute);
      const good = share * (this.shows?.(hx, hz) ?? 1) - 0.3 * (Math.hypot(hx - x, hz - z) / s.reach) - (last ? 0.12 * Math.min(1, Math.hypot(hx - last.x, hz - last.z) / 50) : 0) - (taken.some((t) => Math.hypot(hx - t.x, hz - t.z) < t.r) ? 0.5 : 0);
      if (good > top) { top = good; best = { x: hx, z: hz, yaw, share }; }
      return good;
    };
    // straight along the edge first, and only at the best places a little turned and moved as well
    const tried: { x: number; z: number; yaw: number; good: number }[] = [];
    for (const p of spots) {
      if (tried.some((t) => Math.hypot(t.x - p.x, t.z - p.z) < step * 1.3)) continue;
      tried.push({ ...p, good: rate(p, 0, 0) });
      if (tried.length > 15) break;
    }
    for (const p of tried.sort((a, b) => b.good - a.good).slice(0, 4)) for (const turn of [0, -0.3, 0.3]) for (const side of [0, -7, 7]) if (turn || side) rate(p, turn, side);
    const found = best as Hit | null;
    return found && found.share > 0.04 ? found : null;
  }
}
