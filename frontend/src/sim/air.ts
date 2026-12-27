// Firefighting from the air (engine 1.3): helicopters with a water bucket and water planes that scoop from a reservoir.
// They run only when policy.air asks for them; without it every number is the same as in engine 1.2.
//
// What happens. A verified fire calls the aircraft. They get ready, fly to a reservoir, fill up and then go back and forth
// between the reservoir and the fire. Each load is aimed at the edge the fire is about to cross next, near a protected place first,
// and only at fires that have been reported. The water that reaches the flames adds up per cell; once there is enough for what
// grows there, the cell is out and the fire no longer spreads from it (Fire.putOut). The crews then have less open edge to close
// (containmentStep in response.ts). Aircraft fly by day only, stay down in strong wind, and leave now and then for fuel.
//
// Loads, reservoirs and distances are real (docs/AIRCRAFT.md). How much water a hectare of front needs is a guess, like every
// other number of this engine: NOT calibrated, results are "in this simulation". A cell that is out stays out here; real ground
// can flare up again until crews have gone over it.
import { GRID } from '../config';
import { N, STEPS, type FireWeather } from '../utils/spread';
import { PARAMS } from './params';
import { findFronts } from './replan';
import type { AircraftKind, AircraftView, AirPolicy } from './types';
import { cellDist, emit, isDaylight, tMinOf, type AircraftRT, type World } from './world';

const A = PARAMS.air;
/** A place given in kilometres from the middle of the study area, as fractional [row, col]. It may lie far outside the grid. */
const spot = (p: { east_km: number; south_km: number }): [number, number] => [(GRID.rows - 1) / 2 + (p.south_km * 1000) / GRID.cellMeters, (GRID.cols - 1) / 2 + (p.east_km * 1000) / GRID.cellMeters];
export const reservoirAt = (kind: AircraftKind) => spot(A[kind].reservoir);
const cellOf = (k: number): [number, number] => [Math.floor(k / GRID.cols), k % GRID.cols];
/** Minutes to fly from a to b. */
const minutes = (a: [number, number], b: [number, number], kmh: number) => ((cellDist(a, b) * GRID.cellMeters) / 1000 / kmh) * 60;

/** Bases and reservoirs are places in the Nilgiris: a study area elsewhere has no aircraft. */
export const airHere = () => Math.hypot((GRID.center[0] - A.middle[0]) * 109, (GRID.center[1] - A.middle[1]) * 110.6) < 3;

export function makeAircraft(p?: AirPolicy): AircraftRT[] {
  const out: AircraftRT[] = [];
  const add = (kind: AircraftKind, n: number, id: string, name: string) => {
    for (let i = 1; i <= n; i++) out.push({ id: `${id}-${i}`, name: `${name} ${i}`, kind, phase: 'base', next: null, way: [{ t: 0, at: spot(A[kind].base) }], goal: null, since: 0, idle: null, held: null, drops: 0, litres: 0 });
  };
  if (!airHere()) return out;
  add('helicopter', p?.helicopters ?? 0, 'HELI', 'Helicopter');
  add('water_plane', p?.water_planes ?? 0, 'PLANE', 'Water plane');
  return out;
}

/** Where an aircraft is at minute t. */
export function placeAt(a: AircraftRT, t: number): [number, number] {
  const w = a.way;
  let i = 0;
  while (i < w.length - 1 && w[i + 1].t <= t) i++;
  const p = w[i], q = w[i + 1];
  if (!q || t <= p.t) return [p.at[0], p.at[1]];
  const f = (t - p.t) / Math.max(1e-9, q.t - p.t);
  return [p.at[0] + (q.at[0] - p.at[0]) * f, p.at[1] + (q.at[1] - p.at[1]) * f];
}

/** Plans the way over the reservoir to the fire, leaving `from` at T: when it is over the fire with water. */
function viaReservoir(a: AircraftRT, from: [number, number], T: number, goal: [number, number], kmh: number): number {
  const s = A[a.kind], lake = reservoirAt(a.kind), there = T + minutes(from, lake, kmh), full = there + s.fill_min, over = full + minutes(lake, goal, s.loaded_kmh) + s.drop_min;
  a.way = [{ t: T, at: from }, { t: there, at: lake }, { t: full, at: lake }, { t: over, at: goal }];
  a.goal = goal;
  return over;
}

/** Why an aircraft of this kind cannot work at minute T, or null when it can. */
function hold(w: World, kind: AircraftKind, T: number): 'dark' | 'wind' | null {
  return !isDaylight(w, T) ? 'dark' : w.weather.wind_speed_m_s > A[kind].max_wind_m_s ? 'wind' : null;
}
function firstLight(w: World, T: number): number {
  let t = Math.floor(T / 10) * 10 + 10;
  for (let i = 0; i < 150 && !isDaylight(w, t); i++) t += 10;
  return t;
}
const WHY = { dark: 'Aircraft cannot work in the dark: they wait for first light', wind: 'Aircraft wait: the wind is too strong for them' } as const;
function wait(w: World, a: AircraftRT, why: 'dark' | 'wind', T: number) {
  if (a.held !== why && !w.aircraft.some((o) => o !== a && o.held === why)) emit(w, 'air_held', 'alert', WHY[why]);
  a.held = why;
  a.next = why === 'dark' ? firstLight(w, T) : T + 10;
}

// ---------- where the water goes ----------

/** Litres that have to reach the flames to put out the front in one cell. */
export function waterNeed(w: World, k: number): number {
  return A.need_l[w.terrain[k].land_cover] * (1 + A.need_per_m_s * w.weather.wind_speed_m_s);
}

/**
 * The cell to attack next at T: reached by a reported fire, not out yet, and with ground beside it that the fire has not taken.
 * The edge it is about to cross first goes first; a protected place close by, dry risky ground beside it and water already
 * dropped there count too. near: only cells this close to a place. skip: cells that are taken.
 */
export function bestCell(w: World, T: number, fronts = findFronts(w, T, false).fronts, near?: { at: [number, number]; cells: number }, skip?: ReadonlySet<number>): number | null {
  const { arrival, lineAt, blocked, water, outAt } = w.fire;
  let best: number | null = null, top = -Infinity;
  for (const f of fronts) for (const u of f.cells) {
    const r = Math.floor(u / GRID.cols), c = u % GRID.cols;
    if (outAt[u] <= T || skip?.has(u) || (near && cellDist([r, c], near.at) > near.cells)) continue;
    let soon = Infinity, risk = 0;
    for (const [dr, dc] of STEPS) {
      const rr = r + dr, cc = c + dc;
      if (rr < 0 || cc < 0 || rr >= GRID.rows || cc >= GRID.cols) continue;
      const v = rr * GRID.cols + cc;
      if (arrival[v] <= T || blocked[v] || lineAt[v] <= T || !w.fire.canBurn(v)) continue; // reached, or closed by a line
      if (arrival[v] - T < soon) { soon = arrival[v] - T; risk = w.risks[v].score; }
    }
    if (soon === Infinity) continue;
    const place = w.assets.some((a) => a.cells.some(([ar, ac]) => Math.hypot(ar - r, ac - c) < A.aim.place_cells));
    const score = -Math.min(soon, 120) / 12 + (place ? A.aim.place : 0) + A.aim.risk * risk + (water[u] > 0 ? A.aim.finish : 0);
    if (score > top + 1e-9) { top = score; best = u; }
  }
  return best;
}

/** One load on cell k0; what is left over wets the next edge cell beside it. */
function drop(w: World, a: AircraftRT, k0: number, T: number) {
  const s = A[a.kind], drift = Math.min(A.drift_max, A.drift_per_m_s * w.weather.wind_speed_m_s), fronts = findFronts(w, T, false).fronts;
  const seen = new Set<number>(), out: number[] = [];
  let left = s.litres * (1 - drift);
  for (let k: number | null = k0; k !== null && left > 1 && seen.size < A.cells_per_load; k = bestCell(w, T, fronts, { at: cellOf(k0), cells: 1.5 }, seen)) {
    seen.add(k);
    const need = waterNeed(w, k), give = Math.min(left, Math.max(0, need - w.fire.water[k]));
    w.fire.water[k] += give;
    left -= give;
    if (w.fire.water[k] >= need - 1e-6) out.push(k);
  }
  if (out.length) w.fire.putOut(out, T);
  const [row, col] = cellOf(k0);
  if (!w.drops.length) emit(w, 'air_first', 'unit', `${a.name} drops the first water at ${row}, ${col}`, { entity_id: a.id, row, col });
  w.drops.push({ t_min: T, aircraft_id: a.id, kind: a.kind, row, col, litres: s.litres, out: out.length });
  a.drops++;
  a.litres += s.litres;
}

// ---------- flying ----------

/** Calls the aircraft when a fire has been reported that they do not know of yet. */
export function callAircraft(w: World) {
  if (!w.aircraft.length || w.policy.strategy === 'none') return;
  const known = w.policy.dispatch_on === 'verified_incident' ? w.incidents : w.alerts.filter((a) => a.state !== 'dismissed');
  if (known.length <= w.airCalls) return;
  w.airCalls = known.length;
  const T = tMinOf(w), last = known[known.length - 1], goal: [number, number] = [last.row, last.col];
  const free = w.aircraft.filter((a) => a.phase === 'base' || a.phase === 'home' || a.phase === 'leaving');
  if (!free.length) return;
  let first = Infinity, why: 'dark' | 'wind' | null = null;
  for (const a of free) {
    const s = A[a.kind], at = placeAt(a, T), lands = a.phase === 'base' ? -Infinity : a.way[a.way.length - 1].t;
    a.held = null;
    a.idle = null;
    if (lands > T && !hold(w, a.kind, T)) {
      // still in the air: it turns round, if the fuel lasts for another load
      const plan = { ...a }, over = viaReservoir(plan, at, T, goal, s.ferry_kmh);
      if (over - a.since <= s.endurance_min) { a.phase = 'inbound'; a.way = plan.way; a.goal = goal; a.next = over; first = Math.min(first, over); continue; }
    }
    a.phase = 'preparing';
    a.goal = null;
    a.next = Math.max(T + s.ready_min, lands + s.refuel_min); // whoever has only just come home needs fuel first
    if (lands <= T) a.way = [{ t: T, at }];
    const over = viaReservoir({ ...a }, a.way[a.way.length - 1].at, a.next, goal, s.ferry_kmh), no = hold(w, a.kind, a.next) ?? hold(w, a.kind, over);
    if (no) why ??= no; else first = Math.min(first, over);
  }
  const n = (kind: AircraftKind, one: string, many: string) => { const q = free.filter((a) => a.kind === kind).length; return q ? [`${q} ${q === 1 ? one : many} from ${A[kind].base.name}`] : []; };
  const who = [...n('helicopter', 'helicopter', 'helicopters'), ...n('water_plane', 'water plane', 'water planes')].join(' and ');
  emit(w, 'air_called', 'unit', `Aircraft called: ${who}. ${first < Infinity ? `First water at about T+${Math.round(first)} min` : why === 'dark' ? 'They start at first light' : 'They start when the wind is weaker'}`, { row: goal[0], col: goal[1] });
}

/** What aircraft `a` does at its next point in time, T. */
function act(w: World, a: AircraftRT, T: number, wx: FireWeather) {
  const s = A[a.kind], here = placeAt(a, T), lake = reservoirAt(a.kind);
  /** a cell of a reported fire to fly to */
  const goal = (): [number, number] => { const k = bestCell(w, T); if (k !== null) return cellOf(k); const l = w.incidents[w.incidents.length - 1] ?? w.alerts[w.alerts.length - 1]; return l ? [l.row, l.col] : here; };
  /** back to the reservoir; returns when it is there */
  const back = (kmh: number) => { const t = T + minutes(here, lake, kmh); a.way = [{ t: T, at: here }, { t, at: lake }]; a.goal = null; return t; };
  switch (a.phase) {
    case 'preparing': {
      const to = goal(), over = viaReservoir(a, here, T, to, s.ferry_kmh), why = hold(w, a.kind, T) ?? hold(w, a.kind, over);
      if (why) { a.way = [{ t: T, at: here }]; a.goal = null; wait(w, a, why, T); return; }
      a.held = null; a.phase = 'inbound'; a.since = T; a.next = over;
      return;
    }
    case 'waiting': case 'refuel': {
      const why = hold(w, a.kind, T), sat = T - a.way[a.way.length - 1].t;
      if (why) { a.phase = 'waiting'; wait(w, a, why, T); return; }
      // a short wait on the shore only saves fuel, a long one is used to refuel (the way there is part of refuel_min)
      a.since = a.phase === 'refuel' || sat >= s.refuel_min - 10 ? T : a.since + Math.max(0, sat);
      a.held = null; a.phase = 'working'; a.next = viaReservoir(a, here, T, goal(), s.empty_kmh);
      return;
    }
    case 'leaving': a.phase = 'home'; a.next = null; return;
    default: {
      // over the fire with water
      const why = hold(w, a.kind, T);
      if (why) { a.phase = 'waiting'; const there = back(s.loaded_kmh); wait(w, a, why, T); a.next = Math.max(a.next!, there); return; }
      w.fire.advance(T, wx);
      const fronts = findFronts(w, T, false).fronts, close = bestCell(w, T, fronts, { at: here, cells: A.run_cells }), k = close ?? bestCell(w, T, fronts);
      if (k === null) {
        const home = spot(s.base), way = minutes(here, home, s.ferry_kmh);
        a.idle ??= T;
        if (T - a.idle < A.watch_min && T + 10 + way - a.since <= s.endurance_min) { a.phase = 'watching'; a.next = T + 10; a.way = [{ t: T, at: here }]; a.goal = null; return; }
        if (w.aircraft.every((o) => o === a || o.phase === 'leaving' || o.phase === 'home' || o.phase === 'base')) emit(w, 'air_home', 'unit', 'Nothing left to attack from the air: the aircraft fly home');
        a.phase = 'leaving'; a.next = T + way; a.way = [{ t: T, at: here }, { t: a.next, at: home }]; a.goal = null;
        return;
      }
      a.idle = null;
      a.phase = 'working';
      if (close === null) {
        // the edge near here is out or has moved away: on to the next one, with the load
        a.goal = cellOf(k);
        a.next = T + minutes(here, a.goal, s.loaded_kmh);
        a.way = [{ t: T, at: here }, { t: a.next, at: a.goal }];
        return;
      }
      drop(w, a, k, T);
      const next = viaReservoir(a, cellOf(k), T, goal(), s.empty_kmh);
      if (next - a.since <= s.endurance_min) { a.next = next; return; }
      a.phase = 'refuel';
      a.next = T + s.refuel_min;
      a.way = [{ t: T, at: cellOf(k) }, { t: T + minutes(cellOf(k), lake, s.empty_kmh), at: lake }];
      a.goal = null;
    }
  }
}

/** Everything the aircraft do between t0 and t1, in the order it happens. The fire is carried along to each drop; `step` finishes it. */
export function airAttack(w: World, t0: number, t1: number, wx: FireWeather) {
  if (!w.airCalls) return;
  const before = w.drops.length;
  for (let guard = 0; guard < 500; guard++) {
    let a: AircraftRT | null = null;
    for (const x of w.aircraft) if (x.next !== null && x.next < t1 && (!a || x.next < a.next!)) a = x;
    if (!a) break;
    act(w, a, Math.max(a.next!, t0), wx);
  }
  const done = w.drops.slice(before);
  if (!done.length) return;
  const litres = done.reduce((s, d) => s + d.litres, 0), out = done.reduce((s, d) => s + d.out, 0), d = done[done.length - 1];
  emit(w, 'air_drop', 'unit', `${done.length} water ${done.length === 1 ? 'drop' : 'drops'}, ${litres.toLocaleString('en-IN')} L${out ? `: ${out} ha put out` : ''}`, { row: d.row, col: d.col });
}

/** The aircraft for the screens. */
export function airViews(w: World): AircraftView[] {
  const T = tMinOf(w);
  return w.aircraft.map((a) => { const [row, col] = placeAt(a, T); return { id: a.id, name: a.name, kind: a.kind, phase: a.phase, row, col, target: a.goal && [a.goal[0], a.goal[1]], held: a.held, drops: a.drops, litres: a.litres, next_min: a.next }; });
}

/** Cells put out from the air by minute T. */
export function cellsOut(w: World, T: number): number {
  let n = 0;
  for (let k = 0; k < N; k++) if (w.fire.outAt[k] <= T) n++;
  return n;
}
