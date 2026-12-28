// Node test: how the animals move (render/rig.ts) and what they do between their walks (render/life.ts), for every model there is.
// From frontend/:  npm run move:test
//
// Every animal lives through two minutes of standing, feeding, watching, lying down, walking and running, thirty pictures a second.
// Checked is what an eye would notice: a foot that slides, a head that jumps, a muzzle that does not reach the grass, somebody who
// stands like a statue. Speeds are per body height, so that an elephant and a mongoose are measured alike.
import { ACT, legs, live, mannerOf, newLife, show, type Act, type Now } from './render/life';
import { parseModel, type Model } from './render/model';
import { newPose, solve, strideLength, type Pose, type Rig } from './render/rig';
import { SPECIES } from './species';

declare const process: { env: Record<string, string | undefined>; exitCode?: number };
const nodeImport = (m: string) => import(/* @vite-ignore */ m);
let failed = 0, n = 0;
const check = (name: string, ok: boolean, note = '') => { n++; if (!ok) failed++; console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${note ? `  (${note})` : ''}`); };
const DT = 1 / 30, FLIES = new Set(['flap', 'soar']);

/** Where the end of bone i is, by the matrices that go to the graphics card. */
function tip(r: Rig, out: Float32Array, i: number, k = 1): [number, number, number] {
  const o = i * 12, x = r.a[i * 3] + r.d[i * 3] * r.len[i] * k, y = r.a[i * 3 + 1] + r.d[i * 3 + 1] * r.len[i] * k, z = r.a[i * 3 + 2] + r.d[i * 3 + 2] * r.len[i] * k;
  return [out[o] * x + out[o + 1] * y + out[o + 2] * z + out[o + 3], out[o + 4] * x + out[o + 5] * y + out[o + 6] * z + out[o + 7], out[o + 8] * x + out[o + 9] * y + out[o + 10] * z + out[o + 11]];
}
const far = (a: readonly number[], b: readonly number[]) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);

/** What speeds are measured by: the height of a body, for a snake a fifth of its length. */
const unit = (m: Model) => Math.max(m.h, m.reach * 0.2);
interface Seen { slide: number; jump: number; where: string; foot: string; turns: number; still: number; acts: Set<number>; low: number; nan: number; away: number; feet: number }
/** Lets one animal live for a while. at: what the simulation says at a second. */
function watch(m: Model, seed: number, secs: number, at: (t: number) => Partial<Now>, calm = false): Seen & { L: ReturnType<typeof newLife>; p: Pose; out: Float32Array } {
  const r = m.rig, M = mannerOf(m.id, m.gait), L = newLife(seed), p = newPose(), out = new Float32Array(r.n * 12), was = new Float32Array(r.n * 12), N: Now = { graze: 0, rest: 0, alert: 0, speed: 0, air: 0, run: 0.85 * Math.sqrt(9.81 * r.hip), yaw: 0, worry: NaN, eye: NaN, body: m.reach * 0.5, free: null };
  const s: Seen = { slide: 0, jump: 0, where: '', foot: '', turns: 0, still: 0, acts: new Set(), low: Infinity, nan: 0, away: 0, feet: 0 };
  let still = 0, held: [number, number, number] | null = null, act = 0;
  p.seed = seed;
  for (let i = 0; i * DT < secs; i++) {
    const t = i * DT, o = at(t);
    Object.assign(N, { graze: 0, rest: 0, alert: 0, speed: 0, air: 0, worry: NaN, eye: NaN }, o);
    if (FLIES.has(m.gait)) { N.air = 60; N.run = Infinity; }
    const D = live(L, M, N, DT, calm), runs = N.speed > N.run, v = legs(L, Math.max(N.speed, D.speed), DT), ease = 1 - Math.exp(-DT * 3);
    p.graze += (D.graze - p.graze) * ease; p.alert += (N.alert - p.alert) * ease; p.rest += Math.max(-DT / 2, Math.min(DT / 2, N.rest - p.rest)); p.speed = v;
    if (v > 0.01) { p.phase += Math.min(v / Math.max(0.05, strideLength(r, v, 1)), 3.2) * DT; p.phase -= Math.floor(p.phase); }
    p.x += Math.cos(L.turn) * Math.max(N.speed, D.speed) * DT; p.z += Math.sin(L.turn) * Math.max(N.speed, D.speed) * DT; p.yaw = L.turn; p.t = t + seed * 60;
    show(L, M, p, runs, N.alert > 0.5);
    was.set(out); solve(r, p, out, 0);
    for (const q of out) if (!Number.isFinite(q)) { s.nan++; break; }
    if (i > 0) {
      // (an elephant feeds with its trunk)
      const head = r.trunk.length ? r.trunk[r.trunk.length - 1] : r.head >= 0 ? r.head : 0, a = tip(r, was, head), b = tip(r, out, head), quick = far(a, b) / DT / unit(m) - N.speed / unit(m);
      if (quick > s.jump) { s.jump = quick; s.where = `${m.id} at ${t.toFixed(1)} s, act ${L.act}`; }
      if (!held || far(held, b) > 0.03 * m.h) { held = b; still = 0; } else still += DT;
      if (N.speed < 0.1 && !N.rest) s.still = Math.max(s.still, still);
      // a foot that bears weight stays where it is
      if (v < 0.003 && p.rest < 0.01 && !L.act && act === 0) for (const l of r.legs) { const d = far(tip(r, was, l.ft, 0.2), tip(r, out, l.ft, 0.2)) / DT / m.h; if (d > s.slide) { s.slide = d; s.foot = `${m.id} at ${t.toFixed(2)} s, graze ${p.graze.toFixed(2)}, ${l.front ? 'front' : 'hind'}`; } }
    }
    act = L.act; if (L.act) s.acts.add(L.act);
    s.away = Math.max(s.away, Math.hypot(L.ox, L.oz));
    if (p.graze > 0.97 && L.act === 0 && r.head >= 0) { const y = tip(r, out, r.head)[1] / m.h; s.low = Math.min(s.low, y); }
  }
  return { ...s, L, p, out };
}

async function main() {
  const { readFileSync } = await nodeImport('node:fs'), dir = process.env.NILGIRIS_DATA ?? 'public/nilgiris/';
  const ids = [...new Set(SPECIES.flatMap((s) => s.looks.flatMap((l) => [l.id, ...(l.sit ? [l.sit] : [])])))], way = new Map(SPECIES.flatMap((s) => s.looks.map((l) => [l.id, s] as const)));
  const models: Model[] = await Promise.all(ids.map(async (id) => { const b = readFileSync(`${dir}animals/${id}.bin`) as Uint8Array; return parseModel(b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength) as ArrayBuffer); }));
  const legged = models.filter((m) => m.rig.legs.length && m.gait !== 'sit'), list = (q: { m: Model; v: number }[], d = 2) => q.sort((a, b) => b.v - a.v).slice(0, 3).map((x) => `${x.m.id} ${x.v.toFixed(d)}`).join(', ');

  // ---- two minutes of a quiet life
  const quiet = models.map((m) => ({ m, s: watch(m, 0.37, 120, (t) => (FLIES.has(m.gait) ? { speed: 9 } : t < 45 ? {} : t < 90 ? { graze: way.get(m.id)?.way === 'graze' || way.get(m.id)?.way === 'peck' ? 1 : 0 } : { alert: 1, worry: 1 })) }));
  check('every animal has a skeleton that never falls apart', quiet.every((q) => q.s.nan === 0), `${models.length} models`);
  check('nobody stands like a statue: the head moves at least every few seconds', quiet.filter((q) => !['croc', 'snake', 'flap', 'soar'].includes(q.m.gait)).every((q) => q.s.still < 12), `longest without: ${list(quiet.filter((q) => !['croc', 'snake', 'flap', 'soar'].includes(q.m.gait)).map((q) => ({ m: q.m, v: q.s.still })), 1)} s`);
  check('no head jumps', quiet.every((q) => q.s.jump < 16), `at most ${Math.max(...quiet.map((q) => q.s.jump)).toFixed(1)} body heights a second, ${quiet.reduce((a, b) => (b.s.jump > a.s.jump ? b : a)).s.where}`);
  check('feet stay where they stand', legged.every((m) => quiet.find((q) => q.m === m)!.s.slide < 0.3), `worst ${list(quiet.filter((q) => legged.includes(q.m)).map((q) => ({ m: q.m, v: q.s.slide })), 3)} body heights a second, ${quiet.filter((q) => legged.includes(q.m)).reduce((a, b) => (b.s.slide > a.s.slide ? b : a)).s.foot}`);
  check('each does what its kind does, more than one thing', quiet.every((q) => q.s.acts.size >= (['croc', 'snake', 'flap', 'soar'].includes(q.m.gait) ? 1 : 2)), `least: ${list(quiet.map((q) => ({ m: q.m, v: -q.s.acts.size })), 0)}`);
  const seen = new Set(quiet.flatMap((q) => [...q.s.acts])), names = Object.entries(ACT).filter(([k]) => k !== 'none');
  check('and nobody gets further than a few steps from the place the simulation gives it', quiet.every((q) => q.s.away <= Math.max(0.001, mannerOf(q.m.id, q.m.gait).steps * 1.75)), `${Math.max(...quiet.map((q) => q.s.away)).toFixed(1)} m at most`);

  // ---- feeding
  const eats = quiet.filter((q) => ['graze', 'peck'].includes(way.get(q.m.id)?.way ?? '') && q.m.gait !== 'elephant');
  check('whoever feeds has its muzzle at the ground', eats.length > 20 && eats.every((q) => q.s.low < 0.16 && q.s.low > -0.14), `${Math.min(...eats.map((q) => q.s.low)).toFixed(2)} to ${Math.max(...eats.map((q) => q.s.low)).toFixed(2)} body heights above it`);

  // ---- lying down and getting up
  const ends = (m: Model, rest: number) => { const p = newPose(), out = new Float32Array(m.rig.n * 12); p.rest = rest; solve(m.rig, p, out, 0); const r = m.rig, f = r.legs.find((l) => l.front)!, h = r.legs.find((l) => !l.front)!, y = (i: number) => tip(r, out, i, 0)[1] / r.a[i * 3 + 1]; return { front: y(f.up), hind: y(h.up) }; };
  const hoofs = models.filter((m) => ['ungulate', 'bovine', 'pig'].includes(m.gait)), paws = models.filter((m) => ['carnivore', 'bear'].includes(m.gait));
  check('hoofed animals kneel first when they lie down', hoofs.length > 10 && hoofs.every((m) => { const e = ends(m, 0.45); return e.front < e.hind - 0.15; }));
  check('cats, dogs and bears sit down first', paws.length > 7 && paws.every((m) => { const e = ends(m, 0.4); return e.hind < e.front - 0.1; }));

  // ---- on the move
  const pace = (m: Model) => way.get(m.id)!, walks = legged.map((m) => ({ m, s: watch(m, 0.61, 14, (t) => ({ speed: t < 7 ? pace(m).walk : Math.min(pace(m).run, 9) })) }));
  check('they walk and run without a jerk', walks.every((q) => q.s.nan === 0 && q.s.jump < 22), `head at most ${Math.max(...walks.map((q) => q.s.jump)).toFixed(1)} body heights a second beside its way, ${walks.reduce((a, b) => (b.s.jump > a.s.jump ? b : a)).s.where}`);
  const grip = legged.map((m) => {
    // the foot on the ground goes back as fast as the animal goes forward
    const r = m.rig, p = newPose(), out = new Float32Array(r.n * 12), v = pace(m).walk; let worst = 0, last: [number, number, number][] = [];
    p.speed = v; p.seed = 0.3;
    for (let i = 0; i < 90; i++) {
      p.x += v / 60; p.phase += v / 60 / strideLength(r, v, 1); p.phase -= Math.floor(p.phase); p.t = i / 60; solve(r, p, out, 0);
      const now = r.legs.map((l) => tip(r, out, l.ft, 0)), down = (q: number[], k: number) => q[1] < r.legs[k].ny + 0.012 * m.h; // (a hare is in the air at times)
      if (last.length) { let best = Infinity; now.forEach((q, k) => { if (down(q, k) && down(last[k], k)) best = Math.min(best, (Math.hypot(q[0] - last[k][0], q[2] - last[k][2]) * 60) / v); }); if (best < Infinity) worst = Math.max(worst, best); }
      last = now;
    }
    return { m, v: worst };
  });
  check('at every moment of a walk a foot holds the ground', grip.every((q) => q.v < 0.45), `worst ${list(grip)} of its speed`);
  const deer = models.find((m) => m.id === 'chital')!, race = watch(deer, 0.2, 40, () => ({ speed: 9 }));
  check('a deer in full flight leaps, lays its ears back and lifts its tail', race.acts.has(ACT.leap) && race.p.perk < -0.9 && race.p.flag === 1);
  {
    // in fear of a fire: ears back, tail up, the head thrown round to the fire and forward again; an elephant spreads its ears and lifts its trunk
    const N: Now = { graze: 0, rest: 0, alert: 1, speed: 8, air: 0, run: 3, yaw: 0, worry: 3.0, eye: NaN, fear: true, body: 1, free: null }, run2 = (id: string, gait: Model['gait'], secs = 40) => { const M = mannerOf(id, gait), L = newLife(0.41), p = newPose(); let far2 = 0, ahead = 0, k = 0, leaps = 0; for (let i = 0; i < secs * 30; i++) { live(L, M, N, DT, false); show(L, M, p, true, false, true); if (i < 60) continue; k++; far2 = Math.max(far2, Math.abs(p.look)); if (Math.abs(p.look) < 0.25) ahead++; if (p.act === ACT.leap && p.at < DT * 1.5) leaps++; } return { p, far2, ahead: ahead / k, leaps }; };
    const c = run2('chital', 'ungulate'), e = run2('elephant_cow', 'elephant');
    check('an animal in fear lays its ears back, lifts its tail and looks back at the fire for moments', c.p.perk < -0.9 && c.p.flag >= 0.7 && c.p.fear > 0.95 && c.far2 > 0.5 && c.ahead > 0.4 && c.leaps >= 3, `head round to ${((c.far2 * 180) / Math.PI).toFixed(0)} degrees, ahead ${(c.ahead * 100).toFixed(0)}% of the time, ${c.leaps} leaps in 40 s`);
    check('an elephant in fear spreads its ears and lifts its trunk', e.p.perk > 0.5 && e.p.fear > 0.95 && e.p.flag >= 0.7);
  }
  check('birds in the air beat their wings now and then', models.filter((m) => FLIES.has(m.gait)).every((m) => quiet.find((q) => q.m === m)!.s.acts.has(ACT.flap)));

  // ---- when it does not fit
  const fast = watch(deer, 0.4, 30, () => ({ graze: 1 }), true);
  check('while the clock races nobody has time for himself', fast.acts.size === 0 && fast.away < 0.01 && Math.abs(fast.p.look) < 0.01);
  const back = watch(deer, 0.7, 60, () => ({ alert: 1, worry: 0.8 }));
  check('an animal that worries looks towards what worries it', (() => { let k = 0, all = 0; const L = newLife(0.7), M = mannerOf('chital', 'ungulate'), N: Now = { graze: 0, rest: 0, alert: 1, speed: 0, air: 0, run: 3, yaw: 0, worry: 0.8, eye: NaN, body: 1, free: null }; for (let i = 0; i < 1800; i++) { live(L, M, N, DT, false); if (i > 90) { all++; if (Math.abs(-L.look - 0.8) < 0.15) k++; } } return k / all > 0.5; })() && back.nan === 0);
  const twice = [0, 1].map(() => { const q = watch(deer, 0.37, 40, () => ({ graze: 1 })); return [...q.out].map((v) => v.toFixed(5)).join(); });
  check('the same animal does the same again', twice[0] === twice[1]);
  // every moment, on every model that has it: whole, and over again
  let bad = 0, done = 0; const missing: string[] = [];
  for (const m of models) for (const [act] of mannerOf(m.id, m.gait).does) {
    const p = newPose(), out = new Float32Array(m.rig.n * 12), rest = new Float32Array(m.rig.n * 12); p.seed = 0.3; p.t = 5;
    if (FLIES.has(m.gait)) p.speed = 9;
    solve(m.rig, p, rest, 0);
    let moved = 0;
    for (let k = 0; k <= 1.0001; k += 0.04) { p.act = act as Act; p.k = Math.min(1, k); p.at = k * 3; p.phase = (k * 7) % 1; solve(m.rig, p, out, 0); if (out.some((v) => !Number.isFinite(v))) bad++; for (let i = 0; i < m.rig.n; i++) moved = Math.max(moved, far(tip(m.rig, out, i), tip(m.rig, rest, i)) / m.h); }
    done++; if (moved < 0.05) missing.push(`${m.id} ${names.find(([, v]) => v === act)?.[0]}`);
  }
  check('every moment can be seen on every animal that has it', bad === 0 && !missing.length, missing.length ? missing.slice(0, 5).join(', ') : `${done} of them, ${seen.size} kinds in two quiet minutes`);

  console.log(`${failed ? 'FAILED' : 'OK'}: ${n - failed} of ${n} checks passed`);
  if (failed) process.exitCode = 1;
}
void main();
