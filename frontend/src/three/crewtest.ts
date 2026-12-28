// Node test: how the people and the vehicles move (nilgiris/render/puppet.ts, joints.ts) and what they do at a fire (crew.ts), on the
// models that the page shows. From frontend/:  npm run crew:test
//
// Checked is what an eye would notice from close by: somebody who stands like a statue, a foot that slides, a hand beside its tool, a
// rake that scratches the air, wheels that skid, water that misses.
import { BONE, BONES, PEOPLE, S, solvePerson, type Act } from '../nilgiris/render/puppet';
import { CARS, carBones, driveCar, skinOf } from '../nilgiris/render/joints';
import { onTrack, TRACK_LONG } from '../nilgiris/render/gear';
import { aimJet, Dozer, JET, Person, postsOf, seedOf, throws, villagePosts, type Crew, type Hot, type Post } from './crew';

declare const process: { env: Record<string, string | undefined>; exitCode?: number };
const nodeImport = (m: string) => import(/* @vite-ignore */ m);
let failed = 0, n = 0;
const check = (name: string, ok: boolean, note = '') => { n++; if (!ok) failed++; console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${note ? `  (${note})` : ''}`); };
const DT = 1 / 30, { hypot, abs, min, max, cos, sin } = Math;
const far = (a: ArrayLike<number>, b: ArrayLike<number>) => hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
/** Where a matrix of three rows brings a point. */
const by = (m: Float32Array, b: number, x: number, y: number, z: number): [number, number, number] => { const o = b * 12; return [m[o] * x + m[o + 1] * y + m[o + 2] * z + m[o + 3], m[o + 4] * x + m[o + 5] * y + m[o + 6] * z + m[o + 7], m[o + 8] * x + m[o + 9] * y + m[o + 10] * z + m[o + 11]]; };

async function main() {
  const { readFileSync } = await nodeImport('node:fs'), { gunzipSync } = await nodeImport('node:zlib'), dir = process.env.NILGIRIS_DATA ?? 'public/nilgiris/';
  /** the points and triangles of a model as things.ts reads them, metres */
  const model = (id: string) => {
    let b = readFileSync(`${dir}things/${id}.bin`) as Uint8Array;
    if (b[0] === 0x1f && b[1] === 0x8b) b = gunzipSync(b) as Uint8Array;
    const u = new Uint8Array(b), v = new DataView(u.buffer), k = v.getUint32(0, true), h = JSON.parse(new TextDecoder().decode(u.subarray(4, 4 + k))) as { min: number[]; ext: number; hi: { v: number; t: number } }, m = h.hi.v, P = new Float32Array(m * 3), at = 4 + k;
    for (let i = 0; i < m * 3; i++) P[i] = h.min[i % 3] + (v.getUint16(at + i * 2, true) / 65535) * h.ext;
    const t = at + m * (6 + 3 + 4), wide = m >= 65536, index = new Uint32Array(h.hi.t * 3);
    for (let i = 0; i < index.length; i++) index[i] = wide ? v.getUint32(t + i * 4, true) : v.getUint16(t + i * 2, true);
    return { P, index };
  };

  // ---- skin and bones
  const people = Object.keys(PEOPLE), skins = people.map((id) => ({ id, ...model(id), s: skinOf(id, model(id).P, model(id).index)! }));
  const whole = skins.every(({ P, s }) => { for (let i = 0; i < P.length / 3; i++) { let k = 0; for (let j = 0; j < 4; j++) { k += s.skin.share[i * 4 + j]; if (s.skin.bone[i * 4 + j] >= s.bones) return false; } if (abs(k - 255) > 2) return false; } return true; });
  const idle = skins.flatMap(({ id, P, s }) => { const much = new Float64Array(BONES); for (let i = 0; i < (P.length / 3) * 4; i++) much[s.skin.bone[i]] += s.skin.share[i] / 255; return Object.entries(BONE).filter(([name, b]) => much[b] < 20 && (name !== 'tool' || PEOPLE[id].tool)).map(([name]) => `${id} ${name}`); });
  check('every point of a person hangs on its bones, and every bone moves something', whole && !idle.length, idle.length ? idle.join(', ') : `${people.length} people, ${skins.reduce((a, q) => a + q.P.length / 3, 0)} points`);

  // ---- every movement, twelve seconds of it
  const DO: [string, Act][] = [['guard', 'look'], ['guard', 'point'], ['guard', 'radio'], ['guard', 'signal'], ['guard', 'talk'], ['villager_a', 'talk'], ['villager_a', 'wave'], ['villager_a', 'point'], ['villager_a', 'look'], ['crew_walk', 'look'], ['crew_rake', 'rake'], ['crew_saw', 'saw'], ['crew_walk', 'beat'], ['crew_walk', 'dig'], ['crew_walk', 'hose'], ['crew_walk', 'haul']];
  const seen = DO.map(([id, act]) => {
    const p = new Person(0.37), post: Post = { model: id, act, x: 0, z: 0, yaw: 0 }, out = new Float32Array(BONES * 12), was = [[0, 0, 0], [0, 0, 0], [0, 0, 0]], r = PEOPLE[id], R = p.reach;
    let still = 0, longest = 0, low = Infinity, high = -Infinity, nan = 0, off = 0, quick = 0, hits = 0, slips = 0, last: number[][] | null = null;
    p.stay(post, 0);
    for (let i = 0; i < 360; i++) {
      p.step(post, i * DT, DT, null); solvePerson(r, p.mover.P, out, 0, R);
      if (out.some((q) => !Number.isFinite(q))) nan++;
      if (p.hits) hits++;
      const now = [[...R.a], [...R.b], by(out, BONE.head, ...r.top)];
      // (whoever has moved a hand or the head by 2 cm does not stand still)
      if (now.some((q, j) => far(q, was[j]) > 0.02)) { now.forEach((q, j) => { was[j] = q; }); still = 0; } else still += DT;
      longest = max(longest, still);
      if (last) { quick = max(quick, ...now.map((q, j) => far(q, last![j]) / DT)); }
      const feet = [[...R.fa], [...R.fb]];
      if (last && act !== 'rake' && act !== 'haul') slips = max(slips, min(far(feet[0], last[3]), far(feet[1], last[4])) / DT);
      last = [...now, ...feet];
      if (i < 30) continue;
      low = min(low, R.tip[1]); high = max(high, R.tip[1]);
      // how far the hands that hold the tool are from its shaft
      const P = p.mover.P, line = (w: number[]) => { const d = [w[0] - R.hold[0], w[1] - R.hold[1], w[2] - R.hold[2]], k = d[0] * R.dir[0] + d[1] * R.dir[1] + d[2] * R.dir[2]; return hypot(d[0] - k * R.dir[0], d[1] - k * R.dir[1], d[2] - k * R.dir[2]); };
      if (P[S.has] > 0.9) { if (P[S.ga] > 0.95) off = max(off, line(R.a)); if (P[S.gb] > 0.95) off = max(off, line(R.b)); }
    }
    return { id, act, longest, low, high, nan, off, quick, hits, slips };
  });
  const of = (act: Act) => seen.find((q) => q.act === act)!;
  check('no movement ever falls apart', seen.every((q) => q.nan === 0), `${seen.length} of them`);
  check('nobody stands like a statue', seen.every((q) => q.longest < 2.5), `longest without: ${[...seen].sort((a, b) => b.longest - a.longest).slice(0, 3).map((q) => `${q.act} ${q.longest.toFixed(1)} s`).join(', ')}`);
  check('hands do not jump', seen.every((q) => q.quick < 9), `at most ${max(...seen.map((q) => q.quick)).toFixed(1)} m a second`);
  check('hands are on the tool they work with', ['rake', 'saw', 'beat', 'dig'].every((a) => of(a as Act).off < (a === 'saw' ? 0.2 : 0.13)), ['rake', 'saw', 'beat', 'dig'].map((a) => `${a} ${(of(a as Act).off * 100).toFixed(0)} cm`).join(', '));
  check('rake, spade and beater reach the ground and are lifted off it', (['rake', 'beat', 'dig'] as Act[]).every((a) => of(a).low < 0.12 && of(a).low > -0.25 && of(a).high > of(a).low + 0.12), (['rake', 'beat', 'dig'] as Act[]).map((a) => `${a} ${of(a).low.toFixed(2)} to ${of(a).high.toFixed(2)} m`).join(', '));
  check('every blow raises dust once', of('beat').hits >= 7 && of('beat').hits <= 10 && of('dig').hits >= 5 && of('dig').hits <= 8, `${of('beat').hits} blows and ${of('dig').hits} cuts in 12 s`);
  check('while they work one foot at least stands firm', seen.every((q) => q.slips < 0.25), `${max(...seen.map((q) => q.slips)).toFixed(2)} m a second at most`);

  // ---- on their feet
  const goes = (id: string, d: number) => {
    const p = new Person(0.6), post: Post = { model: id, act: 'look', x: d, z: 0, yaw: 0 }, out = new Float32Array(BONES * 12), R = p.reach, slide: number[] = [];
    p.stay({ ...post, x: 0 }, 0);
    let last: number[][] | null = null, ran = false, t = 0;
    for (; t < 30 && !(t > 1 && !p.going); t += DT) {
      p.step(post, t, DT, null); solvePerson(PEOPLE[id], p.mover.P, out, 0, R);
      const feet = [R.fa, R.fb].map((f) => [p.x + f[0] * cos(p.yaw) - f[2] * sin(p.yaw), f[1], p.z + f[0] * sin(p.yaw) + f[2] * cos(p.yaw)]);
      // the foot on the ground stays there; who runs is in the air at times
      if (last && t > 1.2 && p.going && abs(d - p.x) > 1.5) { const down = feet.map((f, i) => (f[1] < 0.13 && last![i][1] < 0.13 ? far(f, last![i]) / DT / p.speed : Infinity)), k = min(...down); if (k < Infinity) slide.push(k); }
      if (p.act === 'run') ran = true;
      last = feet;
    }
    slide.sort((a, b) => a - b);
    return { slide: slide[Math.floor(slide.length * 0.9)], ran, t, there: abs(p.x - d) < 0.2 };
  };
  const walk = goes('crew_walk', 7), run = goes('crew_walk', 30);
  check('who walks puts one foot in front of the other without sliding', walk.there && !walk.ran && walk.slide < 0.3, `${(walk.slide * 100).toFixed(0)}% of the speed`);
  check('who has a long way runs, and gets there', run.there && run.ran && run.slide < 0.45, `30 m in ${run.t.toFixed(0)} s, a foot slides at ${(run.slide * 100).toFixed(0)}% of the speed`);

  // ---- vehicles
  const cars = Object.keys(CARS), points = cars.map((id) => { const { P, index } = model(id), s = skinOf(id, P, index)!, many = new Array<number>(s.bones).fill(0); for (let i = 0; i < P.length / 3; i++) for (let j = 0; j < 4; j++) if (s.skin.share[i * 4 + j] > 127) many[s.skin.bone[i * 4 + j]]++; return { id, many, all: P.length / 3 }; });
  check('each wheel and the blade have their own part of the model, and the body keeps the rest', points.every((q) => q.many.every((k) => k > 30) && q.many[0] > q.all * 0.35), points.map((q) => `${q.id} ${q.many.join('/')}`).join(', '));
  const skid = cars.filter((id) => CARS[id].wheels.length).flatMap((id) => { const r = CARS[id], a = new Float32Array(carBones(r) * 12), b = new Float32Array(carBones(r) * 12), go = 0.05; driveCar(r, 3, 0, 0, a); driveCar(r, 3 + go, 0, 0, b); return r.wheels.map((w, i) => { const ang = 3 / w.r, z = w.z ?? 0; /* the point that touches the ground at that moment */ const x0 = w.x + w.r * sin(ang), y0 = w.y - w.r * cos(ang), p = by(a, i + 1, x0, y0, z), q = by(b, i + 1, x0, y0, z); return { low: abs(p[1] - (w.y - w.r)), slip: abs(q[0] - p[0] + go) }; }); });
  check('wheels roll and do not skid', skid.length === 7 && skid.every((q) => q.low < 0.01 && q.slip < 0.002), `${skid.length} axles and front wheels`);
  { const r = CARS.dozer, a = new Float32Array(carBones(r) * 12), up = by((driveCar(r, 0, 0, 0.24, a), a), 1, 3.6, 0.1, 0)[1] - 0.1; check('the blade comes well off the ground', up > 0.6 && up < 1.5, `${up.toFixed(2)} m`); }
  { let worst = 0; const p = { x: 0, y: 0, a: 0 }, q = { x: 0, y: 0, a: 0 }; for (let i = 0; i < 400; i++) { onTrack((i / 400) * TRACK_LONG, p); onTrack(((i + 1) / 400) * TRACK_LONG, q); worst = max(worst, abs(hypot(q.x - p.x, q.y - p.y) - TRACK_LONG / 400)); } check('the plates of a track run round it evenly', worst < 0.02, `${TRACK_LONG.toFixed(1)} m long`); }

  // ---- the bulldozer
  { const D = new Dozer(); let there = 0, back = 0, was = false, out = 0, most = 0, dragged = 0, air = 0; for (let t = 0; t < 90; t += DT) { D.step(20, 35, DT); const pushes = D.v > 0.3; if (pushes && !was) there++; if (!pushes && was) back++; was = pushes; out = max(out, 20 - D.a, D.a - 35); most = max(most, abs(D.v)); if (D.v < -0.5 && D.lift < 0.5) dragged++; if (D.digs && D.lift > 0.25) air++; } check('a bulldozer pushes, lifts its blade, backs up and pushes again', there >= 3 && back >= 3 && out < 1 && most < 3 && !dragged && !air, `${there} times in 90 s, at most ${most.toFixed(1)} m a second`); }

  // ---- hoses
  const jets = [8, 11, 14, 17, 20, 23, 26].flatMap((d) => [-4, 0, 4].map((drop) => ({ d, drop, off: abs(throws(aimJet(d, drop + 1.1), drop + 1.1) - d) })));
  check('the water of a hose comes down where it is aimed at, uphill and downhill', jets.every((q) => q.off < 1.7), `at most ${max(...jets.map((q) => q.off)).toFixed(1)} m beside it, up to ${JET.reach} m away; worst at ${jets.reduce((a, b) => (b.off > a.off ? b : a)).d} m, ${jets.reduce((a, b) => (b.off > a.off ? b : a)).drop} m lower`);

  // ---- who does what
  const none: Hot = () => null, near: Hot = (x, z, reach) => (hypot(x - 10, z + 22) <= reach ? { x: 10, z: -22 } : null), line = { x: 0, z: 0, e: 1, s: 0, half: 30, side: 1 };
  const crews: Crew[] = [{ id: 'E-1', kind: 'engine', crew: 5, does: 'holds', x: 4, z: 10, yaw: 0, line }, { id: 'WT-1', kind: 'water_tender', crew: 2, does: 'builds', x: 4, z: 15, yaw: 0, line }, { id: 'HC-A', kind: 'hand_crew', crew: 10, does: 'builds', x: 0, z: 10, yaw: 0, line }, { id: 'DZ-1', kind: 'dozer', crew: 3, does: 'builds', x: 24, z: 0, yaw: 0, line }, { id: 'E-2', kind: 'engine', crew: 5, does: 'waits', x: 0, z: 0, yaw: 0 }];
  const posts = crews.map((c) => ({ c, near: postsOf(c, near), none: postsOf(c, none) }));
  check('every member of a crew has something to do, near a fire and without one', posts.every((q) => q.near.length === q.c.crew && q.none.length === q.c.crew && [...q.near, ...q.none].every((p) => p.act !== 'stand' && !!PEOPLE[p.model])), posts.map((q) => `${q.c.id} ${[...new Set(q.near.map((p) => p.act))].join('+')}`).join(', '));
  check('nobody stands in anybody else', posts.every((q) => [q.near, q.none].every((l) => l.every((p, i) => l.every((o, j) => i === j || hypot(p.x - o.x, p.z - o.z) > 1)))));
  check('who drives sits in the vehicle', postsOf({ ...crews[0], does: 'drives' }, near).length === 0);
  { const p = posts[0].near[0], a = Math.atan2(-22 - p.z, 10 - p.x); check('the hose of an engine points at the flames in its reach', p.act === 'hose' && abs(p.yaw - a) < 0.01); }
  check('nobody works in front of the blade', posts[3].near.every((p) => abs(p.z) > 3), posts[3].near.map((p) => `${abs(p.z).toFixed(1)} m beside it`).join(', '));
  const calm = villagePosts(0, 0, 4, 9, 0.3, none), fire = villagePosts(0, 0, 4, 9, 0.3, (_x, _z, r) => (r > 500 ? { x: 400, z: 0 } : null));
  check('people in a village walk and talk, and when something burns nearby they point and wave', calm.some((p) => p.act === 'talk') && calm.some((p) => p.to) && fire.some((p) => p.act === 'point') && fire.some((p) => p.act === 'wave') && fire.every((p) => abs(p.yaw) < 0.1));

  // ---- a crew that arrives: everybody gets off, goes to work, and all of them are at it after a while
  { const c = crews[0], l = postsOf(c, near), P = l.map((_, i) => new Person(seedOf(`E-1#${i}`))); let t = 0; const at: number[] = []; for (; t < 25; t += DT) P.forEach((p, i) => { p.step(l[i], t, DT, { x: 4, z: 12.6 }); if (at[i] === undefined && !p.going && p.act === l[i].act) at[i] = t; }); check('a crew that arrives gets off and is at work within 15 seconds', at.length === l.length && at.every((q) => q < 15), `${at.map((q) => q.toFixed(0)).join(', ')} s`); }
  { const p = new Person(0.2); p.stay({ model: 'guard', act: 'signal', x: 0, z: 0, yaw: 0 }, 0); p.step({ model: 'guard', act: 'signal', x: 250, z: 0, yaw: 0 }, 1, DT, { x: 240, z: 0 }); check('when a vehicle has driven on, nobody runs after it across the hills', p.x >= 240); }
  { const p = new Person(0.2), q = { model: 'crew_rake', act: 'rake' as Act, x: 3, z: 1, yaw: 0.5 }, a: string[] = []; for (const t of [5, 5]) { p.stay(q, t); a.push([...p.mover.P].map((v) => v.toFixed(4)).join()); } check('with reduced motion everybody keeps still at their work', a[0] === a[1] && p.x === 3 && p.speed === 0); }

  console.log(`${failed ? 'FAILED' : 'OK'}: ${n - failed} of ${n} checks passed`);
  if (failed) process.exitCode = 1;
}
void main();
