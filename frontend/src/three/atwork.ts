// Draws people and machines at work on the 3D landscape: what crew.ts says they do, as bent models (nilgiris/render/puppet.ts), with the
// parts and the spray that belong to it. Fire engines and tankers have turning wheels, flashing lights and a hose with its jet; the
// bulldozer has running tracks, a blade, earth in front of it and exhaust; tools raise dust where they hit the ground.
//
// All of it is a picture. Where a unit is and what it does comes from the simulation, and nothing here goes back to it.
import * as THREE from 'three';
import type { Region } from '../nilgiris/region';
import { buildGear, HOSE, onTrack, SHOE, TRACK_AT, TRACK_LONG, type Gear } from '../nilgiris/render/gear';
import { CARS, carBones, driveCar } from '../nilgiris/render/joints';
import { BONES, PEOPLE, S as Q, solvePerson } from '../nilgiris/render/puppet';
import type { Spray } from '../nilgiris/render/spray';
import type { Things } from '../nilgiris/render/things';
import { aimJet, Dozer, JET, Person, postsOf, seedOf, villagePosts, type Crew, type Hot, type Post } from './crew';

type Tint = [number, number, number, number];
type V3 = [number, number, number];
const { sin, cos, hypot, atan2, abs, min, max, random, PI, exp } = Math;
const clamp = (v: number, a: number, b: number) => (v < a ? a : v > b ? b : v);
const wrap = (a: number) => a - PI * 2 * Math.round(a / (PI * 2));

/** Lamps by model: place on it, colour (blue 0, red 0.35, amber 0.65), and when it flashes within a round. */
const LAMPS: Record<string, readonly { at: V3; tone: number; shift: number }[]> = {
  engine: [{ at: [3.09, 2.76, -0.42], tone: 0, shift: 0 }, { at: [3.09, 2.76, 0.42], tone: 0.35, shift: 0.5 }],
  tanker: [{ at: [3.3, 3.62, -0.55], tone: 0, shift: 0.5 }, { at: [3.3, 3.62, 0.55], tone: 0.35, shift: 0 }],
  dozer: [{ at: [-2.5, 5.0, -1.0], tone: 0.65, shift: 0 }],
  jeep: [{ at: [-0.2, 1.82, 0], tone: 0, shift: 0.25 }],
};
/** Where a vehicle's hose starts: metres forwards, up, to the side. */
const PORT: Record<string, V3> = { engine: [-0.72, 0.95, 1.2], tanker: [0.2, 0.9, 1.3] };
/** Metres beyond which nobody can see a movement, and beyond which no dust or water is worth drawing. */
const SEEN = 620, NEAR = 260;

interface State {
  people: Person[]; dozer: Dozer; roll: number; steer: number; bones: Float32Array | null; x: number; z: number; yaw: number;
  /** the heap in front of the blade when it was left behind */
  berm: { x: number; z: number; yaw: number; k: number }; was: boolean;
  /** the middle of what there is to see */
  fx: number; fz: number; fresh: boolean; jet: number;
  /** the way a bulldozer pushes at the moment */
  pushes?: number;
  /** where it stood and which line it had when somebody began to watch it */
  held?: { x: number; z: number; yaw: number; line: NonNullable<Crew['line']>; does: Crew['does'] };
}

export class AtWork {
  still = false;
  /** The unit that the film shows, or ''. */
  on = ''; private onto = '';
  private t = 0; private dt = 0; private eye = new THREE.Vector3();
  private units = new Map<string, State>(); private folk = new Map<string, { people: Person[]; seen: number }>();
  private bones = new Float32Array(BONES * 12); private q = new THREE.Quaternion(); private p = new THREE.Quaternion(); private r = new THREE.Quaternion();
  private v = new THREE.Vector3(); private w = new THREE.Vector3(); private X = new THREE.Vector3(1, 0, 0); private Z = new THREE.Vector3(0, 0, 1);
  private near = new Map<string, { at: number; f: ReturnType<Hot> }>();
  private wind = { x: 0, z: 0 };

  constructor(private things: Things, private spray: Spray, private region: Region, private burns: Hot) {
    for (const g of ['nozzle', 'hose', 'shoe', 'earth', 'log'] as Gear[]) things.shape(g, buildGear(g), null, g === 'hose' ? 320 : g === 'shoe' ? 420 : 24);
  }

  begin(t: number, dt: number, eye: { x: number; y: number; z: number }, wind: { x: number; z: number }) {
    if (!this.on) this.onto = '';
    this.t = t; this.dt = dt; this.eye.set(eye.x, eye.y, eye.z); this.wind = wind;
    if (this.near.size > 300) this.near.clear();
    for (const [k, f] of this.folk) if (t - f.seen > 20 || f.seen > t) this.folk.delete(k);
  }
  keep(ids: ReadonlySet<string>) { for (const k of this.units.keys()) if (!ids.has(k)) this.units.delete(k); }
  /** Where a unit's work is to be seen, for the film. */
  focus(id: string): { x: number; z: number; yaw?: number } | undefined { const u = this.units.get(id); return u && !u.fresh ? { x: u.fx, z: u.fz, ...(u.pushes === undefined ? {} : { yaw: u.pushes }) } : undefined; }

  /** Looked up every two seconds: so long a hose stays on a place. */
  private hot: Hot = (x, z, reach) => {
    const k = `${Math.round(x / 5)},${Math.round(z / 5)},${reach}`; let n = this.near.get(k);
    if (!n || this.t - n.at > (reach > 100 ? 1.5 : 2.2) || n.at > this.t) this.near.set(k, (n = { at: this.t, f: this.burns(x, z, reach) }));
    return n.f;
  };
  private far(x: number, z: number) { return hypot(x - this.eye.x, this.eye.y - this.region.height(x, z), z - this.eye.z); }
  private slope(x: number, z: number) { const g = this.region.base(x, z); return { dx: g.dx, dz: g.dz }; }

  // ---------------------------------------------------------------- vehicles with their crews

  /** One unit. x, z, yaw: where its vehicle should stand (of a bulldozer: ignored while it works); active: called out, its lights flash. */
  unit(o: Crew & { model: string; active: boolean }): { x: number; z: number; at: { x: number; z: number } } {
    let u = this.units.get(o.id);
    const { dt, still } = this;
    if (!u) this.units.set(o.id, (u = { people: [], dozer: new Dozer(), roll: 0, steer: 0, bones: CARS[o.model] ? new Float32Array(carBones(CARS[o.model]) * 12) : null, x: o.x, z: o.z, yaw: o.yaw, berm: { x: 0, z: 0, yaw: 0, k: 0 }, was: false, fx: o.x, fz: o.z, fresh: true, jet: 0 }));
    // a line grows by a whole cell of the study at a time: whoever watches a crew from close by sees it finish where it is, and it moves on afterwards
    const h = u.held, l = o.line;
    if (l && h && !u.fresh && (this.on === o.id || this.far(u.x, u.z) < 110) && hypot(h.line.x - l.x, h.line.z - l.z) < 1 && abs(h.line.e * l.s - h.line.s * l.e) < 0.02 && l.half >= h.line.half - 0.01) o = { ...o, x: h.x, z: h.z, yaw: h.yaw, line: h.line, does: o.kind === 'dozer' ? h.does : o.does };
    else u.held = l ? { x: o.x, z: o.z, yaw: o.yaw, line: { ...l }, does: o.does } : undefined;
    // a bulldozer pushes into the wood while its line grows; once it is finished it cleans up the other way, back along the open strip
    const back = o.kind === 'dozer' && o.does === 'holds' && !!o.line;
    if (back) o = { ...o, line: { ...o.line!, e: -o.line!.e, s: -o.line!.s, side: -o.line!.side } };
    u.pushes = undefined;
    const works = o.kind === 'dozer' && !!o.line && (o.does === 'builds' || o.does === 'holds'), L = o.line;
    let gx = o.x, gz = o.z, gyaw = o.yaw, mid = { x: o.x, z: o.z };
    if (works && L) {
      // along the line, near the end that it built last
      const to = back ? min(L.half, 17 - L.half) : L.half + 1.5, from = max(to - 15, -L.half - 4), on = (a: number) => ({ x: L.x + L.e * a, z: L.z + L.s * a });
      if (!still) u.dozer.step(from, to, dt); else { u.dozer.a = (from + to) / 2; }
      ({ x: gx, z: gz } = on(u.dozer.a)); u.pushes = gyaw = atan2(L.s, L.e); mid = on((from + to) / 2);
    }
    // it drives to its place and does not jump there
    const dx = gx - u.x, dz = gz - u.z, d = hypot(dx, dz);
    if (u.fresh || still || d > 900) { u.x = gx; u.z = gz; u.yaw = gyaw; u.fresh = false; } else {
      const k = min(1, (1 - exp(-dt * (works && d < 4 ? 9 : 2.4))) + (dt * 1.5) / max(d, 0.3)), mx = dx * k, mz = dz * k, v = hypot(mx, mz) / max(dt, 1e-3), drives = d > 2.2 && v > 0.8, was = u.yaw;
      u.x += mx; u.z += mz;
      const want = drives ? atan2(dz, dx) : gyaw;
      u.yaw = wrap(u.yaw + clamp(wrap(want - u.yaw) * (1 - exp(-dt * (drives ? 5 : 2.2))), -2.6 * dt, 2.6 * dt));
      u.roll += (mx * cos(u.yaw) + mz * sin(u.yaw)); const rate = wrap(u.yaw - was) / max(dt, 1e-3);
      u.steer += (clamp((rate * 4.2) / max(v, 2), -0.5, 0.5) - u.steer) * (1 - exp(-dt * 5));
      if (drives && v > 3 && !still && this.far(u.x, u.z) < NEAR && random() < dt * min(16, v * 1.2)) this.dust(u.x - cos(u.yaw) * 3.4, u.z - sin(u.yaw) * 3.4, 0.7 + random(), 0.55, 1.2);
    }
    this.vehicle(o, u);
    this.crew(o, u, mid);
    return { x: u.x, z: u.z, at: { x: o.x, z: o.z } };
  }

  private vehicle(o: { model: string; active: boolean; does: Crew['does']; kind: Crew['kind']; id: string }, u: State) {
    const { x, z } = u, y = this.region.height(x, z), far = this.far(x, z), T = this.things, D = u.dozer, dozer = o.model === 'dozer', q = T.attitude(u.yaw, { slope: this.slope(x, z) }, this.q), runs = o.active && !this.still, t = this.t;
    // an engine that runs shakes the machine; pushing earth lifts its back a little
    if (runs && far < NEAR) { const hum = dozer ? 0.0045 : 0.0012; q.multiply(this.p.setFromAxisAngle(this.Z, hum * sin(t * 71) + (dozer ? 0.012 * sin(t * 2.7) * min(1, abs(D.v)) - 0.02 * (D.digs ? D.load : 0) : 0))).multiply(this.p.setFromAxisAngle(this.X, hum * sin(t * 83 + 1) + (dozer ? 0.014 * sin(t * 1.9 + 1) * min(1, abs(D.v)) : 0))); }
    if (u.bones) driveCar(CARS[o.model], u.roll, u.steer, D.lift * 0.24, u.bones);
    T.pose(o.model, x, y, z, q, { bones: u.bones ?? undefined });
    const at = (a: V3) => this.v.set(a[0], a[1], a[2]).applyQuaternion(q).add(this.w.set(x, y, z));
    if (runs && far < 2600) for (const l of LAMPS[o.model] ?? []) {
      // two short flashes, then a pause
      const p = (((t * 1.25 + l.shift + seedOf(o.id)) % 1) + 1) % 1, k = p < 0.09 || (p > 0.17 && p < 0.26) ? 1 : 0.06, a = at(l.at);
      this.spray.lamp(a.x, a.y, a.z, 1.5, l.tone, k);
    }
    if (dozer && far < 420) {
      // the plates of both tracks run round its wheels
      const n = Math.round(TRACK_LONG / SHOE), way = { x: 0, y: 0, a: 0 };
      for (let i = 0; i < n; i++) {
        onTrack(D.ran + (i / n) * TRACK_LONG, way); this.r.copy(q).multiply(this.p.setFromAxisAngle(this.Z, way.a));
        for (const s of [-1, 1]) { const a = at([way.x, way.y, s * TRACK_AT]); T.pose('shoe', a.x, a.y, a.z, this.r); }
      }
    }
    if (dozer) {
      const digs = D.digs, blade = at([3.75, 0, 0]);
      if (digs) { u.berm.x = blade.x; u.berm.z = blade.z; u.berm.yaw = u.yaw; u.berm.k = max(u.berm.k * 0.98, 0.32 + 0.6 * D.load); } else u.berm.k = max(0, u.berm.k - this.dt * 0.035);
      if (u.berm.k > 0.12 && far < 700) T.put('earth', u.berm.x, this.region.height(u.berm.x, u.berm.z) - 0.05, u.berm.z, u.berm.yaw, { scale: u.berm.k, slope: this.slope(u.berm.x, u.berm.z) });
      if (runs && far < NEAR) {
        const e = this.dt, hard = digs ? 1 : abs(D.v) > 0.3 ? 0.6 : 0.3;
        if (random() < e * 16 * hard) { const s = at([0.92, 4.45, 0.37]); this.spray.add('smoke', s.x, s.y, s.z, (random() - 0.5) * 0.5, 2.2 + 1.6 * hard, (random() - 0.5) * 0.5, 0.2 + 0.16 * hard + random() * 0.12, 1.5 + random() * 1.3, y, 0.35 + 0.5 * hard); }
        if (digs && random() < e * 15) { const s = at([3.8 + random(), 0.2 + random() * 0.4, (random() - 0.5) * 4.6]); this.spray.add('dust', s.x, s.y, s.z, cos(u.yaw) * 1.4 + (random() - 0.5) * 1.6, 0.5 + random() * 0.9, sin(u.yaw) * 1.4 + (random() - 0.5) * 1.6, 0.5 + random() * 0.6, 1.2 + random() * 1.3, y, 0.8); }
        if (abs(D.v) > 0.3 && random() < e * 9) { const s = at([-3.1 + random() * 1.2, 0.15, (random() < 0.5 ? -1 : 1) * TRACK_AT]); this.spray.add('dust', s.x, s.y, s.z, (random() - 0.5) * 1.2, 0.4 + random() * 0.5, (random() - 0.5) * 1.2, 0.45 + random() * 0.5, 1 + random(), y, 0.6); }
      }
    }
  }

  private crew(o: Crew & { model: string }, u: State, mid: { x: number; z: number }) {
    const posts = postsOf({ ...o, ...(o.kind === 'dozer' ? mid : { x: o.x, z: o.z }) }, this.hot), L = o.line, out = o.kind === 'dozer' ? 5.4 : 2.6;
    // they get off on the side that is safe
    const n = L ? [-L.s * L.side, L.e * L.side] : [sin(u.yaw), -cos(u.yaw)], away = o.kind === 'dozer' ? 1 : L ? -1 : 1, from = { x: u.x + n[0] * out * away, z: u.z + n[1] * out * away };
    if (!posts.length) { u.people.length = 0; u.fx = u.x; u.fz = u.z; return; }
    // whoever sees them for the first time finds them at work already, and so does the film when it sets off to them
    const first = (!u.was && this.far(u.x, u.z) > SEEN) || (this.on === o.id && this.onto !== o.id && this.far(u.x, u.z) > 60);
    if (this.on === o.id) this.onto = o.id; u.was = this.far(u.x, u.z) < SEEN;
    let sx = 0, sz = 0;
    posts.forEach((p, i) => {
      const a = (u.people[i] ??= new Person(seedOf(`${o.id}#${i}`)));
      if (first && !this.still) a.stay(p, this.t);
      this.person(a, p, first ? null : from);
      sx += a.x; sz += a.z;
    });
    u.people.length = posts.length; sx /= posts.length; sz /= posts.length;
    // what there is to see: the machine, the hose with its engine, or the people with their tools
    const dozer = o.kind === 'dozer', k = dozer ? 0.2 : o.kind === 'hand_crew' && o.line ? 1 : 0.5, bx = dozer ? mid.x + (u.x - mid.x) * 0.7 : u.x, bz = dozer ? mid.z + (u.z - mid.z) * 0.7 : u.z;
    u.fx = bx + (sx - bx) * k; u.fz = bz + (sz - bz) * k;
    const man = u.people[0], port = PORT[o.model];
    if (posts[0].act === 'hose' && port) this.water(u, man, u.people[1], posts[0], port);
  }

  // ---------------------------------------------------------------- people

  /** Lets somebody do something and draws them. */
  private person(a: Person, p: Post, from: { x: number; z: number } | null, tint?: Tint, size = 1) {
    const at = this.still ? a.seed * 7 + 1 : this.t;
    if (this.far(p.x, p.z) > SEEN) { a.stay(p, at); return; }
    if (this.still) a.stay(p, at); else a.step(p, this.t, this.dt, from);
    const g = this.region.base(a.x, a.z), c = cos(a.yaw), s = sin(a.yaw), r = PEOPLE[p.model], y = this.region.height(a.x, a.z), T = this.things;
    solvePerson(r, a.mover.P, this.bones, 0, a.reach, [clamp(g.dx * c + g.dz * s, -0.6, 0.6), clamp(g.dz * c - g.dx * s, -0.6, 0.6)]);
    T.put(p.model, a.x, y, a.z, a.yaw, { bones: this.bones, tint, scale: size });
    if (p.act === 'saw') T.put('log', p.x + cos(p.yaw) * 0.82 - sin(p.yaw) * 0.14, this.region.height(p.x, p.z) - 0.03, p.z + sin(p.yaw) * 0.82 + cos(p.yaw) * 0.14, p.yaw + 0.45, { slope: this.slope(p.x, p.z) });
    if (this.still || a.going || this.far(a.x, a.z) > NEAR * 0.7) return;
    // what their tools do to the ground
    const [tx, ty, tz] = a.reach.tip, x = a.x + c * tx - s * tz, z = a.z + s * tx + c * tz, S = this.spray, act = a.act;
    if (a.hits) for (let i = 0; i < (act === 'beat' ? 5 : 4); i++) S.add(act === 'beat' && i < 2 ? 'smoke' : 'dust', x + (random() - 0.5) * 0.4, y + 0.1, z + (random() - 0.5) * 0.4, (random() - 0.5) * 2.2, 0.6 + random(), (random() - 0.5) * 2.2, 0.16 + random() * 0.2, 0.7 + random() * 0.6, y, 0.9);
    else if (act === 'rake' && ty < 0.1 && random() < this.dt * 9) S.add('dust', x, y + 0.05, z, -c * 0.8 + (random() - 0.5), 0.3 + random() * 0.4, -s * 0.8 + (random() - 0.5), 0.14 + random() * 0.18, 0.7 + random() * 0.6, y, 0.8);
    else if (act === 'saw' && a.mover.P[Q.ty] < 0.66 && random() < this.dt * 34) S.add('dust', x - c * 0.2, y + 0.5, z - s * 0.2, -c * 1.6 + (random() - 0.5) * 1.4, 0.4 + random() * 0.8, -s * 1.6 + (random() - 0.5) * 1.4, 0.07 + random() * 0.08, 0.5 + random() * 0.4, y, 1);
  }

  /** People who live or work somewhere: n of them round a place. */
  village(key: string, x: number, z: number, n: number, room: number, tints: readonly Tint[]) {
    if (hypot(x - this.eye.x, z - this.eye.z) > SEEN + 40) return;
    const seed = seedOf(key); let f = this.folk.get(key);
    if (!f) this.folk.set(key, (f = { people: [], seen: this.t }));
    f.seen = this.t;
    villagePosts(x, z, n, room, seed, this.hot).forEach((p, i) => this.person((f!.people[i] ??= new Person(seedOf(`${key}#${i}`))), p, null, tints[(i + Math.floor(seed * 4)) % tints.length], 0.93 + 0.09 * seedOf(`${key}/${i}`)));
  }
  /** A forest guard at a post: goes up and down, looks round, talks on the radio. */
  guard(key: string, x: number, z: number, yaw: number) {
    if (hypot(x - this.eye.x, z - this.eye.z) > SEEN + 40) return;
    let g = this.folk.get(key);
    if (!g) this.folk.set(key, (g = { people: [new Person(seedOf(key))], seen: this.t }));
    g.seen = this.t;
    const f = this.hot(x, z, 2600), calls = (this.t / 17 + g.people[0].seed) % 1 < 0.4;
    this.person(g.people[0], { model: 'guard', act: calls ? 'radio' : f ? 'point' : 'look', x, z, yaw: f ? atan2(f.z - z, f.x - x) : yaw, ...(f || calls ? {} : { to: { x: x + sin(yaw) * 6, z: z - cos(yaw) * 6 } }) }, null);
  }

  // ---------------------------------------------------------------- the hose

  private water(u: State, man: Person, second: Person | undefined, post: Post, port: V3) {
    const { dt } = this, t = this.still ? 0 : this.t, R = this.region, far = this.far(man.x, man.z), T = this.things;
    if (far > 320) return;
    const sprays = man.act === 'hose' && !this.still, y = R.height(man.x, man.z), c = cos(man.yaw), s = sin(man.yaw);
    // where it should land: on flames if there are any in reach, else on the ground that must not catch fire
    const f = this.hot(post.x, post.z, JET.reach), base = f ? clamp(hypot(f.x - man.x, f.z - man.z), JET.least, JET.reach) : 17, dir = f ? atan2(f.z - man.z, f.x - man.x) : post.yaw;
    const sweep = (f ? 0.09 : 0.3) * sin(t * 0.62 + man.seed * 6), out = base + (f ? 1.6 : 3.5) * sin(t * 0.95 + man.seed * 9), aim = dir + sweep;
    man.round += (clamp(wrap(aim - man.yaw), -0.75, 0.75) - man.round) * (this.still ? 1 : 1 - exp(-dt * 2.5));
    const lx = man.x + cos(aim) * out, lz = man.z + sin(aim) * out, floor = R.height(lx, lz);
    u.jet -= dt;
    if (u.jet <= 0) { u.jet = 0.15; this.aimed.set(u, aimJet(out, y + 1.1 - floor, this.wind.x * cos(aim) + this.wind.z * sin(aim))); }
    man.up += ((this.aimed.get(u) ?? 0.35) - man.up) * (this.still ? 1 : 1 - exp(-dt * 3));
    // the nozzle in both hands, or in the right one on the way there
    const h = man.reach, hold = sprays ? h.hold : h.b, way: V3 = sprays ? h.dir : [0.94, -0.33, 0], nx = man.x + c * hold[0] - s * hold[2], ny = y + hold[1], nz = man.z + s * hold[0] + c * hold[2], vx = c * way[0] - s * way[2], vy = way[1], vz = s * way[0] + c * way[2];
    T.pose('nozzle', nx, ny, nz, this.q.setFromUnitVectors(this.X, this.v.set(vx, vy, vz).normalize()));
    this.hose(u, port, [nx - vx * 0.22, ny - vy * 0.22, nz - vz * 0.22], man, second);
    if (!sprays || far > NEAR || man.mover.changing) return;
    const n = Math.floor(dt * 80 + random());
    for (let i = 0; i < n; i++) {
      const j = random(), v = JET.speed * (0.97 + 0.05 * random()), k = JET.speed * dt * j;
      this.spray.add('water', nx + vx * (0.42 + k), ny + vy * (0.42 + k), nz + vz * (0.42 + k), vx * v + (random() - 0.5) * 0.9, vy * v + (random() - 0.5) * 0.9, vz * v + (random() - 0.5) * 0.9, 0.1 + random() * 0.09, 6, floor, 1.7);
    }
    // fine spray at the nozzle
    if (random() < dt * 9) this.spray.add('mist', nx + vx * 0.7, ny + vy * 0.7, nz + vz * 0.7, vx * 5, vy * 5 + 0.3, vz * 5, 0.16 + random() * 0.2, 0.5 + random() * 0.4, y, 0.35);
  }
  private aimed = new WeakMap<State, number>();

  /** From the side of the engine over the ground to the second man and the nozzle, in pieces. */
  private hose(u: State, port: V3, end: V3, man: Person, second: Person | undefined) {
    const R = this.region, y0 = R.height(u.x, u.z), side = (man.x - u.x) * -sin(u.yaw) + (man.z - u.z) * cos(u.yaw) >= 0 ? 1 : -1, q = this.things.attitude(u.yaw, { slope: this.slope(u.x, u.z) }, this.q);
    const at = (x: number, y: number, z: number): V3 => { const p = this.v.set(x, y, z * side).applyQuaternion(q); return [u.x + p.x, y0 + p.y, u.z + p.z]; };
    const land = (x: number, z: number): V3 => [x, R.height(x, z) - 0.01, z], a = at(...port), b = at(port[0] - 0.25, 0, port[2] + 0.95), c = cos(man.yaw), s = sin(man.yaw);
    const two = second ?? man, hip: V3 = second && !second.going ? [second.x + c * 0.18 - s * 0.24, R.height(second.x, second.z) + 0.86, second.z + s * 0.18 + c * 0.24] : [end[0] - c * 0.6, (end[1] + R.height(man.x, man.z)) / 2, end[2] - s * 0.6];
    const back = land(two.x - c * 1.5 + s * 0.3, two.z - s * 1.5 - c * 0.3), dx = back[0] - b[0], dz = back[2] - b[2], l = hypot(dx, dz) || 1, bow = min(2.4, l * 0.28);
    const P: V3[] = [a, [b[0], a[1] * 0.35 + R.height(b[0], b[2]) * 0.65, b[2]], land(b[0] + (dx * 0.22) - (dz / l) * bow, b[2] + dz * 0.22 + (dx / l) * bow), land(b[0] + dx * 0.55 + (dz / l) * bow * 0.6, b[2] + dz * 0.55 - (dx / l) * bow * 0.6), back, hip, end];
    // a smooth curve through these places, cut into pieces of the same length
    const N = P.length - 1, line: V3[] = [];
    for (let i = 0; i < N; i++) for (let k = 0; k < 14; k++) {
      const w = k / 14, p0 = P[max(0, i - 1)], p1 = P[i], p2 = P[i + 1], p3 = P[min(N, i + 2)];
      line.push([0, 1, 2].map((j) => p1[j] + 0.5 * w * (p2[j] - p0[j] + w * (2 * p0[j] - 5 * p1[j] + 4 * p2[j] - p3[j] + w * (3 * (p1[j] - p2[j]) + p3[j] - p0[j])))) as V3);
    }
    line.push(P[N]);
    let from = line[0], i = 1, count = 0;
    while (i < line.length && count < 130) {
      while (i < line.length && hypot(line[i][0] - from[0], line[i][1] - from[1], line[i][2] - from[2]) < HOSE) i++;
      const to = line[min(i, line.length - 1)], X = to[0] - from[0], Z = to[2] - from[2], Y = to[1] - from[1], d = hypot(X, Y, Z) || 1, k = i < line.length ? HOSE / d : 1, next: V3 = [from[0] + X * k, from[1] + Y * k, from[2] + Z * k];
      // (nothing sinks into the ground)
      if (i < line.length - 16) next[1] = max(next[1], R.height(next[0], next[2]) - 0.01);
      this.things.pose('hose', from[0], from[1], from[2], this.r.setFromUnitVectors(this.X, this.v.set(next[0] - from[0], next[1] - from[1], next[2] - from[2]).normalize()));
      from = next; count++;
    }
  }

  private dust(x: number, z: number, size: number, thick: number, up: number) { const y = this.region.height(x, z); this.spray.add('dust', x + (random() - 0.5) * 2, y + 0.3, z + (random() - 0.5) * 2, (random() - 0.5) * 1.5, up * random(), (random() - 0.5) * 1.5, size, 1.2 + random() * 1.4, y, thick); }
}
