// Node test: what the realistic 3D view of the command centre shows is what the simulation says. No browser, no graphics.
// From frontend/:  npm run fire3d:test
//
// Checks where the study area lies on the real landscape, the fire map against the engine's fire, the fire lines against the
// line cells, the places of vehicles, houses, camera traps and herds, and where the buttons over the maps go to.
import { Flames } from '../nilgiris/flames';
import { fillGaps } from '../nilgiris/front';
import { Burn } from '../nilgiris/render/burn';
import type { Frame } from '../nilgiris/render/frame';
import { Orbit } from '../nilgiris/render/orbit';
import { Pins, type Pin } from '../nilgiris/render/pins';
import { decodeHeights, Region, type MapFile } from '../nilgiris/region';
import { PLANTS, plantsIn, STRIDE, trunksNear } from '../nilgiris/planting';
import type { Strip } from '../nilgiris/render/burn';
import { SPECIES } from '../nilgiris/species';
import { newBody } from '../nilgiris/wildlife';
import { followPlace, goTo, justAsked, lookAt } from '../command/goTo';
import { zoomFor } from '../components/maps/look';
import { burningSpots, possibleFires } from '../components/maps/spots';
import { applyStudyArea, GRID } from '../config';
import { Engine } from '../sim/engine';
import { FIRE_BURNED, FIRE_BURNING, FIRE_UNBURNED } from '../sim/fire';
import { AIR_CHOICES, HERDS, PARAMS, SCENARIOS, type AirChoice } from '../sim/params';
import { Stage } from '../sim/stage';
import type { HerdDef } from '../sim/types';
import type { SimInputs } from '../sim/world';
import type { Bootstrap } from '../services/api';
import type { AllocationPlan, Asset, Device, EventState, FireObservation, TerrainCell, Unit, WeatherHour, WildlifeAnomaly } from '../types';
import { computeRisk, withPeakRisk } from '../utils/risk';
import { fall, LEAVES, onto, release, type Aimed } from './aim';
import { Film } from './film';
import { fillAt, fillRun, Flights } from './flights';
import { Glide, KEEPS } from './glide';
import { buildMapView } from './mapView';
import { DRIVEN, panic, panicOf, ROOM, type Runner } from './fear';
import { along, besideLine, builtAt, covered, flock, herdWalk, landings, lookout, mismatch, parking, speciesOf, hamlets, stray, stripOf, studyAt, trapPlace, TREE_SHAPE, xOf, zOf } from './place';

declare const process: { env: Record<string, string | undefined>; exitCode?: number; cwd(): string };
const nodeImport = (m: string) => import(/* @vite-ignore */ m);
let failed = 0, n = 0;
const check = (name: string, ok: boolean, note = '') => { n++; if (!ok) failed++; console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${note ? `  (${note})` : ''}`); };

async function main() {
  const { existsSync, readFileSync } = await nodeImport('node:fs'), { gunzipSync } = await nodeImport('node:zlib'), path = await nodeImport('node:path'), { pathToFileURL } = await nodeImport('node:url');
  const dir = process.env.NILGIRIS_DATA ?? 'public/nilgiris/';
  const raw = (f: string) => { const b = readFileSync(`${dir}region/${f}`) as Uint8Array; return new Uint8Array(b[0] === 0x1f && b[1] === 0x8b ? gunzipSync(b) : b); };
  const region = new Region(decodeHeights(raw('height.bin')), raw('kinds.bin'), raw('water.bin'), JSON.parse(readFileSync(`${dir}region/map.json`, 'utf8')) as MapFile);

  // the shipped database, only read
  const root = process.cwd(), file = [path.resolve(root, '../database/pyrasense_demo.db'), process.env.PYRASENSE_TEST_DB ?? ''].find((p) => p && existsSync(p));
  if (!file) { check('the shipped database was found', false, 'set PYRASENSE_TEST_DB to its path'); process.exitCode = 1; return; }
  const db = await nodeImport(pathToFileURL(path.resolve(root, 'server/pyrasenseDb.mjs')).href), con = db.openDb(file, { readOnly: true }), boot = db.readBootstrap(con, { file });
  con.close();
  const sc = boot.meta.scenario;
  applyStudyArea({ rows: sc.grid_rows, cols: sc.grid_cols, cellMeters: sc.cell_size_m, center: [sc.center_lon, sc.center_lat], label: sc.name, windowStartUtc: sc.window_start_utc, windowHours: boot.weather.length, nowIndex: sc.now_index });
  const terrain = boot.terrain as TerrainCell[], inputs: SimInputs = { terrain, weather: boot.weather as WeatherHour[], units: boot.units as Unit[], devices: boot.devices as Device[], assets: boot.assets as Asset[], herds: boot.herds as HerdDef[] };

  // ---- the study area on the landscape
  const S = studyAt(GRID.center, GRID.rows, GRID.cols, GRID.cellMeters), at = (r: number, c: number) => terrain[r * GRID.cols + c].elevation_m, off = mismatch(region, S, at);
  check('the study area lies on the grid its data was made on', S.x === -21190 && S.z === -9000, `west edge ${S.x}, north edge ${S.z} in region metres`);
  check('it lies inside the mapped region', covered(S) && !covered({ ...S, x: -60000 }));
  check('its heights are those of the landscape', off < 6, `middle difference ${off.toFixed(1)} m`);
  check('another place would not match', mismatch(region, { ...S, x: S.x + 9000 }, at) > 25 && mismatch(region, S, (r, c) => at(GRID.rows - 1 - r, c)) > 25);

  // ---- the fire map
  const X = Infinity, g = fillGaps([X, 5, X, X, X, X, X, X, X, 200, 220], 1, 11);
  check('gaps in the arrival times are filled from their neighbours only', g.time[1] === 5 && g.time[0] === 5 && g.time[2] === 5 && g.time[4] === 5 && g.known.join('') === '01000000011' && fillGaps([X, X, X, X, X, 5], 1, 6).time[0] === 1e6);
  check('ahead of a front that still moves they follow its pace', fillGaps([X, 200, 220, X], 1, 4).time[3] === 240 && fillGaps([X, 200, 215, 220, X], 1, 5).time[4] === 225);
  check('a cell not reached by the end is never dated before it', g.time[8] > 220 && fillGaps([X, 180, 215, 220, X], 1, 5).time[0] > 220);
  const cfg = SCENARIOS.find((s) => s.id === 'wind-shift')!, e = new Engine(inputs, cfg);
  e.run();
  const frame = { u: { uCloudMap: { value: null } } } as unknown as Frame, burn = new Burn(frame, S), F = e.w.fire, N = GRID.rows * GRID.cols;
  burn.setFire(F.arrival, F.burnMin);
  let ages = true, burns = true, calm = true, tested = 0;
  for (const T of [90, 180, 240, 300, 420, 600, 720]) {
    burn.now = T;
    const st = e.fireStateAt(T), hot = new Map(burn.burning().map((q) => [q.cell, q.heat]));
    for (let k = 0; k < N; k++) {
      const r = Math.floor(k / GRID.cols), c = k % GRID.cols, a = burn.age(xOf(S, c), zOf(S, r));
      if (st[k] === FIRE_BURNING) { tested++; if (!((hot.get(k) ?? 0) > 0)) burns = false; if (a === null || Math.abs(a - (T - F.arrival[k])) > 0.01) ages = false; }
      if (st[k] === FIRE_BURNED && (a === null || a < 0)) ages = false;
      if (st[k] === FIRE_UNBURNED && (hot.get(k) ?? 0) > 0) calm = false;
    }
  }
  // the front where a run is stopped: only the past is known then, as in the live simulation
  let fronts = 0, stops = 0;
  for (let T = 70; T <= 600; T += 10) {
    const past = Float64Array.from(F.arrival, (a) => (a <= T ? a : Infinity)), now = new Burn(frame, S);
    now.setFire(past, F.burnMin); now.now = T;
    let moving = false, shown = false;
    for (let k = 0; k < N; k++) {
      if (!(past[k] > T - 10 && past[k] <= T)) continue;
      const r = Math.floor(k / GRID.cols), c = k % GRID.cols;
      for (const [y, x] of [[0, 1], [0, -1], [1, 0], [-1, 0]]) {
        const u = (r + y) * GRID.cols + c + x;
        if (r + y < 0 || c + x < 0 || r + y >= GRID.rows || c + x >= GRID.cols || Number.isFinite(past[u])) continue;
        // flames stand from the front to some metres behind it, deeper in a fast fire, and end half way to the next cell (burn.ts)
        const pace = now.time[u] - now.time[k], fast = Math.min(1, Math.max(0, (100 / pace - 0.4) / 8.6)), deep = 7 + 17 * fast * fast * (3 - 2 * fast);
        moving = true;
        for (let d = 0; d < 49 && !shown; d += 3) { const a = now.age(xOf(S, c) + x * d, zOf(S, r) + y * d); if (a !== null && pace > 0 && (a / pace) * 100 > -2 && (a / pace) * 100 < deep) shown = true; }
      }
    }
    if (moving) { stops++; if (shown) fronts++; }
  }
  check('whenever a run is stopped while the fire moves, its front is there to be drawn', stops > 8 && fronts === stops, `${fronts} of ${stops} moments`);
  check('every burning cell of the engine can show flames', burns && tested > 60, `${tested} cells at 7 moments`);
  check('no cell that the engine has not reached shows flames of its own', calm);
  check('the picture knows how long each cell has burnt', ages);
  const before = burn.version; burn.setFire(F.arrival, F.burnMin);
  check('the same fire is not worked out twice', burn.version === before);

  // ---- fire lines
  const D = e.w.dispatches, L = F.lines;
  check('every dispatch has its line at the same place in the list', D.length > 2 && D.length === L.length && D.every((d, i) => d.unit_id === L[i].unitId));
  let wide = 0, seen = 0, straight = true;
  for (const T of [200, 300, 400, 720]) {
    const built = builtAt(D, L, T), started = D.flatMap((d, i) => (T >= d.arrival_min && !(L[i].cutAt !== null && L[i].cutAt! < d.arrival_min) ? [i] : []));
    if (built.length !== started.length) straight = false;
    built.forEach((b, q) => {
      const i = started[q], cut = L[i].cutAt ?? Infinity, cells = L[i].cells.filter(([, t]) => t <= Math.min(T, cut)), [ex, sz] = along(b.axis_deg);
      let far = 0;
      for (const [k] of cells) { const r = Math.floor(k / GRID.cols), c = k % GRID.cols; far = Math.max(far, Math.abs((c - b.target[1]) * ex + (r - b.target[0]) * sz)); }
      seen++; wide = Math.max(wide, Math.abs(far - b.half));
      const s = stripOf(S, b), len = Math.hypot(s.bx - s.ax, s.bz - s.az);
      if (Math.abs(len - 2 * b.half * GRID.cellMeters) > 0.01 || Math.hypot((s.ax + s.bx) / 2 - xOf(S, b.target[1]), (s.az + s.bz) / 2 - zOf(S, b.target[0])) > 0.01) straight = false;
    });
  }
  check('the cleared strips are as long as the built part of each line', seen > 4 && wide <= 1.05, `${seen} lines, largest difference ${wide.toFixed(2)} cells`);
  check('strips run through the middle of their line', straight);

  // ---- places
  let clear = 0, dry = true;
  for (const u of inputs.units) { const p = parking(region, xOf(S, u.col), zOf(S, u.row), 6.5), T = trunksNear(region, p.x, p.z, 6.5); let hit = 0; for (let k = 0; k < T.length; k += 3) if (Math.hypot(T[k] - p.x, T[k + 1] - p.z) < 3 + T[k + 2]) hit++; if (!hit) clear++; if (region.shoreAt(p.x, p.z) > -2 || Math.hypot(p.x - xOf(S, u.col), p.z - zOf(S, u.row)) > 45) dry = false; }
  check('vehicles park beside the trees, not in them', clear >= inputs.units.length - 1 && dry, `${clear} of ${inputs.units.length} free`);
  // the reservoirs of the aircraft (sim/air.ts) on the landscape, and where helicopters wait
  const lake = (kind: 'helicopter' | 'water_plane') => { const p = PARAMS.air[kind].reservoir; return { x: xOf(S, (GRID.cols - 1) / 2) + p.east_km * 1000, z: zOf(S, (GRID.rows - 1) / 2) + p.south_km * 1000 }; }, dip = lake('helicopter'), scoop = lake('water_plane');
  check('the aircraft take their water from real reservoirs', region.shoreAt(dip.x, dip.z) > 15 && region.shoreAt(scoop.x, scoop.z) > 15, `${PARAMS.air.helicopter.reservoir.name} ${region.shoreAt(dip.x, dip.z).toFixed(0)} m and ${PARAMS.air.water_plane.reservoir.name} ${region.shoreAt(scoop.x, scoop.z).toFixed(0)} m from the shore`);
  let narrow = Infinity, gap = Infinity;
  const stretch = (kind: 'helicopter' | 'water_plane', n: number) => { const [a, b] = fillRun(kind, fillAt(kind, n)); return Array.from({ length: 33 }, (_, i) => ({ x: xOf(S, 0) + a.x + ((b.x - a.x) * i) / 32, z: zOf(S, 0) + a.z + ((b.z - a.z) * i) / 32 })); };
  for (const s of [stretch('helicopter', 0), stretch('helicopter', 1), stretch('water_plane', 0)]) for (const p of s) narrow = Math.min(narrow, region.shoreAt(p.x, p.z));
  for (const p of stretch('helicopter', 0)) for (const q of stretch('helicopter', 1)) gap = Math.min(gap, Math.hypot(p.x - q.x, p.z - q.z));
  check('they fill up over open water, each helicopter on its own stretch', narrow > 20 && gap > 60, `never closer than ${narrow.toFixed(0)} m to the shore, ${gap.toFixed(0)} m between the two`);
  let run = 0;
  for (let x = scoop.x - 160; x <= scoop.x + 160; x += 40) for (let z = scoop.z - 160; z <= scoop.z + 160; z += 40) for (let a = 0; a < 180; a += 3) {
    let l = 0;
    for (const d of [1, -1]) { let q = 0; while (region.shoreAt(x + d * Math.cos((a * Math.PI) / 180) * (q + 20), z + d * Math.sin((a * Math.PI) / 180) * (q + 20)) > 14) q += 20; l += q; }
    run = Math.max(run, l);
  }
  check('the water plane has more open water than the 1,340 m it needs to scoop', run > 1340, `a straight ${run} m with at least 14 m of water on both sides`);
  const land = landings(region, dip.x, dip.z, 2), free = land.map((p) => { const T = trunksNear(region, p.x, p.z, 12); let k = 0; for (let i = 0; i < T.length; i += 3) if (Math.hypot(T[i] - p.x, T[i + 1] - p.z) < 9) k++; return k; });
  check('waiting helicopters stand on dry, open, gentle ground by the water, each on its own', land.length === 2 && Math.hypot(land[0].x - land[1].x, land[0].z - land[1].z) > 30 && land.every((p) => { const w = region.shoreAt(p.x, p.z), g = region.base(p.x, p.z); return w < -12 && w > -80 && Math.hypot(g.dx, g.dz) < 0.3; }) && free.every((k) => k === 0), `${land.map((p) => `${(-region.shoreAt(p.x, p.z)).toFixed(0)} m from the water`).join(', ')}, ${free.join(' and ')} trees in the way`);
  const town = inputs.assets.find((a) => a.kind === 'settlement')!, yards = hamlets(region, S, town.cells, 5), houses = yards.flatMap((y) => y.houses);
  check('the settlement gets its houses, apart from each other and on its own cells', yards.length >= 3 && houses.every((h, i) => houses.every((o, j) => i === j || Math.hypot(h.x - o.x, h.z - o.z) >= 9.5)) && yards.every((y) => town.cells.some(([r, c]) => Math.abs(y.x - xOf(S, c)) <= 50 && Math.abs(y.z - zOf(S, r)) <= 50) && y.houses.every((h) => Math.hypot(h.x - y.x, h.z - y.z) + 4 < y.yard)), `${houses.length} houses in ${yards.length} hamlets`);
  const traps = inputs.devices.filter((d) => d.kind === 'camera_trap').map((d) => ({ d, t: trapPlace(region, xOf(S, d.col), zOf(S, d.row)) }));
  check('camera traps hang on trees near their cell', traps.length > 5 && traps.every(({ d, t }) => Math.hypot(t.x - xOf(S, d.col), t.z - zOf(S, d.row)) < 27) && traps.filter(({ t }) => !t.post).length >= traps.length / 2, `${traps.filter(({ t }) => !t.post).length} on trees, ${traps.filter(({ t }) => t.post).length} on posts`);

  // ---- herds
  const names: [string, string][] = [['Chital (spotted deer)', 'chital'], ['Gaur (Indian bison)', 'gaur'], ['Asian elephant', 'elephant'], ['Wild boar', 'boar'], ['Spotted Deer', 'chital'], ['Barking Deer', 'muntjac'], ['Nilgiri Tahr', 'tahr']];
  check('species of the simulation find their animals', names.every(([a, b]) => speciesOf(a).id === b) && [...HERDS, ...(inputs.herds ?? [])].every((h) => SPECIES.includes(speciesOf(h.species))));
  const herd = flock('H-1', 'Chital (spotted deer)', 24), same = flock('H-1', 'Chital (spotted deer)', 24);
  check('a herd has all its animals, always the same ones', herd.animals.length === 24 && JSON.stringify(herd.animals) === JSON.stringify(same.animals) && new Set(herd.animals.map((a) => a.look.id)).size === 2);
  check('their 3D models are there', [...HERDS, ...(inputs.herds ?? [])].every((h) => flock(h.id, h.species, h.group_size).animals.every((a) => existsSync(`${dir}animals/${a.look.id}.bin`))));
  const b = newBody(), q = newBody(); let jump = 0, reach = 0, poses = true;
  for (let i = 0; i < 24; i += 3) for (let t = 0; t < 400; t += 0.5) {
    stray(herd, i, t, { tight: 1, going: 0, heading: 0 }, b); stray(herd, i, t + 0.5, { tight: 1, going: 0, heading: 0 }, q);
    jump = Math.max(jump, Math.hypot(q.x - b.x, q.z - b.z) / 0.5); reach = Math.max(reach, Math.hypot(b.x, b.z));
    if (b.graze < 0 || b.graze > 1 || b.alert < 0 || b.alert > 1 || !Number.isFinite(b.yaw) || b.speed < 0) poses = false;
  }
  check('grazing animals walk, they never jump', jump < herd.sp.walk * 1.6 && poses, `fastest step ${jump.toFixed(2)} m/s`);
  check('and they stay with their herd', reach < herd.sp.spread * 4.2, `${reach.toFixed(0)} m at most`);
  stray(herd, 3, 10, { tight: 0.7, going: 5, heading: 1.2 }, b);
  check('a herd on the run faces the way it goes', Math.abs(b.yaw - 1.2) < 0.2 && b.speed > 4 && b.graze === 0);
  const s1 = { ...stray(herd, 5, 10, { tight: 1, going: 0, heading: 0, still: true }, b) }, s2 = stray(herd, 5, 200, { tight: 1, going: 0, heading: 0, still: true }, q);
  // in fear of a fire: the middle of the herd, and each animal for itself
  {
    const sp = speciesOf('Chital'), F3 = flock('H-1', 'Chital (spotted deer)', 24), run = panicOf(sp), place = { x: 0, z: 0 }, fire = { x: -700, z: 60 }, h: Runner = { x: -run * 7, z: 5, heading: 0.1, pace: run }, dt = 1 / 30, body = newBody(), last = new Map<number, { x: number; z: number }>();
    // a lake on the far side
    const dry = (x: number, z: number) => Math.hypot(x - 75, z - 20) > 26;
    let out = 0, slow = Infinity, wet = 0, spin = 0, gone = 0, calm = 0, slip = 0, back = Infinity;
    for (let t = 0; t < 150; t += dt) {
      const was = h.heading; panic(h, place, fire, t, dt, run, 0.4, dry);
      spin = Math.max(spin, Math.abs(Math.atan2(Math.sin(h.heading - was), Math.cos(h.heading - was))) / dt);
      if (t > 9) out = Math.max(out, Math.hypot(h.x, h.z));
      if (!dry(h.x, h.z)) wet++;
      if (t < 12) gone = Math.max(gone, Math.hypot(h.x - fire.x, h.z - fire.z) - 700);
      slow = Math.min(slow, h.pace / run); back = Math.min(back, Math.hypot(h.x - fire.x, h.z - fire.z));
      for (let i = 0; i < 24; i += 5) {
        stray(F3, i, t, { tight: 0.5, going: h.pace, heading: h.heading, alarm: 1, fear: true, spin: Math.atan2(Math.sin(h.heading - was), Math.cos(h.heading - was)) / dt }, body);
        if (body.doing !== 'fleeing' || body.graze || body.speed < sp.walk * 2) calm++;
        const x = h.x + body.x, z = h.z + body.z, q = last.get(i); last.set(i, { x, z });
        // its legs go as fast as it gets on, and it faces the way it goes
        if (q && t > 1) slip = Math.max(slip, Math.hypot((x - q.x) / dt - Math.cos(body.yaw) * body.speed, (z - q.z) / dt - Math.sin(body.yaw) * body.speed) / body.speed);
      }
    }
    check('a herd near a fire runs and goes on running, away from the flames and round water', slow > 0.55 && wet === 0 && out < ROOM * 2.4 && gone > 20 && back > 600 && spin < 2.6, `never slower than ${(slow * run).toFixed(1)} m/s, within ${out.toFixed(0)} m of its place, never closer than ${back.toFixed(0)} m to a fire 700 m away`);
    check('none of its animals feeds or walks, and their legs keep up with them', calm === 0 && slip < 0.25, `off by ${(slip * 100).toFixed(0)}% of the speed at most`);
    check('elephants, gaur and boar run as well', ['Asian elephant', 'Gaur (Indian bison)', 'Wild boar', 'Chital (spotted deer)'].every((s) => panicOf(speciesOf(s)) > speciesOf(s).walk * 4 && panicOf(speciesOf(s)) < 9), ['Asian elephant', 'Gaur (Indian bison)', 'Wild boar', 'Chital (spotted deer)'].map((s) => `${s.split(' ')[0]} ${panicOf(speciesOf(s)).toFixed(1)} m/s`).join(', '));
  }
  check('with reduced motion nothing wanders', s1.x === s2.x && s1.z === s2.z && s1.speed === 0);

  // ---- the buttons over the maps
  const plan = ['xx.....X', 'x.......', '....XX..', '...xxX..', '..XX....', '.......x'], cell = (k: number) => plan[Math.floor(k / 8)][k % 8];
  const two = burningSpots((k) => cell(k) !== '.', (k) => cell(k) === 'X', 6, 8);
  check('Fire goes to each fire that still burns, the largest first', two.length === 2 && two[0].text === 'Fire, 5 cells burning' && two[1].text === 'Fire, 1 cell burning' && two[1].row === 0 && two[1].col === 7);
  check('to the middle of the whole fire, burnt ground included', two[0].row === 3 && two[0].col === 3.5 && two[0].reach === 4);
  let same2 = true, most = 0;
  for (const T of [180, 300, 420]) {
    const st = e.fireStateAt(T), list = burningSpots((k) => st[k] > 0, (k) => st[k] === FIRE_BURNING, GRID.rows, GRID.cols), count = st.filter((s) => s === FIRE_BURNING).length;
    if (list.reduce((s, f) => s + Number(/\d+/.exec(f.text)![0]), 0) !== count || !count) same2 = false;
    most = Math.max(most, count);
    for (let k = 0; k < N; k++) if (st[k] === FIRE_BURNING && !list.some((f) => Math.abs(Math.floor(k / GRID.cols) - f.row) <= f.reach / 2 && Math.abs((k % GRID.cols) - f.col) <= f.reach / 2)) same2 = false;
  }
  check('it names every burning cell of the engine once, and each lies in the picture', same2, `up to ${most} cells`);
  const herdAt = (id: string, state: string) => ({ id, state, location: { row: 1, col: 2 } }) as unknown as WildlifeAnomaly, seenFrom = (pct: number) => ({ row: 3, col: 4, confidence_pct: pct }) as unknown as FireObservation;
  const might = possibleFires([seenFrom(40), seenFrom(90)], [herdAt('W-1', 'detected'), herdAt('W-2', 'potential_fire'), herdAt('W-3', 'dismissed'), herdAt('W-4', 'verified_incident'), herdAt('W-5', 'investigating')]).map((s) => s.text);
  check('an animal event is listed as a possible fire only once it was made one', might.join('; ') === 'W-4, verified incident; W-2, potential fire; Satellite detection, 90% confidence; Satellite detection, 40% confidence');
  const seq: string[] = [], flat = {}, deep = {}, note = (name: string) => (p: { row: number } | null) => { seq.push(name + (p ? p.row : 'all')); }, early = justAsked();
  lookAt({ row: 5, col: 6, reach: 3 });
  const off2 = followPlace(flat, note('2D ')); followPlace(flat, note('again '))(); const off3 = followPlace(deep, note('3D '));
  lookAt(null); off2(); goTo(9, 9); const late = justAsked(); off3(); lookAt(null);
  check('the 2D map and the 3D view follow the same place, each once', seq.join('; ') === '2D 5; 3D 5; 2D all; 3D all; 3D 9', seq.join('; '));
  check('a page that opens knows when a panel has just named a place', !early && late);
  const film = {}, heard: string[] = [];
  lookAt({ row: 1, col: 1, reach: 3 });
  const off4 = followPlace(film, (p) => { heard.push(p ? 'place' : 'all'); }, true), first = heard.length;
  lookAt(null); off4();
  check('a film that begins is not stopped by a place that was named before it', first === 0 && heard.join() === 'all');
  const zoom = zoomFor(10, 600), across = (40_075_017 * Math.cos((GRID.center[1] * Math.PI) / 180)) / 512 / 2 ** zoom * 300;
  check('ten cells take half of the free part of the map, and the map never comes closer than its picture is sharp', Math.abs(across - 10 * GRID.cellMeters) < 0.01 && zoomFor(20, 600) < zoom && zoomFor(1, 5000) === 15.2, `zoom ${zoom.toFixed(1)}`);
  check('the pictures of the landscape from above are there', ['study_1024', 'study_2048', 'study_4096', 'around_1536', 'around_3072', 'far_2560'].every((f) => existsSync(`${dir}aerial/${f}.webp`)));

  // ---- names on the maps
  const states: EventState[] = ['detected', 'potential_fire', 'dismissed', 'verified_incident', 'investigating'], data = { ...(boot as Bootstrap), zones: withPeakRisk(boot.zones, computeRisk(terrain, inputs.weather[sc.now_index])) }, bare = data.zones[0];
  const events = states.map((state, i) => ({ ...data.anomalies[0], id: `W-${i}`, species: 'Asian elephant', state }));
  const view = buildMapView({ mode: 'control', data, risks: [], base: 'none', overlays: new Set(['wildlife', 'zones']), hour: 0, anomalies: events, devices: [], plan: { uncovered_zone_ids: [bare.id], assignments: [] } as unknown as AllocationPlan, scenario: null });
  check('an animal event is named after its state, a possible fire only once it was made one', view.herds.map((h) => h.label).join('; ') === 'W-0, Asian elephant, detected; W-1, Asian elephant, potential fire; W-2, Asian elephant, dismissed; W-3, Asian elephant, verified incident; W-4, Asian elephant, investigating');
  check('possible fires, incidents and zones without cover must be read', view.herds.map((h) => Number(!!h.loud)).join('') === '01010' && view.labels.filter((l) => l.loud).map((l) => l.text).join() === `${bare.name}: no unit within 30 min`);

  // a crowd round one place, drawn with a pen that only writes down where names and badges come
  const W = 800, H = 500, words: { t: string; x: number; y: number; w: number }[] = [], discs: [number, number, number][] = [], kept: Record<string, unknown> = {}; let pill = [0, 0, 0];
  const does: Record<string, (...a: never[]) => unknown> = { measureText: (t: string) => ({ width: t.length * 6.2 }), roundRect: (x: number, y: number, w: number) => { pill = [x, y, w]; }, fillText: (t: string) => { words.push({ t, x: pill[0], y: pill[1], w: pill[2] }); }, drawImage: (_: unknown, x: number, y: number, w: number) => { discs.push([x + w / 2, y + w / 2, w / 2 - 3]); } };
  const paper = () => ({ width: 0, height: 0, getContext: () => new Proxy(kept, { get: (o, k) => does[k as string] ?? o[k as string] ?? (() => undefined), set: (o, k, v) => { o[k as string] = v; return true; } }) }) as unknown as HTMLCanvasElement;
  const page = globalThis as unknown as { document?: unknown; Path2D?: unknown };
  page.Path2D = class {}; page.document = { createElement: paper };
  const crowd = (turn: number): Pin[] => [
    ...Array.from({ length: 11 }, (_, i): Pin => ({ key: `u${i}`, x: 400 + Math.cos(i * 2.4 + turn) * (14 + i * 9), y: 0, z: 250 + Math.sin(i * 2.4 + turn) * (10 + i * 6), text: `Engine ${i}, standby`, colour: '#62d286', icon: 'engine', rank: 6 })),
    { key: 'g', x: 386, y: 0, z: 268, text: 'W-03, gaur, investigating', colour: '#87c6da', face: 2, rank: 7 },
    { key: 'f', x: 418, y: 0, z: 236, text: 'W-01, chital, potential fire', colour: '#fc7f41', face: 1, rank: 9, loud: true },
    { key: 'z', x: 380, y: 0, z: 284, text: 'West valley scrub: no unit within 30 min', colour: '#f75265', rank: 6.5, loud: true },
  ];
  let read = 0, hidden = 0, outside = 0, badges = true;
  for (let turn = 0; turn < 12; turn++) {
    const pins = new Pins(paper()), list = crowd(turn / 2); pins.size(W, H, 1); pins.keep = [200, 60, 640, 440]; pins.solid = [560, 60, 640, 120];
    for (let i = 0; i < 40; i++) { words.length = discs.length = 0; pins.draw(list, (p, o) => { o.sx = p.x; o.sy = p.z; o.d = 500; return true; }, () => false, 0.1, false); }
    const must = words.filter((w) => /potential fire|no unit/.test(w.t)), free = (a: typeof words[0]) => words.every((b) => a === b || a.x >= b.x + b.w || b.x >= a.x + a.w || Math.abs(a.y - b.y) >= 20) && discs.every(([x, y, q]) => x + q <= a.x || x - q >= a.x + a.w || y + q <= a.y || y - q >= a.y + 20);
    read += must.length; hidden += must.filter((w) => !free(w)).length; outside += words.filter((w) => w.x < 200 || w.x + w.w > 640 || w.y < 56 || w.y + 20 > 444).length;
    for (const p of list) if (p.rank >= 7 && !discs.some(([x, y]) => Math.hypot(x - p.x, y - (p.z - 20)) < 1)) badges = false;
  }
  // a warning takes the place above the ring of an open event, the legend the one below
  const tight = new Pins(paper()), pair: Pin[] = [{ key: 'z', x: 382, y: 0, z: 321, text: 'West valley scrub: no unit within 30 min', colour: '#f75265', rank: 6.5, loud: true }, { key: 'n', x: 406, y: 0, z: 334, text: 'W-07, wildlife anomaly, detected', colour: '#ffca43', rank: 7, ring: true }];
  tight.size(W, H, 1); tight.keep = [96, 60, 700, 480]; tight.solid = [96, 348, 360, 480];
  for (let i = 0; i < 40; i++) { words.length = discs.length = 0; tight.draw(pair, (p, o) => { o.sx = p.x; o.sy = p.z; o.d = 500; return true; }, () => false, 0.1, false); }
  const [one, other] = words, apart = words.length === 2 && (one.x >= other.x + other.w || other.x >= one.x + one.w || Math.abs(one.y - other.y) >= 20), onLegend = words.some((w) => w.x < 360 && w.y + 20 > 348);
  delete page.document; delete page.Path2D;
  check('in a crowd the names that must be read are all there', read === 24, `${read} of 24`);
  check('nothing lies on them, and no name leaves the free part of the map', hidden === 0 && outside === 0, `${hidden} covered, ${outside} outside`);
  check('the badges of open animal events stay whole', badges);
  check('an open event is named beside its ring when a warning and the legend leave no other place', apart && !onLegend, words.map((w) => w.t).join('; '));

  // ---- the film camera (film.ts, render/orbit.ts): whole runs at 30 pictures a second, with the real land and the real aircraft
  const el = { addEventListener: () => {}, removeEventListener: () => {}, clientHeight: 800, clientWidth: 1200 } as unknown as HTMLElement, ground = (x: number, z: number) => region.height(x, z);
  // the trees as the film camera meets them: x, height of the middle of the crown, z, half its height, half its width; none on cleared ground
  const crowns = (x: number, z: number, r: number, bare: readonly Strip[]) => {
    const P = plantsIn(region, 'trees', x - r, z - r, r * 2), out: number[][] = [];
    for (let o = 0; o < P.length; o += STRIDE) {
      const [top, wide] = TREE_SHAPE[PLANTS[P[o + 5]]]!, s = P[o + 3], px = P[o], pz = P[o + 2];
      if (!bare.some((b) => { const n = Math.max(1, Math.ceil(Math.hypot(b.bx - b.ax, b.bz - b.az) / 2)); for (let i = 0; i <= n; i++) if (Math.hypot(b.ax + ((b.bx - b.ax) * i) / n - px, b.az + ((b.bz - b.az) * i) / n - pz) < b.wide) return true; return false; })) out.push([px, P[o + 1] + top * s * 0.66, pz, top * s * 0.36, wide * s * 0.92]);
    }
    return out;
  }, within = (T: number[][], x: number, y: number, z: number, k = 0.75) => T.some((t) => ((x - t[0]) / t[4]) ** 2 + ((y - t[1]) / t[3]) ** 2 + ((z - t[2]) / t[4]) ** 2 < k);
  /** until: the second at which somebody takes the camera; the run is not looked at any further then */
  /** height of a grown animal of a kind, as its model has it */
  const tall = new Map<string, number>(), tallOf = (species: string) => { const l = speciesOf(species).looks[0]; let h = tall.get(l.id); if (h === undefined) { const b = readFileSync(`${dir}animals/${l.id}.bin`) as Uint8Array, u = b[0] === 0x1f && b[1] === 0x8b ? new Uint8Array(gunzipSync(b)) : new Uint8Array(b), size = new DataView(u.buffer, u.byteOffset).getUint32(0, true); h = (JSON.parse(new TextDecoder().decode(u.subarray(4, 4 + size))) as { h: number }).h; tall.set(l.id, h); } return h; };
  const reel = (id: string, air: AirChoice, until = Infinity, aims = true) => {
    const cfg = SCENARIOS.find((s) => s.id === id)!, run = new Engine(inputs, { ...cfg, policy: { ...cfg.policy, air: AIR_CHOICES[air] } }), dt = 1 / 30;
    const steps = Math.round(cfg.duration_min / 10), fr = run.frames, W = run.w, film = new Film(), F = new Flights(), G = new Glide(), L = new Flames(S.rows, S.cols, S.cell, (S.cols * S.cell) / 1024), hits = new Map<string, Aimed>(), o = new Orbit(el, ground, { x: S.x + 3200, z: S.z + 3200, dist: 14000, yaw: 0.25, pitch: 0.72 }), high = new Map<string, number>();
    const out = { length: 0, there: Infinity, near: Infinity, low: Infinity, spin: 0, dash: 0, off: 0, drops: 0, filmed: 0, kinds: new Set<string>(), shots: 0, longest: 0, still: 0, words: new Set<string>(), hidden: 0, fell: Infinity, wet: Infinity, leaves: 0, crews: [] as number[], left: null as { free: boolean; moved: number; turned: number; step: number } | null, loads: [] as { id: string; kind: string; all: number; hot: number; watched: boolean; seen: number }[], close: Infinity, herds: [] as { text: string; runs: boolean; seen: number; pixels: number }[] };
    let tick = 0, now = 0, next = 0.7, since = 0, calm = 0, over = 0, first = true;
    // the vehicles at their lines, as the picture has them (atwork.ts), and the ground that is cleared for them
    const held = new Map<string, { x: number; z: number; yaw?: number; of: string }>();
    const line = (f: (typeof fr)[number]) => {
      const lines = builtAt(W.dispatches, W.fire.lines, f.t_min), at = new Map<string, { x: number; z: number; yaw?: number }>(), bare = lines.filter((l) => l.half >= 0).map((l) => stripOf(S, l)), here = new Map<string, number>();
      for (const u of f.units) {
        const l = u.phase === 'building_line' || u.phase === 'holding' ? lines.filter((q) => q.unit === u.id).pop() : undefined, key = `${Math.round(u.row)},${Math.round(u.col)}`, k = here.get(key) ?? 0;
        if (!l) continue;
        const [e, s] = along(l.axis_deg), burns = (q: number) => W.fire.arrival[Math.round(l.target[0] + e * q) * S.cols + Math.round(l.target[1] - s * q)] ?? Infinity, back = u.phase === 'holding', a = l.half * S.cell - (back ? 9.5 : 6), p = u.kind === 'dozer' ? { x: xOf(S, l.target[1]) + e * a, z: zOf(S, l.target[0]) + s * a, yaw: Math.atan2(s, e) + (back ? Math.PI : 0) } : { ...besideLine(S, l, k, burns(0.7) >= burns(-0.7) ? 1 : -1), yaw: undefined };
        // (whoever is on the picture stays there, also while its line grows)
        const of = l.target.join(), h = held.get(u.id), stays = film.now === 'crew' && film.subject === u.id && h?.of === of;
        if (!stays) held.set(u.id, { ...p, of });
        const w = stays ? h! : p;
        here.set(key, k + 1); at.set(u.id, w); bare.push({ ax: w.x, az: w.z, bx: w.x, bz: w.z, wide: u.kind === 'hand_crew' ? 6 : 7.5 });
      }
      return { at, bare };
    };
    let herdSeen = '', posts = line(fr[0]), crew = 0, crewSeen = 0, wild = false;
    const shots: string[] = [];
    const herds = new Map<string, { x: number; z: number; yaw?: number; run?: Runner }>(); // they walk from cell to cell, or run from the fire, as in the 3D view
    // the simulation goes on step by step, as on the page: it does not know yet where the fire will be
    let wetAt = Infinity, wind = { x: 0, z: 0 }, stay = W.fire.stay();
    let later = 0; // (while water falls the picture keeps its fire)
    const know = () => {
      stay = W.fire.stay(); const g = fillGaps(W.fire.arrival, S.rows, S.cols), w = fr[tick].weather, a = ((w.wind_from_deg + 180) * Math.PI) / 180;
      L.set(g.time, g.known, stay); wetAt = W.drops.length ? W.fire.outAt.reduce((p, q) => Math.min(p, q), Infinity) : Infinity; wind = { x: Math.sin(a) * w.wind_speed_m_s, z: -Math.cos(a) * w.wind_speed_m_s };
    };
    know();
    if (aims) F.aim = (v, near, secs, dir2, look, over) => release({ flames: L, cell: S.cell, minute: (s, falls) => G.in(s, falls, F.until(wetAt)), speed: F.speed, wind }, v, near, secs, dir2, hits, look, over);
    // water on its way down, and the load it belongs to
    const drops: { at: number; x: number; z: number; much: number; load: (typeof out.loads)[number] }[] = [], open = new Map<string, (typeof out.loads)[number]>(), place = new Map<string, { x: number; z: number }>();
    const dir = { x: 0, y: 0, z: 0 }, eye = { x: 0, y: 0, z: 0 }, was = new Map<string, boolean>(), ign = cfg.ignitions[0];
    F.set(fr[0].aircraft, 0, 0);
    while (over < 4 && now < 200) {
      now += dt;
      if (now >= next && tick < steps) { tick++; while (W.tick < tick && !run.done) run.step(); posts = line(fr[tick]); next = now + film.beat / 1000; if (F.pours) later ||= now; else know(); G.follow(fr[tick].t_min, now); F.set(fr[tick].aircraft, fr[tick].t_min, now); }
      if (tick === steps) { if (!out.length) out.length = now; over += dt; }
      if (later && (!F.pours || now - later > KEEPS)) { later = 0; know(); }
      const shown = G.step(dt, now, F.until(wetAt), F.pours);
      if (out.wet === Infinity && shown >= wetAt) out.wet = now;
      const f = fr[tick], sky = F.step(dt).map((q) => {
        const x = xOf(S, 0) + q.col * S.cell, z = zOf(S, 0) + q.row * S.cell, want = ground(x, z) + q.height; let y = (high.get(q.v.id) ?? want) + (want - (high.get(q.v.id) ?? want)) * (1 - Math.exp(-1.6 * F.speed * dt));
        high.set(q.v.id, y);
        y += q.over;
        // where its water comes down, by the way it flies (aim.ts reckons with that before it lets go)
        const was2 = place.get(q.v.id) ?? { x, z }, k = LEAVES[q.v.kind].share / dt / F.speed;
        place.set(q.v.id, { x, z });
        if (q.falls > 0.02 && !q.away) {
          const load = open.get(q.v.id) ?? { id: q.v.id, kind: q.v.kind, all: 0, hot: 0, watched: false, seen: 0 }, high2 = y - ground(x, z) - LEAVES[q.v.kind].below, to = q.due <= 0 ? hits.get(q.v.id) : undefined, v2 = { vx: (x - was2.x) * k, vz: (z - was2.z) * k }, v3 = to ? onto(q.v.kind, to, q.yaw, -q.due, { x: x - S.x, z: z - S.z }, high2, v2.vx, v2.vz, wind) : v2, d = fall(high2, v3.vx, v3.vz, wind);
          if (!open.has(q.v.id)) { open.set(q.v.id, load); out.loads.push(load); }
          drops.push({ at: now + d.secs / F.speed, x: x + d.x, z: z + d.z, much: q.falls * dt * F.speed, load });
        } else open.delete(q.v.id);
        const h = hits.get(q.v.id);
        return { f: q, x, y, z, ...(h && { mark: { x: h.x + S.x, z: h.z + S.z } }) };
      });
      for (let i = 0; i < sky.length; i++) for (let j = 0; j < i; j++) if (!sky[i].f.away && !sky[j].f.away) out.close = Math.min(out.close, Math.hypot(sky[i].x - sky[j].x, sky[i].y - sky[j].y, sky[i].z - sky[j].z));
      for (const h of f.herds) {
        const x = xOf(S, h.col), z = zOf(S, h.row), p = herds.get(h.id) ?? { x, z }, on = film.now === 'herd' && film.subject === h.id, fire = { x: xOf(S, ign?.col ?? 0), z: zOf(S, ign?.row ?? 0) }, lit = !!ign && shown > ign.at_min;
        const scared = !!ign && lit && (h.state === 'fleeing' || (h.state === 'displaced' && Math.hypot(fire.x - p.x, fire.z - p.z) < DRIVEN) || (on && !!p.run)), run = panicOf(speciesOf(h.species));
        if (!scared) { herds.set(h.id, herdWalk(p, { x, z }, dt, on, false)); continue; }
        const r: Runner = p.run ?? { x: p.x, z: p.z, heading: Math.atan2(p.z - fire.z, p.x - fire.x), pace: run };
        if (on && herdSeen !== h.id) { const a = Math.atan2(z - fire.z, x - fire.x); r.x = x - Math.cos(a) * run * 7; r.z = z - Math.sin(a) * run * 7; r.heading = a; r.pace = run; }
        if (on || Math.hypot(x - r.x, z - r.z) < ROOM * 2.2) panic(r, { x, z }, fire, now, dt, run, 0.3, () => true); else Object.assign(r, herdWalk(r, { x, z }, dt, false, true));
        herds.set(h.id, { x: r.x, z: r.z, yaw: r.heading, run: r });
      }
      herdSeen = film.now === 'herd' ? film.subject : '';
      const scene = film.see({
        frame: f, minute: shown, over: tick === steps, truth: true, ignitions: run.ignitions, startUtc: cfg.start_utc, arrival: W.fire.arrival, stay, wet: W.drops.length ? W.fire.outAt : null,
        rows: S.rows, cols: S.cols, cell: S.cell, at: (r, c) => ({ x: xOf(S, c), z: zOf(S, r) }), spread: (who) => speciesOf(f.herds.find((h) => h.id === who)!.species).spread, tall: (who) => tallOf(f.herds.find((h) => h.id === who)!.species), open: (x, z) => trunksNear(region, x, z, 26).length < 9, moved: (who) => posts.at.get(who) ?? herds.get(who), from: (x, z, dist, half, want, turn) => lookout(region, posts.bare, x, z, dist, half, want, turn), sky, pace: F.speed, late: F.until(wetAt) < G.goal, pours: F.pours, behind: G.behind, wide: 1, ground,
      });
      const cut = film.step(dt, scene);
      if (cut || first) { const secs = film.travel(o.now); if (process.env.FILM_LOG) console.log(`   ${id}: ${Math.hypot(film.view.x - o.now.x, film.view.z - o.now.z).toFixed(0)} m in ${secs.toFixed(1)} s, from ${o.now.dist.toFixed(0)} m to ${film.view.dist.toFixed(0)} m away`); o.guide = () => film.view; o.fly(film.view, secs); if (cut) { out.shots++; out.longest = Math.max(out.longest, now - since); since = now; } }
      if (film.calls) F.bring(film.calls);
      const d0 = o.now.dist, before = { ...film.view };
      o.update(dt);
      out.kinds.add(film.now!); out.words.add(film.caption.replace(/\d[\d,:]*/g, '#').replace(/(Engine|Dozer|Water tender|Hand crew|Helicopter) \S+/, '$1'));
      const e = o.eye, v = { x: o.focus.x - e.x, y: o.focus.y - e.y, z: o.focus.z - e.z }, l = Math.hypot(v.x, v.y, v.z);
      v.x /= l; v.y /= l; v.z /= l;
      for (let i = drops.length - 1; i >= 0; i--) {
        const p = drops[i];
        if (p.at > now) continue;
        drops.splice(i, 1);
        p.load.all += p.much;
        if (L.at(p.x - S.x, p.z - S.z, shown) > 0.1) p.load.hot += p.much;
        // while it is on the picture: does one see the place where the water comes down?
        if (film.now !== 'air' || film.subject !== p.load.id) continue;
        const x = p.x - e.x, y = ground(p.x, p.z) - e.y, z = p.z - e.z, q = Math.hypot(x, y, z);
        p.load.watched = true;
        if ((x * v.x + y * v.y + z * v.z) / q > Math.cos(0.3)) p.load.seen += p.much;
      }
      if (!first) {
        out.spin = Math.max(out.spin, Math.acos(Math.min(1, v.x * dir.x + v.y * dir.y + v.z * dir.z)) / dt);
        if (process.env.FILM_LOG && (Math.acos(Math.min(1, v.x * dir.x + v.y * dir.y + v.z * dir.z)) / dt > 2 || Math.hypot(e.x - eye.x, e.y - eye.y, e.z - eye.z) / dt / Math.max(120, Math.min(d0, o.now.dist)) > 5)) console.log(`   ${id} ${now.toFixed(2)} s: turns ${(Math.acos(Math.min(1, v.x * dir.x + v.y * dir.y + v.z * dir.z)) / dt).toFixed(1)}, dashes ${(Math.hypot(e.x - eye.x, e.y - eye.y, e.z - eye.z) / dt / Math.max(120, Math.min(d0, o.now.dist))).toFixed(1)}, ${film.now} ${film.subject}, focus moves ${Math.hypot(before.x - film.view.x, before.z - film.view.z).toFixed(1)} m, eye ${Math.hypot(e.x - eye.x, e.y - eye.y, e.z - eye.z).toFixed(1)} m, flies ${o.flying}, distance ${o.now.dist.toFixed(0)}`);
        out.dash = Math.max(out.dash, Math.hypot(e.x - eye.x, e.y - eye.y, e.z - eye.z) / dt / Math.max(120, Math.min(d0, o.now.dist)));
        if (Math.hypot(e.x - eye.x, e.y - eye.y, e.z - eye.z) / dt < 0.4) calm += dt; else calm = 0;
        out.still = Math.max(out.still, calm);
      }
      // (in front of animals and crews the branches give way: that camera may be among the trees)
      const near = film.now === 'herd' || film.now === 'crew';
      if (!near && !o.flying) out.low = Math.min(out.low, e.y - ground(e.x, e.z));
      if (!near && !(o.flying && wild) && within(crowns(e.x, e.z, 12, posts.bare), e.x, e.y, e.z)) out.leaves += dt;
      if (cut) wild = near || (!!shots.length && ['herd', 'crew'].includes(shots[shots.length - 1]));
      if (cut) { shots.push(film.now!); if (process.env.FILM_LOG) console.log(`${id} ${now.toFixed(1)} s, minute ${shown.toFixed(0)}: ${film.caption}`); }
      if (film.now === 'herd' && !o.flying) {
        // how many of them are in the picture, and how tall is one there (of 800 pixels)?
        const h = f.herds.find((q) => q.id === film.subject)!, at = herds.get(h.id)!, F2 = flock(h.id, h.species, h.group_size), b = newBody(), many = F2.animals.length;
        let inside2 = 0;
        F2.animals.forEach((_, i) => { stray(F2, i, now, at.run ? { tight: 0.5, going: at.run.pace, heading: at.run.heading, fear: true } : { tight: 0.45, going: 0, heading: 0 }, b); const x = at.x + b.x - e.x, z = at.z + b.z - e.z, y = ground(at.x + b.x, at.z + b.z) + 0.5 - e.y; if ((x * v.x + y * v.y + z * v.z) / Math.hypot(x, y, z) > Math.cos(0.42)) inside2++; });
        if (cut || !out.herds.length || out.herds[out.herds.length - 1].text !== film.caption) { if (process.env.FILM_LOG) console.log(`   ${film.caption}: ${inside2} of ${many} in the picture from ${l.toFixed(0)} m, ${at.run ? 'they run' : 'calm'}, ${Math.hypot(at.x - o.focus.x, at.z - o.focus.z).toFixed(1)} m beside its middle`); out.herds.push({ text: film.caption, runs: !!at.run, seen: inside2 / many, pixels: (tallOf(h.species) / l) * (800 / (2 * Math.tan(0.3665))) }); }
      }
      if (cut) { if (crew > 0) out.crews.push(crewSeen / crew); if (crew > 0 && process.env.FILM_LOG) console.log(`   crew seen ${crewSeen} of ${crew} pictures`); crew = crewSeen = 0; }
      if (film.now === 'crew' && !o.flying) {
        // from the vehicle to the eye, metre by metre
        const p = o.focus, T = crowns(p.x, p.z, l + 10, posts.bare);
        let free = true;
        for (let q = 0; q < l && free; q++) free = !within(T, p.x - v.x * q, p.y - v.y * q, p.z - v.z * q);
        crew++; if (free) crewSeen++;
      }
      Object.assign(dir, v); Object.assign(eye, { x: e.x, y: e.y, z: e.z });
      if (now >= until) {
        const at = () => ({ x: o.eye.x, y: o.eye.y, z: o.eye.z }), far = (a: ReturnType<typeof at>, b: ReturnType<typeof at>) => Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z), p = at(), yaw = o.yaw, pitch = o.pitch;
        o.release();
        for (let i = 0; i < 60; i++) o.update(dt);
        out.left = { free: o.guide === null, moved: far(at(), p), turned: Math.abs(Math.sin(o.yaw - yaw)) + Math.abs(o.pitch - pitch), step: 0 };
        // then a hand pulls the land by a third of the way to what is in the middle: it follows at once, but without a jump
        o.want.x += o.now.dist / 3;
        for (let i = 0; i < 60; i++) { const q = at(); o.update(dt); out.left.step = Math.max(out.left.step, far(at(), q) / Math.max(30, o.now.dist / 24)); }
        return out;
      }
      if (ign) { const far = Math.hypot(o.now.x - xOf(S, ign.col), o.now.z - zOf(S, ign.row)); if (far < 150 && o.now.dist < 900) out.there = Math.min(out.there, shown); if (shown >= ign.at_min && out.near === Infinity) out.near = far; }
      // is what the shot is about in the picture? (its middle, once the camera has got there)
      if (!o.flying && Math.hypot(before.x - o.focus.x, before.z - o.focus.z) > 60) out.off++;
      if (!o.flying) for (let i = 1; i < 12; i++) { const k = i / 12; if (ground(e.x + v.x * l * k, e.z + v.z * l * k) > e.y + v.y * l * k) { out.hidden++; break; } }
      for (const a of sky) { const falls = a.f.falls > 0.3; if (falls && !was.get(a.f.v.id)) { out.drops++; out.fell = Math.min(out.fell, now); const x = a.x - e.x, y = a.y - 30 - e.y, z = a.z - e.z, q = Math.hypot(x, y, z); if (q < 700 && (x * v.x + y * v.y + z * v.z) / q > Math.cos(0.33)) out.filmed++; } was.set(a.f.v.id, falls); }
      first = false;
    }
    return out;
  };
  const reels = (['camera-gap', 'ridge', 'night', 'two-fires', 'wind-shift', 'dry-wind'] as const).map((id) => ({ id, r: reel(id, id === 'dry-wind' ? 'both' : 'helicopters') })), none = reel('false-alarm', 'helicopters');
  const some = reels.map((q) => q.r), list = (f: (r: typeof none) => number) => some.map((r) => f(r).toFixed(0)).join(', '), wet = reels.filter((q) => q.r.drops > 0);
  check('it is at the fire before it starts, in every run', some.every((r) => r.there < 50 && r.near < 60), `there at minute ${list((r) => r.there)}, fires start at 60`);
  check('it never goes down into the trees, and no hill stands in its way', [...some, none].every((r) => r.low > 20 && r.leaves < 0.35 && r.hidden < 15), `lowest ${Math.min(...some.map((r) => r.low)).toFixed(0)} m above the ground, for at most ${Math.max(...[...some, none].map((r) => r.leaves)).toFixed(1)} s of a run through leaves, for at most ${(Math.max(...[...some, none].map((r) => r.hidden)) / 30).toFixed(1)} s behind a hill`);
  {
    // the tree shapes behind that are those of the models
    const b = readFileSync(`${dir}plants/plants.bin`) as Uint8Array, u = b[0] === 0x1f && b[1] === 0x8b ? new Uint8Array(gunzipSync(b)) : new Uint8Array(b), size = new DataView(u.buffer, u.byteOffset).getUint32(0, true), M = (JSON.parse(new TextDecoder().decode(u.subarray(4, 4 + size))) as { plants: Record<string, { min: number[]; ext: number[] }> }).plants;
    const same = Object.entries(TREE_SHAPE).every(([k, q]) => Math.abs(M[k].min[1] + M[k].ext[1] - q![0]) < 0.2 && Math.abs(Math.max(M[k].ext[0], M[k].ext[2]) / 2 - q![1]) < 0.4), crews = some.flatMap((r) => r.crews);
    check('a crew on the picture can be seen between the trees', same && crews.length >= 7 && crews.every((q) => q > 0.4) && crews.reduce((a, q) => a + q, 0) > 0.9 * crews.length, // (and the branches that are left in between give way)
      `${crews.length} pictures of crews, seen ${crews.map((q) => (q * 100).toFixed(0)).join(', ')} percent of the time`);
  }
  {
    const all = [...some, none].flatMap((r) => r.herds);
    check('animals are filmed from close by: one sees what they do', all.length >= 5 && all.every((h) => h.seen > (h.runs ? 0.4 : 0.5) && h.pixels > 24) && all.filter((h) => h.runs).length >= 5, `${all.length} pictures of herds, ${all.filter((h) => h.runs).length} of them on the run (a big herd streams through the picture), at least ${(100 * Math.min(...all.map((h) => h.seen))).toFixed(0)}% of the animals in them, ${Math.min(...all.map((h) => h.pixels)).toFixed(0)} to ${Math.max(...all.map((h) => h.pixels)).toFixed(0)} pixels tall`);
  }
  check('it moves all the time, but nothing jerks or whirls', [...some, none].every((r) => r.still < 0.5 && r.spin < 2.45 && r.dash < 5.6 && r.off === 0), `turns at most ${((Math.max(...[...some, none].map((r) => r.spin)) * 180) / Math.PI).toFixed(0)} degrees a second, stands for at most ${Math.max(...[...some, none].map((r) => r.still)).toFixed(1)} s, ${[...some, none].reduce((n, r) => n + r.off, 0)} pictures beside the thing, ${Math.max(...[...some, none].map((r) => r.dash)).toFixed(1)} picture widths a second`);
  check('no picture lasts longer than 17 seconds, and each run has several kinds', some.every((r) => r.longest < 17 && r.kinds.size >= 3) && none.shots >= 3, `${list((r) => r.shots)} pictures`);
  check('aircraft are filmed while their water falls, a water plane as well', wet.length >= 4 && wet.every((q) => q.r.kinds.has('air') && q.r.filmed >= 1) && wet.reduce((n, q) => n + q.r.filmed, 0) >= 7 && [...reels[5].r.words].some((t) => /Water plane/.test(t)) && [...reels[5].r.words].some((t) => /^Helicopter/.test(t)), wet.map((q) => `${q.id} ${q.r.filmed} of ${q.r.drops}`).join(', '));
  check('the ground gets wet when the first water has fallen on the picture, not before', wet.every((q) => q.r.wet - q.r.fell > 0.5 && q.r.wet - q.r.fell < 16), `${wet.map((q) => `${(q.r.wet - q.r.fell).toFixed(1)}`).join(', ')} seconds after it starts to fall`);
  check('a run takes about a minute, more when much happens', some.every((r) => r.length > 25 && r.length < 100), `${list((r) => r.length)} seconds`);
  check('a run without a fire is filmed, too, and says so', none.drops === 0 && none.words.has('No fire at the moment') && !none.kinds.has('fire') && none.kinds.has('herd') && [...none.words].some((t) => /elephant.*disturbed by people/.test(t)), [...none.words].filter((t) => /×/.test(t)).slice(0, 4).join('; '));
  {
    // the water, load by load: what it hits, and whether somebody who watches sees that
    const loads = reels.flatMap((q) => q.r.loads.filter((l) => l.all > 0.4)), of = (k: string) => loads.filter((l) => l.kind === k), share = (q: typeof loads, f: (l: (typeof loads)[number]) => number) => q.reduce((n, l) => n + f(l), 0) / Math.max(1e-9, q.reduce((n, l) => n + l.all, 0));
    const blind = reel('camera-gap', 'helicopters', Infinity, false).loads.filter((l) => l.all > 0.4), old = share(blind, (l) => l.hot), heli = share(of('helicopter'), (l) => l.hot), plane = share(of('water_plane'), (l) => l.hot), missed = loads.filter((l) => l.hot < 0.08 * l.all).length, watched = loads.filter((l) => l.watched);
    check('water from the air lands on flames that stand there at that moment', loads.length >= 12 && missed <= 0.1 * loads.length && heli > 0.6 && plane > 0.25 && old < 0.4, `${loads.length} loads, ${missed} beside the fire; of the helicopters' water ${(heli * 100).toFixed(0)}% falls on flames, of the plane's ${(plane * 100).toFixed(0)}%; without aiming ${(old * 100).toFixed(0)}%`);
    check('the camera stays with the water until it is down', watched.length >= 6 && watched.every((l) => l.seen > 0.9 * l.all), `${watched.length} loads on the picture, ${(share(watched, (l) => l.seen) * 100).toFixed(0)}% of their water is seen to land`);
    check('also while they aim they keep clear of each other', reels.every((q) => q.r.close > 25), `never closer than ${Math.min(...reels.map((q) => q.r.close)).toFixed(0)} m`);
  }
  // whoever takes the camera has it where it is, and nothing moves until they move it
  const left = [3, 14, 25.5, 29.5, 37].map((t) => reel('camera-gap', 'helicopters', t).left!);
  check('whoever takes hold of the camera has it where it is, whatever it looks at', left.every((q) => q.free && q.moved < 1 && q.turned < 0.02 && q.step < 3), `it moves by ${Math.max(...left.map((q) => q.moved)).toFixed(1)} m and turns by ${((Math.max(...left.map((q) => q.turned)) * 180) / Math.PI).toFixed(1)} degrees`);

  // ---- a run waits until its 3D view is there
  {
    // the clock of a run beside a view that loads: when it takes its steps. said: when a part of the view arrives; there: when all of it has
    const steps = (said: number[], there: number, until: number, pace = 420) => {
      const stage = new Stage(), out: number[] = [];
      for (let t = pace, i = 0, open = false; t < until;) {
        for (; i < said.length && said[i] <= t; i++) if (i) stage.more(said[i]); else stage.loading(said[i]);
        if (!open && said.length && t >= there) { stage.ready(); open = true; }
        const b = stage.beat(pace, t);
        if (b.step) out.push(t);
        t += b.after;
      }
      return out;
    };
    const first = steps([0, 3000, 9000, 16_000], 21_000, 30_000), always = steps([], 0, 5000), mid = steps([2500, 4000], 6000, 9000), lost = steps([0, 4000, 52_000, 55_000], Infinity, 70_000), sec = (t: number) => (t / 1000).toFixed(1);
    check('a run waits while its 3D view loads, and its first picture then gets its full time', first[0] >= 21_420 && first[0] <= 21_540, `complete after 21 s, first step after ${sec(first[0])} s`);
    check('a view that is opened during a run holds it, and then the run goes on', mid.filter((t) => t < 2500).length === 5 && !mid.some((t) => t >= 2500 && t < 6420) && mid[5] <= 6540 && mid[6] - mid[5] === 420);
    check('when the view is there, a run plays at its pace from the start', always.length === 11 && always.every((t, k) => t === 420 * (k + 1)));
    check('a connection that stalls does not hold a run for ever, nor stop it again later', lost[0] >= 49_000 && lost[0] < 49_600 && lost.slice(1).every((t, k) => t - lost[k] === 420), `last part after 4 s, first step after ${sec(lost[0])} s`);
  }

  console.log(`${failed ? 'FAILED' : 'OK'}: ${n - failed} of ${n} checks passed`);
  if (failed) process.exitCode = 1;
}
void main();
