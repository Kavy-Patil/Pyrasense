// Node test: firefighting from the air (sim/air.ts, Fire.putOut) on the real study area from the database.
// From frontend/:
//   npm run air:test                      pass/fail checks
//   node .airtest/airtest.js trace ridge  events of one run with aircraft (last word: none, helicopters or both)
//   node .airtest/airtest.js compare 40   every scenario, three setups, 40 seeds each: the table in docs/AIRCRAFT.md
//
// What is checked:
//  - water on the fire model alone, against a slow calculation of its own: a front that is put out never arrives, every other
//    crossing keeps its time, burnt ground stays burnt, and putting out nothing changes nothing
//  - runs without aircraft are those of engine 1.2, by the fingerprints taken from that engine
//  - aircraft: no jumps, no faster than they can fly, a full trip to the reservoir between two loads, enough fuel, daylight,
//    wind limits, only fires that somebody has reported, no call before a fire is verified
//  - every litre is accounted for, and a run played back shows each step as it was
import * as server from '../../server/pyrasenseDb.mjs';
import type { AircraftKind, SimConfig } from './types';
import type { SimInputs } from './world';

declare const process: { argv: string[]; exitCode?: number; cwd(): string };
const nodeImport = (m: string) => import(/* @vite-ignore */ m);
let failures = 0, passed = 0;
const check = (ok: boolean, msg: string) => { console.log(`${ok ? 'PASS' : 'FAIL'}  ${msg}`); if (ok) passed++; else failures++; };

/**
 * Fingerprints of the last step of each scenario, taken from engine 1.2 (commit 8ecedba) on the shipped database. A run without
 * aircraft must still end in the same state. Take new ones only when the engine is changed on purpose.
 */
const ENGINE_12: Record<string, string> = {
  'camera-gap': '65377ec1', 'ridge': '86f7bd70', 'night': 'b0b869ac', 'false-alarm': 'bc335ded', 'two-fires': '1ab37eaf', 'wind-shift': 'b1266d79',
};

async function main() {
  const path = await nodeImport('node:path');
  const db = server.openDb(path.resolve(process.cwd(), '..', 'database', server.PRISTINE_DB), { readOnly: true });
  globalThis.fetch = (async () => new Response(JSON.stringify(server.readBootstrap(db, { file: 'test.db' })), { status: 200 })) as typeof fetch;
  const { loadSource, sourceInfo } = await import('../services/source');
  await loadSource();
  const data = await (await import('../services/api')).loadBootstrap();
  const inputs: SimInputs = {
    terrain: data.terrain, weather: data.weather, units: data.units, assets: data.assets,
    devices: data.devices.filter((d) => d.kind === 'camera_trap' || d.kind === 'thermal_camera'), herds: sourceInfo().herds ?? undefined,
  };
  const { GRID } = await import('../config');
  const { Engine } = await import('./engine');
  const { Fire, FIRE_BURNED, FIRE_BURNING, nearestBurnable } = await import('./fire');
  const { SCENARIOS, AIR_CHOICES, AIR_VARIANTS, PARAMS } = await import('./params');
  const { cellsOut, reservoirAt } = await import('./air');
  const { cellDist, isDaylight } = await import('./world');
  const { crossMinutes, N, STEPS } = await import('../utils/spread');
  type Run = InstanceType<typeof Engine>;
  const scenario = (id: string) => SCENARIOS.find((s) => s.id === id)!;
  const withAir = (sc: SimConfig, air: keyof typeof AIR_CHOICES, seed = sc.seed) => new Engine(inputs, { ...sc, seed, policy: { ...sc.policy, air: AIR_CHOICES[air] } });
  const mode = process.argv[2] ?? 'tests';

  if (mode === 'trace') {
    const e = withAir(scenario(process.argv[3] ?? 'camera-gap'), (process.argv[4] as 'both') ?? 'both');
    e.run();
    for (const x of e.w.events) if (/^air_|verified|contained|ignition|dispatched|unit_arrived|milestone|asset|run_/.test(x.kind)) console.log(`T+${String(x.t_min).padStart(3)}  ${x.kind.padEnd(14)} ${x.text}`);
    console.log(JSON.stringify(e.summary!.metrics));
    return;
  }
  if (mode === 'compare') {
    const seeds = Array.from({ length: +(process.argv[3] ?? 10) }, (_, i) => i + 1), med = (a: (number | null)[]) => { const v = a.filter((x): x is number => x !== null).sort((p, q) => p - q); return v.length ? String(Math.round((v[(v.length - 1) >> 1] + v[v.length >> 1]) / 2)) : '-'; };
    for (const sc of SCENARIOS) {
      const t0 = performance.now(), alone: number[] = [], found: (number | null)[] = [], saved: string[] = [];
      console.log(`\n${sc.id}`);
      for (const v of AIR_VARIANTS) {
        const m = seeds.map((s) => new Engine(inputs, sc, { seed: s, policy: { ...sc.policy, air: AIR_CHOICES[v.air] }, recordFrames: false }).run().metrics), ha = m.map((x) => x.final_area_ha ?? 0);
        if (v.air === 'none') { alone.push(...ha); found.push(...m.map((x) => x.verified_min)); }
        // what decides: how soon after its start the fire is verified (the same in all three setups)
        else saved.push(`${v.short} saves ${[(t: number) => t <= 70, (t: number) => t > 70].map((when) => { const d = ha.flatMap((x, i) => (found[i] !== null && when(found[i]!) ? [alone[i] - x] : [])); return d.length ? `${med(d)} (at most ${Math.max(...d)}) ha` : '-'; }).join(' / ')}`);
        const less = ha.filter((x, i) => x < alone[i]).length, more = ha.filter((x, i) => x > alone[i]).length;
        console.log(`  ${v.short.padEnd(14)} burned ${med(ha).padStart(4)} ha${v.air === 'none' ? '' : `, less in ${less} and more in ${more} of ${m.length} runs, ${(ha.reduce((s, x, i) => s + alone[i] - x, 0) / ha.length).toFixed(1)} ha less on average`}; contained ${m.filter((x) => x.containment_min !== null).length}/${m.length} after ${med(m.map((x) => x.containment_min))} min; places reached ${med(m.map((x) => x.assets_reached))}; first water ${med(m.map((x) => x.air_first_drop_min))} min, ${med(m.map((x) => x.air_drops))} drops, ${med(m.map((x) => x.air_water_l))} L, put out ${med(m.map((x) => x.air_put_out_ha))} ha`);
      }
      const n = found.filter((t) => t !== null && t <= 70).length, late = found.filter((t) => t !== null && t > 70).length;
      if (n + late) console.log(`  verified within 70 min in ${n} runs / later in ${late}: ${saved.join('; ')}`);
      console.log(`  (${((performance.now() - t0) / seeds.length / 3).toFixed(0)} ms per run)`);
    }
    return;
  }

  // ---------------------------------------------------------------- the fire model alone
  // a dry, windy day in the grass of the west, so that enough burns within a few hours
  const W = { wind_speed_m_s: 9, wind_from_deg: 90, rh_pct: 15 }, X = { ...W, wind_from_deg: 270, wind_speed_m_s: 11 };
  const first = nearestBurnable(data.terrain, 20, 10)!, cell0 = first[0] * GRID.cols + first[1];
  /** Largest difference between two lists of arrival times; Infinity when only one of them reaches a cell. */
  const gap = (a: ArrayLike<number>, b: ArrayLike<number>, until = Infinity) => { let d = 0; for (let k = 0; k < N; k++) if ((a[k] <= until || b[k] <= until) && a[k] !== b[k]) d = Math.max(d, Math.abs(a[k] - b[k])); return d; };
  const around = (k: number) => { const r = Math.floor(k / GRID.cols), c = k % GRID.cols; return STEPS.flatMap(([dr, dc]) => (r + dr < 0 || c + dc < 0 || r + dr >= GRID.rows || c + dc >= GRID.cols ? [] : [{ v: (r + dr) * GRID.cols + c + dc, dr, dc }])); };
  {
    // weather that drifts step by step, a line being built, then a shift: every kind of crossing is on its way at minute 133.5
    const mixed = () => {
      const f = new Fire(data.terrain);
      f.ignite(cell0, 0);
      for (let k = 1; k <= 12; k++) {
        if (k === 4) f.addLine({ axis_deg: 0, half_len: 6, target: [first[0], first[1] - 3], arrival_min: 45, build_min_per_cell: 8 });
        f.advance(10 * k, { ...W, wind_from_deg: 90 + 4 * k, wind_speed_m_s: 8 + 0.2 * k });
      }
      f.reweather(120, W, X);
      f.advance(133.5, X);
      return f;
    };
    const a = mixed(), b = mixed();
    let lines = 0, reached = 0;
    for (let k = 0; k < N; k++) { if (a.lineAt[k] <= 133.5) lines++; if (a.arrival[k] <= 133.5) reached++; }
    b.putOut([], 133.5);
    a.advance(700, X); b.advance(700, X);
    check(lines > 0 && reached > 5 && gap(a.arrival, b.arrival) < 1e-6, `water that puts out nothing changes nothing: drifting weather, a shift and ${lines} line cells, ${reached} cells reached (max difference ${gap(a.arrival, b.arrival).toExponential(1)} min)`);
  }
  {
    // six rounds of water at odd minutes, each on every third cell of the edge, against a plain calculation over all crossings
    const wet = new Fire(data.terrain), dry = new Fire(data.terrain);
    wet.ignite(cell0, 0); dry.ignite(cell0, 0); dry.advance(600, W);
    let put = 0, changed = 0;
    for (const T of [55, 82.5, 121, 157.25, 200, 263.3]) {
      wet.advance(T, W);
      const edge = Array.from({ length: N }, (_, k) => k).filter((k) => wet.arrival[k] <= T && wet.outAt[k] === Infinity && around(k).some(({ v }) => wet.arrival[v] > T && wet.arrival[v] < Infinity)).filter((_, i) => i % 3 === 0), before = wet.arrival.slice();
      wet.putOut(edge, T);
      put += edge.length;
      for (let k = 0; k < N; k++) if (before[k] <= T && wet.arrival[k] !== before[k]) changed++;
    }
    wet.advance(600, W);
    // a crossing counts when it is finished before its cell is put out
    const truth = new Float64Array(N).fill(Infinity);
    truth[cell0] = 0;
    for (let again = true; again;) {
      again = false;
      for (let u = 0; u < N; u++) if (truth[u] < Infinity) for (const { v, dr, dc } of around(u)) { const t = truth[u] + crossMinutes(data.terrain, u, v, dr, dc, W, false); if (t <= wet.outAt[u] && t < truth[v] - 1e-9) { truth[v] = t; again = true; } }
    }
    const ha = (t: ArrayLike<number>) => { let n = 0; for (let k = 0; k < N; k++) if (t[k] <= 600) n++; return n; };
    check(put > 15 && gap(wet.arrival, truth, 600) < 1e-6, `water does to the fire what a calculation of its own says: ${put} cells put out in 6 rounds, ${ha(wet.arrival)} ha burnt after 10 h instead of ${ha(dry.arrival)} (max difference ${gap(wet.arrival, truth, 600).toExponential(1)} min)`);
    check(changed === 0, `ground the fire has reached stays burnt (${changed} cells changed)`);
    // what the maps draw: a cell burns from its arrival for stay() minutes
    let wrong = 0, seen = 0;
    const stay = wet.stay();
    for (const T of [90, 160, 205, 300, 450]) for (let k = 0; k < N; k++) {
      if (wet.outAt[k] - wet.arrival[k] < 1) continue; // drawn for a minute at least
      const burns = wet.stateAt(k, T) === FIRE_BURNING, drawn = wet.arrival[k] <= T && T < wet.arrival[k] + stay[k];
      if (burns) seen++;
      if (burns !== drawn) wrong++;
    }
    check(seen > 50 && wrong === 0 && wet.stay() === stay, `the maps draw flames exactly where the engine says it burns, also on wet ground (${seen} burning cells at 5 moments, ${wrong} wrong)`);
    const f = wet.forecast(600, 240, X), real = wet.clone();
    real.advance(840, X);
    check(gap(f, real.arrival, 840) < 1e-6, 'a forecast knows what has been put out');
  }
  {
    // a drop lands at minute 52, another fire starts at minute 56 of the same step
    const f = new Fire(data.terrain), far = nearestBurnable(data.terrain, 50, 20)!, k = far[0] * GRID.cols + far[1];
    f.ignite(cell0, 0); f.advance(50, W);
    f.ignite(k, 56);
    f.putOut([cell0], 52);
    f.advance(200, W);
    let grown = 0;
    for (let q = 0; q < N; q++) if (f.arrival[q] <= 200 && cellDist([Math.floor(q / GRID.cols), q % GRID.cols], far) < 10) grown++;
    check(f.arrival[k] === 56 && grown > 1, `water does not undo a fire that starts later in the same step (it starts at minute ${f.arrival[k]} and reaches ${grown} cells)`);
  }

  // ---------------------------------------------------------------- runs without aircraft
  {
    const got = Object.fromEntries(SCENARIOS.map((sc) => { const e = new Engine(inputs, sc, { recordFrames: false }); e.run(); return [sc.id, e.stateHash()]; }));
    const none = Object.fromEntries(SCENARIOS.map((sc) => { const e = new Engine(inputs, sc, { recordFrames: false, policy: { ...sc.policy, air: AIR_CHOICES.none } }); e.run(); return [sc.id, e.stateHash()]; }));
    const off = Object.keys(ENGINE_12).filter((id) => got[id] !== ENGINE_12[id] || none[id] !== ENGINE_12[id]);
    check(Object.keys(ENGINE_12).length === 6 && !off.length, `without aircraft every scenario ends exactly as in engine 1.2 (${off.length ? `different: ${off.map((id) => `${id} ${got[id]}`).join(', ')}` : `${Object.keys(ENGINE_12).length} scenarios`}${Object.keys(ENGINE_12).length ? '' : `; now ${JSON.stringify(got)}`})`);
  }

  // ---------------------------------------------------------------- runs with aircraft
  const A = PARAMS.air, spot = (p: { east_km: number; south_km: number }): [number, number] => [(GRID.rows - 1) / 2 + (p.south_km * 1000) / GRID.cellMeters, (GRID.cols - 1) / 2 + (p.east_km * 1000) / GRID.cellMeters];
  const km = (a: [number, number], b: [number, number]) => (cellDist(a, b) * GRID.cellMeters) / 1000;
  type Leg = { id: string; kind: AircraftKind; way: { t: number; at: [number, number] }[] };
  /** Notes every flight plan the aircraft of a run ever get. */
  const watch = (e: Run) => {
    const legs: Leg[] = [];
    e.w.aircraft = e.w.aircraft.map((a) => new Proxy(a, { set: (o, k, v) => { if (k === 'way') legs.push({ id: a.id, kind: a.kind, way: v as Leg['way'] }); return Reflect.set(o, k, v); } }));
    return legs;
  };
  const runs = (['wind-shift', 'two-fires', 'camera-gap', 'ridge'] as const).flatMap((id) => [scenario(id).seed, 7, 8].map((seed) => { const e = withAir(scenario(id), 'both', seed), legs = watch(e); e.run(); return { name: `${id} ${seed}`, e, legs }; }));
  const flown = runs.filter((r) => r.e.w.drops.length > 0), all = flown.flatMap((r) => r.e.w.drops);
  check(flown.length >= 8, `aircraft fly in ${flown.length} of ${runs.length} runs: ${all.length} loads, ${all.reduce((s, d) => s + d.litres, 0).toLocaleString('en-IN')} L`);
  {
    let fast = 0, jump = 0, who = '', n = 0;
    for (const { name, legs } of runs) for (const id of new Set(legs.map((l) => l.id))) {
      const own = legs.filter((l) => l.id === id);
      own.forEach((l, i) => {
        for (let q = 1; q < l.way.length; q++) {
          const dt = l.way[q].t - l.way[q - 1].t, d = km(l.way[q].at, l.way[q - 1].at);
          n++;
          if (d > 0.001) fast = Math.max(fast, dt > 0 ? (d / dt) * 60 / A[l.kind].ferry_kmh : Infinity);
        }
        if (!i) return;
        // the new plan starts where the old one had brought it
        const old = own[i - 1].way, t = l.way[0].t;
        let q = 0;
        while (q < old.length - 1 && old[q + 1].t <= t) q++;
        const p = old[q], z = old[q + 1], at: [number, number] = !z || t <= p.t ? p.at : [p.at[0] + ((z.at[0] - p.at[0]) * (t - p.t)) / (z.t - p.t), p.at[1] + ((z.at[1] - p.at[1]) * (t - p.t)) / (z.t - p.t)], d = km(at, l.way[0].at);
        if (d > jump) { jump = d; who = `${name}, ${id} at minute ${t.toFixed(0)}`; }
      });
    }
    check(n > 200 && fast <= 1.0001, `no aircraft flies faster than its kind can (${n} legs, at most ${(fast * 100).toFixed(0)}% of top speed)`);
    check(jump <= 0.31, `none jumps from one place to another: the last ${300} m are the run over the fire (largest step ${(jump * 1000).toFixed(0)} m${jump > 0.31 ? `: ${who}` : ''})`);
  }
  {
    let least = Infinity, pairs = 0;
    for (const { e } of runs) for (const a of e.w.aircraft) {
      const own = e.w.drops.filter((d) => d.aircraft_id === a.id), s = A[a.kind], lake = reservoirAt(a.kind);
      for (let i = 1; i < own.length; i++) {
        const trip = (km([own[i - 1].row, own[i - 1].col], lake) / s.empty_kmh) * 60 + s.fill_min + (km(lake, [own[i].row, own[i].col]) / s.loaded_kmh) * 60 + s.drop_min;
        pairs++; least = Math.min(least, own[i].t_min - own[i - 1].t_min - trip);
      }
    }
    check(pairs > 50 && least > -0.35, `between two loads lies a whole trip to the reservoir and back (${pairs} pairs, the quickest ${least < 0 ? `${(-least).toFixed(1)} min under` : `${least.toFixed(1)} min over`} the flight time to the middle of its target)`);
  }
  {
    // time in the air since the last stop of at least refuel_min (the way to the shore included)
    let longest = 0, share = 0, stops = 0;
    for (const { legs } of runs) for (const id of new Set(legs.map((l) => l.id))) {
      const own = legs.filter((l) => l.id === id), s = A[own[0].kind], ground = [spot(s.base), spot(s.reservoir)];
      let since = NaN, landed = -Infinity, left = NaN;
      own.forEach((l, i) => {
        if (l.way.length < 2) return; // it stays where it is
        const t = l.way[0].t;
        if (Number.isNaN(since) || (landed > -Infinity && t - left >= s.refuel_min - 0.01)) { if (!Number.isNaN(since)) stops++; since = t; }
        const end = Math.min(l.way.at(-1)!.t, own[i + 1]?.way[0].t ?? Infinity);
        landed = ground.some((g) => km(g, l.way.at(-1)!.at) < 0.4) ? l.way.at(-1)!.t : -Infinity; left = t;
        longest = Math.max(longest, end - since); share = Math.max(share, (end - since) / (s.endurance_min + 8));
      });
    }
    check(longest > 60 && share <= 1, `nobody stays up longer than the fuel lasts (longest ${longest.toFixed(0)} min, ${stops} stops to refuel)`);
  }
  {
    const dark = runs.flatMap(({ e }) => e.w.drops.filter((d) => !isDaylight(e.w, d.t_min))), blown = runs.flatMap(({ e }) => e.w.drops.filter((d) => e.frames[Math.floor(d.t_min / 10) + 1].weather.wind_speed_m_s > A[d.kind].max_wind_m_s));
    check(!dark.length && !blown.length, `no load is dropped in the dark or in wind that is too strong (${dark.length} and ${blown.length} of ${all.length})`);
  }
  {
    let sum = true, paid = true, open = 0, waste = 0, got = 0;
    for (const { e } of flown) {
      const w = e.w, m = e.summary!.metrics, litres = w.drops.reduce((s, d) => s + d.litres, 0), out = cellsOut(w, w.total * 10);
      if (litres !== m.air_water_l || w.drops.length !== m.air_drops || out !== m.air_put_out_ha || w.drops.reduce((s, d) => s + d.out, 0) !== out || litres !== w.aircraft.reduce((s, a) => s + a.litres, 0)) sum = false;
      let on = 0;
      for (let k = 0; k < N; k++) {
        const need = A.need_l[w.terrain[k].land_cover];
        on += w.fire.water[k];
        if (w.fire.outAt[k] < Infinity && (w.fire.water[k] < need - 1e-6 || w.fire.arrival[k] > w.fire.outAt[k])) paid = false;
        if (w.fire.outAt[k] === Infinity && w.fire.water[k] > need * (1 + A.need_per_m_s * 25)) open++;
      }
      waste += litres - on; got += on;
      if (on > litres + 1e-6) sum = false;
    }
    check(sum, `every load is counted once: runs, aircraft and results agree on ${all.length} loads and the ground put out`);
    check(paid && !open, `no cell goes out before enough water has reached it (${Math.round((got / (got + waste)) * 100)}% of all water reached flames, the rest was blown away or left over)`);
  }
  {
    // the whole run played back: every step shows what it showed when it was the latest
    let wrong = 0, steps = 0, less = 0;
    for (const { e } of flown) {
      let before = 0;
      for (const f of e.frames) {
        const st = e.fireStateAt(f.t_min);
        let burning = 0, burned = 0;
        // (a fire that starts in this very minute belongs to the next step)
        for (let k = 0; k < N; k++) { if (e.w.fire.arrival[k] === f.t_min) continue; if (st[k] === FIRE_BURNING) burning++; if (st[k] === FIRE_BURNED) burned++; }
        steps++;
        if (burning !== f.burning_ha || burned !== f.burned_ha || cellsOut(e.w, f.t_min) !== f.air.out_ha || e.w.drops.filter((d) => d.t_min < f.t_min).length !== f.air.drops) wrong++;
        if (f.air.litres < before) less++;
        before = f.air.litres;
      }
    }
    check(!wrong && !less, `played back, every step shows the fire, the water and the wet ground it had (${steps} steps, ${wrong} wrong)`);
  }
  {
    const bad = runs.flatMap(({ e }) => e.frames.flatMap((f) => f.aircraft.filter((a) => !Number.isFinite(a.row + a.col) || (a.target && (a.target[0] < 0 || a.target[1] < 0 || a.target[0] >= GRID.rows || a.target[1] >= GRID.cols)) || (a.held !== null) !== (a.phase === 'waiting' || (a.phase === 'preparing' && a.held !== null)))));
    check(runs.every(({ e }) => e.frames.every((f) => f.aircraft.length === 3)) && !bad.length, `every step has a place and a state for all three aircraft (${bad.length} odd ones)`);
  }
  {
    // the same run twice, step by step
    const a = withAir(scenario('wind-shift'), 'both'), b = withAir(scenario('wind-shift'), 'both');
    let same = true;
    while (!a.done) { a.step(); b.step(); if (a.stateHash() !== b.stateHash()) same = false; }
    check(same && JSON.stringify(a.w.drops) === JSON.stringify(b.w.drops) && JSON.stringify(a.frames) === JSON.stringify(b.frames), `the same seed gives the same flights (${a.w.drops.length} loads)`);
  }

  // ---- when they are called
  {
    let early = 0, late = 0;
    for (const { e } of runs) { const v = e.w.incidents[0]?.verified_min ?? Infinity, c = e.w.events.find((x) => x.kind === 'air_called')?.t_min ?? Infinity; if (c < v) early++; if (c > v) late++; }
    check(!early && !late, 'they are called in the step in which the first fire is verified, never before');
    const sc = scenario('camera-gap'), own = (o: Partial<SimConfig['policy']>) => new Engine(inputs, { ...sc, policy: { ...sc.policy, air: AIR_CHOICES.both, ...o } });
    const you = own({ operator: { ...sc.policy.operator, auto: false } });
    while (!you.done && !you.w.alerts.length) you.step();
    for (let i = 0; i < 6; i++) you.step();
    const waited = you.w.aircraft.every((a) => a.phase === 'base') && !you.w.drops.length, al = you.w.alerts[0];
    you.act({ kind: 'verify_alert', id: al.id, by: 'You' });
    const called = you.w.aircraft.every((a) => a.phase === 'preparing'), at = you.tick * 10;
    you.run();
    check(waited && called && you.w.drops.length > 0 && you.w.drops[0].t_min >= at + A.helicopter.ready_min, `when you decide, they stay at their base until you verify the alert (verified at minute ${at}, first water at ${you.w.drops[0]?.t_min.toFixed(0)})`);
    const idle = own({ strategy: 'none' });
    idle.run();
    check(!idle.w.drops.length && !idle.w.airCalls, 'a run without any response has no aircraft either');
    const calm = withAir(scenario('false-alarm'), 'both');
    calm.run();
    check(!calm.w.drops.length && calm.w.aircraft.every((a) => a.phase === 'base'), 'without a fire they stay at their base');
  }
  {
    // a second fire that nobody has reported: the aircraft must not know of it
    const sc = { ...scenario('ridge'), policy: { ...scenario('ridge').policy, air: AIR_CHOICES.both } }, out: string[] = [];
    let burning = 0, until = 0;
    for (const spare of [false, true]) {
      const e = new Engine(inputs, sc);
      while (!e.done && !e.w.incidents.length) e.step();
      const alerts = e.w.alerts.length;
      if (spare) { const [r, c] = nearestBurnable(data.terrain, 55, 46)!; e.w.fire.ignite(r * GRID.cols + c, e.tick * 10); }
      until = Math.min(e.w.total, e.tick + 9);
      while (e.tick < until && e.w.alerts.length === alerts) e.step();
      if (spare) for (const k of e.w.burning) if (Math.floor(k / GRID.cols) > 44) burning++;
      out.push(JSON.stringify(e.w.drops));
    }
    check(burning > 0 && out[0].length > 2 && out[0] === out[1], `a fire that nobody has reported gets no water (${burning} cells of it burning, the same ${JSON.parse(out[0]).length} loads with and without it)`);
  }
  {
    // two reported fires 3 km apart, and the edge the aircraft are heading for goes out before they get there
    const sc: SimConfig = { ...scenario('dry-wind'), ignitions: [{ row: 19, col: 29, at_min: 60 }, { row: 39, col: 54, at_min: 60 }] }, e = withAir(sc, 'both'), legs = watch(e);
    while (!e.done && (e.w.incidents.length < 2 || !e.w.aircraft.some((a) => a.goal && a.phase === 'working'))) e.step();
    const T = e.tick * 10, goal = e.w.aircraft.find((a) => a.goal && a.phase === 'working')!.goal!, cells = Array.from({ length: N }, (_, k) => k).filter((k) => e.w.fire.arrival[k] <= T && cellDist([Math.floor(k / GRID.cols), k % GRID.cols], goal) < 16), before = legs.length, loads = e.w.drops.length;
    e.w.fire.putOut(cells, T);
    e.run();
    const on = legs.slice(before).filter((l) => l.way.length === 2 && ![reservoirAt(l.kind), spot(A[l.kind].base)].some((g) => km(l.way[1].at, g) < 0.4)), next = e.w.drops[loads], slow = on.every((l) => (km(l.way[0].at, l.way[1].at) / (l.way[1].t - l.way[0].t)) * 60 <= A[l.kind].loaded_kmh * 1.0001);
    check(on.length > 0 && slow && !!next && cellDist([next.row, next.col], goal) > 16, `an aircraft whose fire is out flies on to the other one with its load, and takes the time for it (${on.length} times, ${Math.max(...on.map((l) => km(l.way[0].at, l.way[1].at))).toFixed(1)} km)`);

    // you verify the first alert at once, and the second one while somebody is on the way home
    const you = new Engine(inputs, { ...sc, policy: { ...sc.policy, air: AIR_CHOICES.both, operator: { ...sc.policy.operator, auto: false } } });
    while (!you.done && you.w.alerts.length < 2) you.step();
    const [a1, a2] = you.w.alerts;
    you.act({ kind: 'verify_alert', id: a1.id, by: 'You' });
    let away: string[] = [];
    while (!you.done && !away.length) {
      you.step();
      const w = you.w, at = you.tick * 10, own = Array.from({ length: N }, (_, k) => k).filter((k) => w.fire.arrival[k] <= at && cellDist([Math.floor(k / GRID.cols), k % GRID.cols], [a1.row, a1.col]) < 16);
      if (w.drops.length > 3) w.fire.putOut(own, at); // the first fire is out for good
      away = w.aircraft.filter((x) => x.phase === 'leaving').map((x) => x.id);
    }
    const sky = you.w.aircraft.filter((x) => away.includes(x.id)).map((x) => ({ x, place: [...x.way[0].at] as [number, number], home: km(x.way[1].at, x.way[0].at) })), n = you.w.drops.length, called = you.tick * 10;
    you.act({ kind: 'verify_alert', id: a2.id, by: 'You' });
    const turned = sky.every(({ x }) => x.phase === 'inbound' && x.way[0].t === called && km(x.way[0].at, spot(A[x.kind].base)) > 0.4), hung = you.w.aircraft.some((x) => x.phase === 'preparing' && km(x.way.at(-1)!.at, spot(A[x.kind].base)) > 0.4);
    you.run();
    check(sky.length > 0 && turned && !hung && you.w.drops.length > n && cellDist([you.w.drops[n].row, you.w.drops[n].col], [a2.row, a2.col]) < 16, `called again on the way home they turn round, nobody gets ready in mid-air (${away.join(', ')} at minute ${called}, first water on the new fire at ${you.w.drops[n]?.t_min.toFixed(0)})`);
  }

  // ---- night and wind
  {
    const sc = scenario('night'), e = withAir({ ...sc, duration_min: 1140, weather: { relative_humidity_pct: 25, wind_speed_m_s: 4, temperature_c: 24 } }, 'both');
    while (!e.done && !e.w.airCalls) e.step();
    e.run();
    const d = e.w.drops[0], held = e.w.events.find((x) => x.kind === 'air_held'), dawn = d ? new Date(e.w.startMs + d.t_min * 60_000 + 330 * 60_000).toISOString().slice(11, 16) : '';
    check(!!held && !!d && isDaylight(e.w, d.t_min) && !isDaylight(e.w, held.t_min) && dawn >= '06:00' && dawn < '07:30', `at night they wait for first light, then fly (first water at ${dawn} IST)`);
  }
  {
    const blow = (v: number) => { const sc = scenario('ridge'), e = withAir({ ...sc, weather: { wind_speed_m_s: v } }, 'both'); e.run(); const n = (k: AircraftKind) => e.w.drops.filter((d) => d.kind === k).length; return { heli: n('helicopter'), plane: n('water_plane'), held: e.w.events.some((x) => x.kind === 'air_held' && /wind/.test(x.text)), called: e.w.airCalls }; };
    const calm = blow(5), some = blow(14), storm = blow(16);
    check(calm.heli > 0 && calm.plane > 0 && some.called > 0 && some.heli === 0 && some.plane > 0 && some.held && storm.called > 0 && !storm.heli && !storm.plane, `in 14 m/s only the water plane flies, in 16 m/s nobody (loads ${calm.heli}+${calm.plane}, ${some.heli}+${some.plane}, ${storm.heli}+${storm.plane})`);
  }

  // ---- what it is good for
  {
    // no crew can come, the fire is seen early
    const sc: SimConfig = { ...scenario('dry-wind'), id: 'alone', unit_overrides: Object.fromEntries(data.units.map((u) => [u.id, { status: 'unavailable' as const }])), ignitions: [{ row: 12, col: 8, at_min: 60 }], weather: { wind_speed_m_s: 2, wind_from_deg: 60, relative_humidity_pct: 45 }, duration_min: 540 };
    const e = withAir(sc, 'both'), dry = withAir(sc, 'none');
    e.run(); dry.run();
    const end = e.w.events.find((x) => x.kind === 'contained'), size = e.frames.map((f) => f.burning_ha + f.burned_ha), then = end ? size[end.tick] : NaN, ha = [e, dry].map((x) => x.summary!.metrics.final_area_ha ?? NaN);
    check(!!end && /water from the air/.test(end.text) && size.at(-1) === then && ha[0] < ha[1] / 3 && e.w.units.every((u) => u.phase === 'unavailable'), `without any crew the aircraft alone put out a fire they are called to early, and it stays out (${ha[0]} ha instead of ${ha[1]}, out at minute ${end?.t_min}, ${(end?.t_min ?? NaN) - sc.ignitions[0].at_min} after it started)`);
  }
  {
    // the scenario made for them, over 10 seeds
    const sc = scenario('dry-wind'), ha = (air: keyof typeof AIR_CHOICES) => Array.from({ length: 10 }, (_, i) => new Engine(inputs, sc, { seed: i + 1, recordFrames: false, policy: { ...sc.policy, air: AIR_CHOICES[air] } }).run().metrics.final_area_ha ?? NaN), mid = (a: number[]) => [...a].sort((p, q) => p - q)[5], [none, two, three] = [ha('none'), ha('helicopters'), ha('both')];
    check(two.every((x, i) => x <= none[i]) && three.every((x, i) => x < none[i]) && mid(two) < mid(none) && mid(three) < mid(two), `in the dry wind scenario they save ground and never cost any (${mid(none)}, ${mid(two)} and ${mid(three)} ha in the middle of 10 seeds)`);
  }
  {
    // the setup of the page: nobody has to switch anything on to see aircraft
    const { changed, configOf, firstSettings } = await import('./setup'), first = firstSettings(SCENARIOS[0]), runs = SCENARIOS.map((sc) => ({ id: sc.id, n: configOf(sc, changed(first, { scenarioId: sc.id }, SCENARIOS)).policy.air?.helicopters ?? 0 }));
    const off = changed({ ...first, air: 'none' }, { scenarioId: 'ridge' }, SCENARIOS), was = GRID.center;
    GRID.center = [78.1, 30.3];
    const away = firstSettings(SCENARIOS[0]).air;
    GRID.center = was;
    check(runs.every((r) => r.n === 2) && configOf(scenario('ridge'), off).policy.air === undefined && away === 'none', `every run starts with two helicopters on call, unless they are switched off (${runs.length} scenarios)`);
    const seen = SCENARIOS.filter((sc) => sc.ignitions.length && sc.id !== 'night').map((sc) => { const run = new Engine(inputs, configOf(sc, changed(first, { scenarioId: sc.id }, SCENARIOS))); run.run(); return { id: sc.id, n: run.w.drops.length, called: run.w.events.some((x) => x.kind === 'air_called'), none: run.w.events.some((x) => x.kind === 'air_home') }; });
    // in "Two fires" the one fire that is reported is out before they come, and nobody finds the other one
    check(seen.every((q) => q.called && (q.n > 5 || (q.id === 'two-fires' && q.none))) && seen.filter((q) => q.n > 5).length >= 4, `and they come in every scenario with a fire that lives long enough (${seen.map((q) => `${q.id} ${q.n} loads`).join(', ')})`);
  }
  {
    // the places are those of the Nilgiris
    const was = GRID.center, there = withAir(scenario('ridge'), 'both').w.aircraft.length;
    GRID.center = [78.1, 30.3];
    const away = withAir(scenario('ridge'), 'both').w.aircraft.length;
    GRID.center = was;
    check(there === 3 && away === 0, 'a study area somewhere else has no aircraft');
  }

  // ---------------------------------------------------------------- what the maps show (three/flights.ts)
  const { Flights, lakeOf, round, roundOf } = await import('../three/flights');
  {
    const fire = { x: 2900, z: 1900 }, dt = 0.02, odd: string[] = [], took: string[] = [];
    for (const kind of ['helicopter', 'water_plane'] as const) {
      const lake = lakeOf(kind), whole = roundOf(kind), from = (p: { x: number; z: number }, q: { x: number; z: number }) => Math.hypot(p.x - q.x, p.z - q.z);
      let p = round(kind, lake, fire, 0), near = 0, low = Infinity, wide = 0, fell = 0, filled = false;
      for (let s = dt; s < whole; s += dt) {
        const q = round(kind, lake, fire, s), v = from(p, q) / dt;
        if (from(q, fire) < 350) { near = Math.max(near, v); low = Math.min(low, q.height); }
        if (v > 20000) odd.push(`${kind} jumps at second ${s.toFixed(1)}`);
        if (Math.abs(q.height - p.height) > 6 && from(q, fire) < 3000) odd.push(`${kind} drops like a stone at second ${s.toFixed(1)}`);
        if (q.falls > 0.01) { fell += dt; wide = Math.max(wide, from(q, fire)); }
        if (q.fills) { if (from(q, lake) > 250) odd.push(`${kind} fills up on dry land`); if (q.full > 0.95) filled = true; } else if (q.full > p.full + 1e-9) odd.push(`${kind} gets water out of nothing`);
        p = q;
      }
      if (from(p, round(kind, lake, fire, 0)) > 200 || !filled) odd.push(`${kind} does not end where it begins`);
      if (near > 115 || low < 40 || wide > 170 || fell < 0.7) odd.push(`${kind}: ${near.toFixed(0)} m/s near the fire, ${low.toFixed(0)} m high, water ${wide.toFixed(0)} m away for ${fell.toFixed(1)} s`);
      took.push(`${kind === 'helicopter' ? 'helicopter' : 'plane'} ${whole.toFixed(0)} s, at most ${near.toFixed(0)} m/s and at least ${low.toFixed(0)} m high near the fire, water within ${wide.toFixed(0)} m`);
    }
    check(!odd.length, odd.length ? odd.slice(0, 4).join('; ') : `on the maps they fly whole rounds between their reservoir and the fire (${took.join('; ')})`);
  }
  {
    // a run played at normal speed, 60 pictures a second, then paused, then moved back
    const e = withAir(scenario('dry-wind'), 'both'), F = new Flights();
    e.run();
    let now = 0, jump = 0, astray = 0, seen = 0, ghost = 0, pours = 0, where = '', was = new Map<string, { row: number; col: number }>();
    const worked = new Map<string, number>(); // the last minute at which the simulation had each one at work: a drop that has begun is finished
    const play = (tick: number, secs: number) => {
      const f = e.frames[tick];
      F.set(f.aircraft, f.t_min, now);
      for (let i = 0; i < secs * 60; i++) {
        now += 1 / 60;
        for (const x of F.step(1 / 60)) {
          const p = was.get(x.v.id), at: [number, number] = [x.row, x.col], here = at[0] > -20 && at[1] > -20 && at[0] < GRID.rows + 20 && at[1] < GRID.cols + 20;
          if (!Number.isFinite(x.row + x.col + x.yaw + x.height + x.over + x.bank + x.pitch)) astray++;
          const pace = p && here && !x.away ? (cellDist([p.row, p.col], at) * 100) / (F.speed / 60) / 100 : 0;
          if (pace > jump) { jump = pace; where = `${x.v.id} ${x.v.phase} at minute ${f.t_min}, ${at.map((q) => q.toFixed(0))}, due ${x.due.toFixed(1)}`; }
          if (x.away) was.delete(x.v.id); else was.set(x.v.id, { row: x.row, col: x.col });
          if (x.away !== ['base', 'home', 'preparing'].includes(x.v.phase) && x.v.phase !== 'leaving' && !(x.due < 12 && f.t_min - (worked.get(x.v.id) ?? -99) <= 60)) ghost++;
          if (x.v.phase === 'working') worked.set(x.v.id, f.t_min);
          if (x.falls > 0) { pours++; if (f.t_min - (worked.get(x.v.id) ?? -99) > 60 || !e.w.drops.some((d) => cellDist([d.row, d.col], at) < 8)) astray++; }
          if (!x.away) seen++;
        }
      }
    };
    for (let k = 0; k < e.frames.length; k++) play(k, 0.42);
    const lapse = pours;
    check(seen > 500 && !astray && !ghost && lapse > 20 && jump < 60, `while a run plays they come, pour and leave without a jump, and pour only where the simulation has water (${lapse} pictures with falling water, ${astray + ghost} odd ones; the quickest is ${where}, ${(jump * 100).toFixed(0)} m/s)`);
    {
      // two fires kilometres apart, at the pace of the buttons and at that of the film: nobody drops water between them
      let wrong = 0, all = 0;
      for (const seed of [1, 4, 5, 9]) for (const secs of [0.42, 1.6]) {
        const w = withAir({ ...scenario('wind-shift'), seed }, 'both'), G = new Flights();
        w.run();
        let t = 0;
        for (const f of w.frames) { G.set(f.aircraft, f.t_min, t); for (let i = 0; i < secs * 30; i++) { t += 1 / 30; for (const x of G.step(1 / 30)) if (x.falls > 0) { all++; if (!w.w.drops.some((d) => d.t_min <= f.t_min + 10 && cellDist([d.row, d.col], [x.row, x.col]) < 5)) wrong++; } } }
      }
      check(all > 500 && wrong === 0, `with two fires far apart each load still falls on one of them (${wrong} of ${all} pictures with falling water are elsewhere)`);
    }
    const busy = e.frames.findIndex((f) => f.aircraft.every((a) => a.phase === 'working'));
    play(busy, 0.02); pours = 0; astray = 0;
    play(busy, 60);
    const quiet = F.speed;
    {
      // nobody flies through anybody (a rotor is 21 m wide): the same run played, then stopped at every third step for some minutes; and Wind Shift with its two fires
      const dist = (x: { row: number; col: number; height: number; over: number }, y: { row: number; col: number; height: number; over: number }) => Math.hypot((x.row - y.row) * 100, (x.col - y.col) * 100, x.height + x.over - y.height - y.over);
      const w2 = withAir(scenario('wind-shift'), 'both');
      w2.run();
      const near = { played: Infinity, stopped: Infinity };
      let pairs = 0;
      // where somebody looks: within 3 km of a fire they work at (further out, on the way from their lake, their paths may cross)
      const apart = (l: ReturnType<typeof F.step>, what: keyof typeof near) => { for (const x of l) for (const y of l) if (x.v.id < y.v.id && !x.away && !y.away && [x, y].some((q) => q.v.target && cellDist(q.v.target, [q.row, q.col]) < 30)) { pairs++; near[what] = Math.min(near[what], dist(x, y)); } };
      for (const run of [e, w2]) {
        for (const secs of [0.42, 0.1]) { const G = new Flights(); let t = 0; for (const f of run.frames) { G.set(f.aircraft, f.t_min, t); for (let i = 0; i < secs * 60; i++) { t += 1 / 60; apart(G.step(1 / 60), 'played'); } } }
        for (const f of run.frames.filter((x, i) => i % 3 === 0 && x.aircraft.some((a) => a.phase === 'working'))) { const G = new Flights(); G.set(f.aircraft, f.t_min, 0); for (let i = 0; i < 400 * 10; i++) apart(G.step(0.1), 'stopped'); }
      }
      check(pairs > 3e4 && near.stopped > 45 && near.played > 20, `on the maps nobody flies through anybody (never closer than ${near.stopped.toFixed(0)} m while the run stands still, ${near.played.toFixed(0)} m while it races past)`);
      // the Aircraft button: at 90 moments of its round somebody asks for an aircraft, once alone and once with the others around
      const f = e.frames[busy], said: string[] = [];
      let slow = 0, moved = 0, close = Infinity, seen = 0;
      { const G = new Flights(); G.set(f.aircraft, f.t_min, 0); for (let i = 0; i < 6000; i++) if (G.step(0.1).some((x) => cellDist(x.v.target!, [x.row, x.col]) < 9)) seen++; }
      for (const alone of [true, false]) {
        let come = 0, idle = 0;
        for (let n = 0; n < 90; n++) {
          const k = n % 3, list = alone ? [f.aircraft[k]] : f.aircraft, [without, asked] = [false, true].map((asks) => {
            const G = new Flights();
            G.set(list, f.t_min, 0);
            let l = G.step(1 / 20), secs = 0;
            for (let i = 0; i < n * 11; i++) l = G.step(1 / 20);
            const there = () => { const x = l[alone ? 0 : k]; return cellDist(x.v.target!, [x.row, x.col]) * 100; }, was = there();
            if (asks) { G.bring(f.aircraft[k].id); l = G.step(1 / 20); if (was - there() > 400) moved++; }
            while (there() > 900 && secs < 90) { l = G.step(1 / 20); secs += 1 / 20; }
            for (let i = 0; asks && !alone && i < 900; i++) { l = G.step(1 / 20); for (const x of l) for (const y of l) if (x.v.id < y.v.id) close = Math.min(close, dist(x, y)); }
            return secs;
          });
          idle = Math.max(idle, without); come = Math.max(come, asked);
        }
        if (alone) { slow = come; said.push(`${come.toFixed(0)} s instead of ${idle.toFixed(0)}`); }
      }
      check(moved > 20 && slow < 4 && seen > 5700 && close > 45, `asked for by the Aircraft button, one that flies alone is in sight after at most ${said[0]}; with all three at work somebody is there ${Math.floor(seen / 60)}% of the time, and they still keep clear of each other (${close.toFixed(0)} m)`);
    }
    F.still = true;
    const [a, b] = [F.step(1 / 60), F.step(1)];
    check(pours > 200 && !astray && quiet < 1.05 && a.every((x, i) => x.row === b[i].row && x.col === b[i].col && x.falls === 0), `paused, they go on at their real pace; with reduced motion they stand still (${(pours / 60).toFixed(0)} s of falling water in a minute)`);
    F.still = false;
    F.set(e.frames[2].aircraft, e.frames[2].t_min, now);
    check(F.step(1 / 60).every((x) => x.away), 'moved back to a minute before the call, all of them are gone at once');
  }

  console.log(failures ? `\n${failures} check(s) FAILED, ${passed} passed` : `\nOK: ${passed} of ${passed} checks passed`);
  process.exitCode = failures ? 1 : 0;
}
main().catch((e) => { console.error(e); process.exitCode = 1; });
