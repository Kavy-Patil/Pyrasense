// The command centre's 3D view on the real landscape of the Nilgiris: the simulated fire with flames, smoke and burnt ground,
// crews and vehicles at their lines, cameras, herds, and the map's own layers. Everything is true to scale. It takes the same
// calls as Scene3D (scene3d.ts), which stays for study areas without a mapped landscape; open.ts chooses.
//
// It only shows what the simulation says. Flames follow the simulated arrival times; the small movements of animals, crews and
// smoke are there so that the picture lives, and nothing reads them back.
import * as THREE from 'three';
import { freeInsets, onFreeInsets, solidBoxes } from '../command/freeArea';
import { GRID } from '../config';
import { airSpots } from '../components/maps/spots';
import { airColor, airDoing, ALERT_STATE, HERD_STATE, PHASE } from '../modes/Simulation';
import { roll, trunksNear } from '../nilgiris/planting';
import { Actors } from '../nilgiris/render/actors';
import { buildPart, LINE, MOUNT, type Part } from '../nilgiris/render/aircraft';
import { Blaze } from '../nilgiris/render/blaze';
import type { Strip, Study } from '../nilgiris/render/burn';
import { picture } from '../nilgiris/render/frame';
import { Lines, type Line } from '../nilgiris/render/lines';
import { Orbit, type View } from '../nilgiris/render/orbit';
import { Pins, type Icon, type Pin } from '../nilgiris/render/pins';
import { Spray } from '../nilgiris/render/spray';
import { Things } from '../nilgiris/render/things';
import { World, type Quality } from '../nilgiris/render/world';
import { SPECIES } from '../nilgiris/species';
import { newBody } from '../nilgiris/wildlife';
import { HERDS, PARAMS } from '../sim/params';
import type { AircraftView, CameraView, Disturbance, FireAlert, Frame, HerdView, Ignition, TickWeather, UnitView } from '../sim/types';
import { shortSpecies, type SimInputs } from '../sim/world';
import { C, STATE } from '../theme';
import type { UnitKind, WildlifeAnomaly } from '../types';
import { LEAVES, onto, release, type Aimed } from './aim';
import { Film } from './film';
import { Glide, KEEPS } from './glide';
import { Flights, lakeOf, type Flight, type Look } from './flights';
import { AtWork } from './atwork';
import type { Crew } from './crew';
import { AFRAID, DRIVEN, panic, panicOf, ROOM, type Runner } from './fear';
import { along, besideLine, flock, glade, hamlets, herdWalk, landings, lookout, mismatch, parking, runOf, stray, stripOf, studyAt, trapPlace, xOf, zOf, type BuiltLine, type Flock, type Hamlet } from './place';
import type { GroundLabel, GroundLine, MapHerd, MapViewState, SpreadTimes, View3D, ViewState } from './scene3d';

export const NILGIRIS = `${import.meta.env.BASE_URL}nilgiris/`;
const QUALITY = 'pyrasense.nilgiris.quality'; // the choice made on the wildlife screen holds here too
const chosen = (): Quality | undefined => { try { const q = localStorage.getItem(QUALITY); return q === 'low' || q === 'medium' || q === 'high' ? q : undefined; } catch { return undefined; } };
const smooth = (k: number, dt: number) => 1 - Math.exp(-k * dt);
const turn = (a: number, b: number) => { const d = b - a; return d - Math.PI * 2 * Math.round(d / (Math.PI * 2)); };
const DEG = Math.PI / 180;

const MODEL: Record<UnitKind, string> = { engine: 'engine', water_tender: 'tanker', dozer: 'dozer', hand_crew: 'jeep' };
const ICON: Record<UnitKind, Icon> = { engine: 'engine', water_tender: 'tanker', dozer: 'dozer', hand_crew: 'crew' };
const SHIRTS: [number, number, number, number][] = [[1, 1, 1, 1], [0.62, 0.74, 0.95, 1], [0.98, 0.86, 0.66, 1], [0.8, 0.62, 0.58, 1]];

type U = UnitView & { label?: string; color?: string };
type H = HerdView | MapHerd;
/** x, z: on its way between two steps; px, pz: where its vehicle is drawn, beside its line or on open ground. */
interface UnitNow { v: U; x: number; z: number; tx: number; tz: number; px: number; pz: number; yaw: number; set: boolean; crew: number }
interface HerdNow { v: H; f: Flock; x: number; z: number; tx: number; tz: number; vx: number; vz: number; heading: number; set: boolean; no: number;
  /** how close they stand together; the camera is with them; they wait for it at the start of their run, and run; how frightened they are, 0 to 1 */
  tight: number; shown: boolean; holds: boolean; runs: boolean; alarm: number;
  /** they are afraid of the fire, and how fast they run then */
  scared: boolean; pace: number; spin: number }
/** What the picture remembers of an aircraft: its height above the sea, smoothed, and the swing of its bucket. */
interface Hover { y: number; sx: number; sz: number; px: number; pz: number; poured: number }
interface Trap { x: number; z: number; yaw: number; post: boolean; y: number }

export class Landscape implements View3D {
  onCompass: ((deg: number) => void) | null = null;
  onClock: ((label: string) => void) | null = null;
  onContextLost: (() => void) | null = null;
  onCell: ((row: number, col: number) => void) | null = null;
  onFilm: ((on: boolean) => void) | null = null;
  onBeat: ((ms: number | null) => void) | null = null;
  onCaption: ((text: string) => void) | null = null;

  private world: World; private orbit!: Orbit; private actors!: Actors; private blaze!: Blaze; private things!: Things; private lines!: Lines; private spray!: Spray; private work!: AtWork; private pins: Pins;
  private canvas: HTMLCanvasElement; private flat: HTMLCanvasElement; private study: Study;
  private raf = 0; private last = 0; private real = 0; private gone = false; private touched = false; private cut = true;
  private watch: ResizeObserver; private offFree: () => void; private off: (() => void)[] = [];
  private still = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  private aim = new THREE.Vector2(0.5, 0.5); private room = new THREE.Vector2(1, 1);

  // what is shown
  private live = false;
  private spread: SpreadTimes | null = null;
  /** minute on the picture, the one the simulation is at, and how fast the first follows */
  private glide = new Glide();
  private utc = 0; private lit = NaN; private label = '';
  private weather: TickWeather | null = null;
  private units = new Map<string, UnitNow>(); private herds = new Map<string, HerdNow>(); private glades = new Map<string, { x: number; z: number }>(); private showHerds = true;
  private cameras: CameraView[] = []; private alerts: FireAlert[] = []; private anomalies: WildlifeAnomaly[] = [];
  private starts: Ignition[] = []; private people: Disturbance[] = [];
  private words: GroundLabel[] = []; private drawnLines: GroundLine[] = []; private linesKey = ''; private overlayKey = '-';
  private cell: [number, number] | null = null; private picking = false;
  private herdAt = -1; private herdNo = 0; private fireAt = -1; private airAt = -1; private looks = 0;
  private flights = new Flights(); private aims = new Map<string, Aimed>(); private flared = new Map<string, { f?: Flight; x: number; z: number; r: number; k: number }>(); private aircraft: readonly AircraftView[] = []; private hover = new Map<string, Hover>(); private shores: { x: number; z: number }[] | null = null;
  /** the aircraft of this picture: where they are over the land */
  private sky: { f: Flight; h: Hover; x: number; y: number; z: number; ground: number; vx: number; vz: number }[] = [];
  // the film camera: is it at work, who directs it, and what it has been told
  private filming = false; private director = new Film(); private fresh = true; private touchedFire = false; private over = false; private said = ''; private beat = 0;
  private ignitions: Ignition[] = []; private frame: Frame | null = null; private startUtc = '';
  /** ground that water has put out: cell, place and minute, the first one first; which cells these are, and how much of them the ground shows */
  private wet: { k: number; x: number; z: number; at: number }[] = []; private wetOf = ''; private wetKey = '';
  // places that never change are worked out once
  private spots = new Map<string, { x: number; z: number }>(); private traps = new Map<string, Trap>(); private villages: Hamlet[] = [];
  private posts: { x: number; z: number }[] = []; private rest: { x: number; z: number; yaw: number }[] = [];
  readonly terrain: SimInputs['terrain'];
  /** ground without trees: fire lines and places where something stands */
  private bare: Strip[] = [];
  private body = newBody(); private v = new THREE.Vector3(); private m = new THREE.Matrix4();

  private constructor(private host: HTMLElement, private inputs: SimInputs) {
    this.terrain = inputs.terrain;
    this.study = studyAt(GRID.center, GRID.rows, GRID.cols, GRID.cellMeters);
    // canvases are made here: one whose graphics context was released cannot be used a second time
    this.canvas = document.createElement('canvas'); this.flat = document.createElement('canvas');
    this.canvas.className = 'absolute inset-0 h-full w-full touch-none outline-none'; this.flat.className = 'absolute inset-0 h-full w-full pointer-events-none';
    this.canvas.tabIndex = 0; this.canvas.setAttribute('role', 'application'); this.flat.setAttribute('aria-hidden', 'true');
    this.canvas.setAttribute('aria-label', 'The study area in 3D. Arrow keys move, Q and E turn, plus and minus zoom.');
    host.append(this.canvas, this.flat);
    this.pins = new Pins(this.flat);
    this.watch = new ResizeObserver(() => this.fit());
    this.offFree = onFreeInsets(() => this.fit());
    try { this.world = new World(this.canvas, { base: NILGIRIS, quality: chosen(), fire: this.study, onLost: () => { cancelAnimationFrame(this.raf); this.onContextLost?.(); } }); } catch (e) { this.leave(); throw e; }
    this.world.frame.clear = 0.75;
  }

  /** Loads the landscape and starts drawing. Rejects when files are missing or the simulation's terrain lies elsewhere. */
  static async open(host: HTMLElement, inputs: SimInputs, progress: (done: number) => void, wanted: () => boolean): Promise<Landscape> {
    const l = new Landscape(host, inputs);
    try { await l.load(progress, wanted); return l; } catch (e) { l.dispose(); throw e; }
  }

  private async load(progress: (done: number) => void, wanted: () => boolean) {
    const w = this.world;
    await Promise.all([w.load((k) => progress(k * 0.93)), picture(`${NILGIRIS}faces.webp`, { mip: false }).then((t) => this.pins.setFaces(t.image as ImageBitmap), () => {}), document.fonts?.ready]);
    if (!wanted() || this.gone || w.lost) throw new Error('closed');
    const R = w.region, S = this.study, cols = S.cols, height = new Map(this.inputs.terrain.map((t) => [t.row * cols + t.col, t.elevation_m]));
    const off = mismatch(R, S, (r, c) => height.get(r * cols + c) ?? NaN);
    if (!(off < 25)) throw new Error(`the simulation's terrain is not this landscape (heights differ by ${off.toFixed(0)} m)`);
    this.actors = new Actors(w.frame, w.herd, R, w.flora);
    this.actors.still = this.still;
    this.things = new Things(w.frame, { base: NILGIRIS, fire: true });
    this.things.shape('post', new THREE.CylinderGeometry(0.05, 0.06, 1.15, 10).translate(0, 0.5, 0), [0.17, 0.115, 0.07]);
    this.blaze = new Blaze(w.frame, R, w.burn!, w.terrain.shared, { base: NILGIRIS, puffs: w.quality === 'low' ? 500 : w.quality === 'medium' ? 1000 : 1600 });
    this.lines = new Lines(w.frame, R);
    this.spray = new Spray(w.frame);
    for (const p of ['heli', 'rotor', 'tailrotor', 'bucket', 'boat', 'prop'] as Part[]) this.things.shape(p, buildPart(p), null);
    this.work = new AtWork(this.things, this.spray, R, this.flamesBy); this.work.still = this.still;
    this.flights.still = this.still; this.flights.aim = this.aimAt; this.spray.onLand = this.lands;
    this.actors.puff = (x, y, z, vx, vy, vz, size, floor, much) => this.spray.add('dust', x, y, z, vx, vy, vz, size, 0.9 + Math.random() * 1.1, floor, much);
    this.world.burn!.flames.shows = (x, z) => 1 - 0.45 * R.cover(x + S.x, z + S.z);
    await this.blaze.load(w.r);
    if (!wanted() || this.gone || w.lost) throw new Error('closed');
    w.scene.add(this.blaze.scene, this.things.scene, this.lines.scene, this.spray.scene); w.casters.add(this.things.casters);
    this.furnish();
    this.orbit = new Orbit(this.canvas, (x, z) => R.height(x, z), { x: S.x + (S.cols * S.cell) / 2, z: S.z + (S.rows * S.cell) / 2, dist: 9000, yaw: 0.25, pitch: 0.72 });
    const o = this.orbit;
    o.still = this.still; o.fov = w.cam.fov; o.far = 17000; this.roam(false);
    o.ray = (x, y, out) => w.ray(x, y, out);
    o.onGrab = () => { this.touched = true; this.stopFilm(); };
    o.onTap = (x, y, touch) => {
      const p = this.picking ? null : this.pins.hit(x, y, touch ? 12 : 4);
      if (p) { this.touched = true; this.stopFilm(); o.fly({ x: p.x, z: p.z, dist: p.stop ?? 700, pitch: 0.42 }); return; }
      const g = o.cast(x / this.canvas.clientWidth, y / this.canvas.clientHeight), row = g ? Math.floor((g.z - S.z) / S.cell) : -1, col = g ? Math.floor((g.x - S.x) / S.cell) : -1;
      if (row >= 0 && col >= 0 && row < S.rows && col < S.cols) this.onCell?.(row, col);
    };
    const over = (e: PointerEvent) => { const b = this.canvas.getBoundingClientRect(); this.canvas.style.cursor = this.picking ? 'crosshair' : !e.buttons && this.pins.hit(e.clientX - b.left, e.clientY - b.top) ? 'pointer' : ''; };
    this.canvas.addEventListener('pointermove', over); this.off.push(() => this.canvas.removeEventListener('pointermove', over));
    this.watch.observe(this.host);
    this.fit();
    if (import.meta.env.DEV) Object.assign(window, { __pyra3d: this });
    progress(1);
    this.last = performance.now();
    this.raf = requestAnimationFrame(this.loop);
  }

  /** Takes the picture off the page but keeps the landscape, so that the next 3D page can have it at once. */
  detach() {
    cancelAnimationFrame(this.raf);
    this.watch.disconnect();
    this.canvas.remove(); this.flat.remove();
    this.onCompass = this.onClock = this.onContextLost = this.onCell = this.onFilm = this.onBeat = this.onCaption = null;
    this.film(false);
  }
  /** Puts it into another page. The camera stays where it was. */
  attach(host: HTMLElement, inputs: SimInputs) {
    this.host = host; this.inputs = inputs;
    host.append(this.canvas, this.flat);
    this.watch.observe(host);
    this.label = ''; this.linesKey = ''; this.spread = null; this.units.clear(); this.herds.clear();
    this.fit();
    this.last = performance.now();
    this.raf = requestAnimationFrame(this.loop);
    if (import.meta.env.DEV) Object.assign(window, { __pyra3d: this });
  }
  /** Can still be used. */
  get alive() { return !this.gone && !this.world.lost; }

  /** Things of the study area that stay where they are: houses, the rest house, camera masts, camera traps. */
  private furnish() {
    const R = this.world.region, S = this.study;
    for (const a of this.inputs.assets) {
      if (!a.cells.length) continue;
      const row = a.cells.reduce((s, c) => s + c[0], 0) / a.cells.length, col = a.cells.reduce((s, c) => s + c[1], 0) / a.cells.length;
      if (a.kind === 'settlement') this.villages.push(...hamlets(R, S, a.cells, Math.min(5, Math.ceil(a.cells.length / 4))));
      else if (a.kind === 'infrastructure') this.rest.push({ ...parking(R, xOf(S, col), zOf(S, row), 8, 60), yaw: 0.6 });
    }
    for (const d of this.inputs.devices) {
      const x = xOf(S, d.col), z = zOf(S, d.row);
      if (d.kind === 'thermal_camera') { const p = parking(R, x, z, 4, 30); this.posts.push(p); this.traps.set(d.id, { ...p, yaw: roll(d.row, d.col, 402) * 6.28, post: false, y: R.base(p.x, p.z).y }); } else if (d.kind === 'camera_trap') { const t = trapPlace(R, x, z); this.traps.set(d.id, { ...t, y: R.height(t.x, t.z) }); }
    }
  }

  // ---------------------------------------------------------------- what the command centre says

  update(s: ViewState) {
    const f = s.frame, first = !this.live;
    this.live = true;
    if (first) { this.world.burn!.setData(null); this.overlayKey = '-'; this.wetKey = ''; }
    if (!f || f.t_min < this.glide.goal) { this.director = new Film(); this.fresh = true; this.touchedFire = false; }
    this.over = !!s.over; this.ignitions = s.ignitions; this.frame = f; this.startUtc = new Date(Date.parse(s.utc) - (f?.t_min ?? 0) * 60_000).toISOString();
    this.follow(s.spread ?? null, Date.parse(s.utc));
    this.aircraft = f?.aircraft ?? [];
    this.flights.set(this.aircraft, f?.t_min ?? 0, performance.now() / 1000);
    this.soak(s.spread?.wet ?? null, f?.t_min ?? 0);
    this.weather = f?.weather ?? null;
    this.setUnits(f?.units ?? []);
    // until a run starts the herds graze at home
    this.setHerds(f ? f.herds : (this.inputs.herds?.length ? this.inputs.herds : HERDS).map((d): HerdView => ({ id: d.id, species: d.species, group_size: d.group_size, row: d.home[0], col: d.home[1], heading_deg: 0, speed_m_s: 0, state: 'normal' })));
    this.showHerds = s.showTruth;
    this.cameras = f?.cameras ?? this.inputs.devices.map((d) => ({ id: d.id, kind: d.kind, row: d.row, col: d.col, status: d.status, sampling: d.sampling, saw: null }));
    this.alerts = f?.alerts ?? []; this.anomalies = f?.anomalies ?? [];
    const t = f?.t_min ?? null;
    this.starts = s.showTruth && t !== null ? s.ignitions.filter((g) => t >= g.at_min) : [];
    this.people = s.showTruth && t !== null ? s.disturbances.filter((d) => d.kind === 'human' && t >= d.at_min && t < d.at_min + d.duration_min) : [];
    this.words = []; this.drawnLines = []; this.linesKey = 'live';
  }

  showMap(s: MapViewState) {
    this.film(false);
    this.live = false; this.aircraft = []; this.flights.set([], 0, 0); this.wet = []; this.wetOf = ''; this.wetKey = ''; this.world.burn!.forget();
    if (s.overlayKey !== this.overlayKey) { this.overlayKey = s.overlayKey; this.world.burn!.setData(s.overlay); }
    this.follow(s.spread ?? null, Date.parse(s.utc));
    this.weather = s.weather;
    this.setUnits(s.units); this.setHerds(s.herds); this.showHerds = true;
    this.cameras = s.cameras ?? []; this.alerts = []; this.anomalies = s.anomalies; this.starts = []; this.people = [];
    this.words = s.labels; this.drawnLines = s.lines; this.linesKey = s.linesKey;
  }

  setLabels(v: boolean) { this.pins.labels = v; }
  /** Marks a cell on the ground. */
  mark(cell: [number, number] | null, picking: boolean) { this.cell = cell; this.picking = picking; }
  /** Flies to a cell. reach: cells across that should be in the picture; a narrow picture needs more distance. */
  goTo(row: number, col: number, reach = 2.2) {
    this.stopFilm(); this.touched = true; this.roam(false);
    this.orbit.fly({ x: xOf(this.study, col), z: zOf(this.study, row), dist: Math.min(9000, (reach * this.study.cell * 1.8 + 220) * Math.max(1, 0.9 / (this.world.cam.aspect * this.room.x))), pitch: 0.5 });
  }

  /** Takes over which ground water has put out, and when: there it steams for some time. */
  private soak(out: ArrayLike<number> | null, minute: number) {
    const S = this.study;
    this.wet = [];
    if (out) for (let k = 0; k < out.length; k++) if (out[k] <= minute) this.wet.push({ k, x: xOf(S, k % S.cols), z: zOf(S, Math.floor(k / S.cols)), at: out[k] });
    this.wet.sort((a, b) => a.at - b.at);
    const of = this.wet.map((w) => w.k).join();
    if (of !== this.wetOf) { this.wetOf = of; this.wetKey = ''; }
  }
  /** Tints that ground as the clock of the picture gets there, within three minutes of the run. */
  private tint() {
    const S = this.study, much = (at: number) => Math.round(8 * Math.min(1, Math.max(0, (this.glide.shown - at) / 3)));
    let all = 0;
    for (const w of this.wet) all += much(w.at);
    if (`${all}` === this.wetKey) return;
    this.wetKey = `${all}`;
    if (!all) { this.world.burn!.setData(null); return; }
    const d = new Float32Array(S.rows * S.cols * 4);
    for (const w of this.wet) d[w.k * 4 + 3] = much(w.at) / 8;
    this.world.burn!.setData(d, true);
  }

  /** Takes over the fire. While the simulation plays, the picture glides from step to step instead of jumping. */
  private follow(s: SpreadTimes | null, utc: number) {
    const now = performance.now() / 1000, B = this.world.burn!, G = this.glide, before = G.goal, had = this.spread;
    this.spread = s; this.utc = utc;
    const minute = s?.minute ?? 0, leaps = !s || !had || minute < before || minute - before > 25;
    // what water puts out goes out under it, not a moment before: until it is down the picture keeps the fire it has
    if (leaps || !this.flights.pours) { B.setFire(s ? s.arrival : null, s ? s.stay : []); this.later = null; } else this.later = { s: s!, since: this.later?.since ?? this.real };
    if (leaps) {
      if (!s || !had || minute < before - 0.01 || minute - before > 90) { this.blaze.clear(); this.spray.clear(); this.hover.clear(); B.forget(); }
      G.jump(minute);
    } else if (minute > before) {
      G.follow(minute, now);
    }
    if (minute !== before || !had) G.mark(now);
  }

  /** A step of the fire that waits for falling water, and since when. */
  private later: { s: SpreadTimes; since: number } | null = null;
  private setUnits(list: U[]) {
    const seen = new Set<string>(), S = this.study;
    for (const v of list) {
      if (v.phase === 'unavailable' && !v.failed) continue; // a failed unit stays where it broke down
      seen.add(v.id);
      let u = this.units.get(v.id);
      if (!u) { const row = this.inputs.units.find((x) => x.id === v.id), n = /(\d+)/.exec(row?.capacity ?? ''); u = { v, x: 0, z: 0, tx: 0, tz: 0, px: 0, pz: 0, yaw: roll(v.id.length, v.id.charCodeAt(0), 403) * 6, set: false, crew: v.kind === 'hand_crew' ? Math.min(12, Math.max(4, +(n?.[1] ?? 8))) : 3 }; this.units.set(v.id, u); }
      u.v = v; u.tx = xOf(S, v.col); u.tz = zOf(S, v.row);
      if (!u.set || Math.hypot(u.tx - u.x, u.tz - u.z) > 3500) { u.x = u.px = u.tx; u.z = u.pz = u.tz; u.set = true; }
    }
    for (const id of this.units.keys()) if (!seen.has(id)) this.units.delete(id);
  }
  /** The open ground on which a herd of this cell is shown. */
  private clearing(row: number, col: number): { x: number; z: number } {
    const key = `${row.toFixed(1)},${col.toFixed(1)}`;
    let p = this.glades.get(key);
    if (!p) { if (this.glades.size > 600) this.glades.clear(); this.glades.set(key, (p = glade(this.world.region, xOf(this.study, col), zOf(this.study, row)))); }
    return p;
  }
  private setHerds(list: H[]) {
    const seen = new Set<string>();
    for (const v of list) {
      seen.add(v.id);
      let h = this.herds.get(v.id);
      if (!h || h.v.species !== v.species || h.f.animals.length !== Math.max(1, Math.round(v.group_size))) { h = { v, f: flock(v.id, v.species, v.group_size), x: 0, z: 0, tx: 0, tz: 0, vx: 0, vz: 0, heading: 0, set: false, no: this.herdNo++, tight: 1, shown: false, holds: false, runs: false, alarm: 0, scared: false, pace: 0, spin: 0 }; this.herds.set(v.id, h); }
      h.v = v; { const p = this.clearing(v.row, v.col); h.tx = p.x; h.tz = p.z; }
      if (!h.set || (Math.hypot(h.tx - h.x, h.tz - h.z) > 1500 && !this.watches(v.id) && !(h.scared && this.orbit && Math.hypot(h.x - this.orbit.eye.x, h.z - this.orbit.eye.z) < 160))) { h.x = h.tx; h.z = h.tz; h.vx = h.vz = 0; h.heading = (v.heading_deg - 90) * DEG; h.set = true; }
    }
    for (const id of this.herds.keys()) if (!seen.has(id)) this.herds.delete(id);
  }

  // ---------------------------------------------------------------- camera moves

  /** The whole study area in the space that no panel covers. */
  private overview(pitch: number, yaw: number): View {
    const S = this.study, w = S.cols * S.cell, h = S.rows * S.cell, t = 2 * Math.tan((this.world.cam.fov * DEG) / 2), a = this.world.cam.aspect;
    const dist = Math.min(42000, Math.max((w * (pitch > 1 ? 1.06 : 1.22)) / (t * a * this.room.x), (h * (pitch > 1 ? 1.06 : 0.98)) / (t * this.room.y)));
    return { x: S.x + w / 2, z: S.z + h / 2 + (pitch > 1 ? 0 : h * 0.03), dist, yaw, pitch };
  }
  resetView(animate = true) {
    this.stopFilm();
    const v = this.overview(0.72, 0.25), o = this.orbit;
    this.touched = false; this.roam(false);
    if (animate) o.fly(v); else { o.now = { ...v }; o.want = { ...v }; this.cut = true; }
  }
  topView() { this.stopFilm(); this.touched = true; this.orbit.fly(this.overview(1.5, 0)); }
  focusFire(): boolean {
    this.stopFilm();
    const fires = this.blaze.fires();
    // every click goes to the next fire
    let at: { x: number; z: number; reach: number } | null = fires.length ? fires[++this.fireAt % fires.length] : null;
    if (!at) { const busy = [...this.units.values()].filter((u) => u.v.phase !== 'standby' && u.v.phase !== 'cooldown'); if (busy.length) at = { x: busy.reduce((s, u) => s + u.x, 0) / busy.length, z: busy.reduce((s, u) => s + u.z, 0) / busy.length, reach: 200 }; }
    if (!at) return false;
    const wind = this.blows();
    this.touched = true; this.roam(false);
    // from upwind, so that the smoke drifts away from the camera
    this.orbit.fly({ x: at.x, z: at.z, dist: Math.min(2600, Math.max(340, at.reach * 1.8 + 220)), pitch: 0.34, ...(Math.hypot(wind.x, wind.z) > 0.3 ? { yaw: Math.atan2(wind.x, -wind.z) + 0.35 } : {}) });
    return true;
  }
  nextHerd(): string | null {
    const all = [...this.herds.values()];
    if (!all.length || !this.showHerds) return null;
    this.stopFilm();
    this.herdAt = (this.herdAt + 1) % all.length;
    const h = all[this.herdAt], sun = this.world.frame.u.uSun.value as THREE.Vector3;
    this.touched = true; this.roam(false);
    this.orbit.fly({ x: h.x, z: h.z, dist: 9 + h.f.sp.spread * 1.7, pitch: h.scared ? 0.4 : 0.17, yaw: Math.atan2(-sun.x, sun.z) + 0.75 });
    this.chased = h.v.id;
    this.orbit.along = () => { const q = this.herds.get(h.v.id); return q ? { x: q.x, z: q.z } : null; }; // (a herd that is afraid runs off)
    return `${h.v.id}, ${h.v.species}`;
  }

  /** far: the camera may leave the study area, for the reservoirs. */
  private roam(far: boolean) {
    const S = this.study, edge = 900;
    this.orbit.bounds = far ? [-45200, -29900, 45200, 29900] : [S.x - edge, S.z - edge, S.x + S.cols * S.cell + edge, S.z + S.rows * S.cell + edge];
  }
  nextAircraft(): string | null {
    const all = airSpots(this.aircraft, airDoing);
    if (!all.length) return null;
    this.stopFilm();
    const a = all[(this.airAt = (this.airAt + 1) % all.length)], S = this.study, x = xOf(S, a.col), z = zOf(S, a.row), v = this.aircraft.find((q) => q.id === a.id)!, wind = this.blows();
    this.touched = true;
    if (!v.target && v.phase !== 'watching') {
      // it waits at its reservoir: seen from over the water, where no tree is in the way
      const s = this.shore(v), W = this.world.region, e = 24, dx = W.shoreAt(s.x + e, s.z) - W.shoreAt(s.x - e, s.z), dz = W.shoreAt(s.x, s.z + e) - W.shoreAt(s.x, s.z - e);
      this.roam(true);
      this.orbit.fly({ x: s.x, z: s.z, dist: v.kind === 'helicopter' ? 75 : 130, pitch: 0.16, ...(v.kind === 'helicopter' ? { yaw: Math.atan2(-dx, dz) } : {}) });
      return a.text;
    }
    // across the way it comes in, from the side the smoke drifts away from
    const L = this.onLand(lakeOf(v.kind)), dx = x - L.x, dz = z - L.z, d = Math.hypot(dx, dz) || 1, side = (-dz * wind.x + dx * wind.z) / d >= 0 ? 1 : -1;
    const at = this.flights.bring(a.id), p = at ? this.onLand(at) : { x, z }, yaw = Math.atan2((-dz / d) * side, -(dx / d) * side);
    this.roam(false);
    // it aims a little beyond the place, so that what hangs in the air before it stands in the middle of the picture
    this.orbit.fly({ x: p.x + Math.sin(yaw) * 95, z: p.z - Math.cos(yaw) * 95, dist: 330, pitch: 0.34, yaw });
    return a.text;
  }

  /** The film camera: on, it goes to the fire by itself and films the run (film.ts). Off, the camera stays where it is. */
  film(on: boolean) {
    if (on === this.filming) return;
    this.filming = on;
    if (on) { this.touched = true; this.fresh = true; this.roam(true); this.said = ''; this.beat = 0; } else { this.orbit?.release(); this.roam(false); this.onBeat?.(null); this.onCaption?.(''); }
  }
  /** Somebody else takes the camera: a hand on the map, or a button that goes somewhere. */
  private stopFilm() { if (!this.filming) return; this.film(false); this.onFilm?.(false); }
  /** Tells the director what there is, and gives the camera to it. */
  private direct(dt: number) {
    const o = this.orbit, S = this.study, D = this.director, sp = this.spread;
    if (!sp || !this.frame) return;
    const scene = D.see({
      frame: this.frame, minute: this.glide.shown, over: this.over, truth: this.showHerds, ignitions: this.ignitions, startUtc: this.startUtc,
      arrival: sp.arrival, stay: sp.stay, wet: sp.wet, rows: S.rows, cols: S.cols, cell: S.cell, at: (row, col) => ({ x: xOf(S, col), z: zOf(S, row) }),
      moved: (id) => { const u = this.units.get(id); if (u) return this.work.focus(id) ?? { x: u.px, z: u.pz }; const h = this.herds.get(id); return h && { x: h.x, z: h.z, ...(h.scared ? { yaw: h.heading } : {}) }; }, from: (x, z, dist, half, want, turn) => lookout(this.world.region, this.bare, x, z, dist, half, want, turn), spread: (id) => this.herds.get(id)?.f.sp.spread ?? 20, ready: (id) => !!this.herds.get(id)?.f.animals.every((a) => this.world.herd.model(a.look.id)), tall: (id) => { const a = this.herds.get(id)?.f.animals[0]; return a ? (this.world.herd.model(a.look.id)?.h ?? 1) * a.size : 1; }, open: (x, z) => trunksNear(this.world.region, x, z, 26).length < 9,
      sky: this.sky.map((q) => { const h = this.aims.get(q.f.v.id); return h ? { ...q, mark: { x: h.x + S.x, z: h.z + S.z } } : q; }), pace: this.flights.speed, late: this.wet.length > 0 && this.flights.until(this.wet[0].at) < this.glide.goal, pours: this.flights.pours, behind: this.glide.behind, wide: Math.min(2.1, Math.max(1, 0.74 / this.room.y, 0.86 / (this.world.cam.aspect * this.room.x))), ground: (x, z) => this.world.region.height(x, z),
    });
    if (this.still) {
      // without movement: one look at the fire, and the rest is up to the viewer
      if (scene.fires.length && !this.touchedFire) { this.touchedFire = true; this.focusFire(); }
      return;
    }
    const cut = D.step(dt, scene);
    if (cut || this.fresh) { o.guide = () => D.view; o.fly(D.view, D.travel(o.now)); this.fresh = false; }
    if (D.calls) this.flights.bring(D.calls);
    if (D.beat !== this.beat) this.onBeat?.(this.beat = D.beat);
    if (D.caption !== this.said) this.onCaption?.(this.said = D.caption);
  }

  private fit() {
    const W = this.host.clientWidth, H = this.host.clientHeight;
    if (W < 2 || H < 2) return;
    const d = window.devicePixelRatio || 1, i = freeInsets();
    this.world.size(W, H, d); this.pins.size(W, H, d);
    const l = Math.min(i.left, W * 0.8), r = Math.min(i.right, W * 0.8), t = Math.min(i.top, H * 0.8), b = Math.min(i.bottom, H * 0.8), fw = Math.max(W * 0.2, W - l - r), fh = Math.max(H * 0.2, H - t - b);
    this.aim.set((l + fw / 2) / W, (t + fh / 2) / H); this.room.set(fw / W, fh / H);
    this.pins.keep = [l, t, W - r, H - b];
    if (this.orbit) this.orbit.far = Math.max(17000, this.overview(0.72, 0.25).dist * 1.1);
    if (this.orbit && !this.touched) this.resetView(this.orbit.flying);
  }

  // ---------------------------------------------------------------- drawing

  private loop = (now: number) => {
    this.raf = requestAnimationFrame(this.loop);
    const ms = now - this.last;
    if (ms < 9.5) return; // about 80 pictures a second are enough
    this.last = now;
    if (document.hidden) return;
    this.world.adapt(ms);
    this.step(Math.min(ms / 1000, 0.1));
  };

  /** Wind as an arrow, metres per second to the east and south. */
  private blows() { const w = this.weather, a = ((w?.wind_from_deg ?? 60) + 180) * DEG, v = w?.wind_speed_m_s ?? 1.5; return { x: Math.sin(a) * v, z: -Math.cos(a) * v }; }

  /** Works out and draws one picture. */
  step(dt: number) {
    const w = this.world, o = this.orbit;
    if (!w.ready || w.lost || !o || this.gone) return;
    this.real += dt;
    w.frame.u.uTime.value = this.real % 3600;
    const G = this.glide;
    G.step(dt, performance.now() / 1000, this.waits(), this.flights.pours);
    if (this.live) this.tint();
    const lapse = G.pace, B = w.burn!, wind = this.blows(), speed = Math.hypot(wind.x, wind.z);
    if (this.later && (!this.flights.pours || this.real - this.later.since > KEEPS)) { B.setFire(this.later.s.arrival, this.later.s.stay); this.later = null; }
    B.now = G.shown;
    B.dry(dt);
    this.daylight();
    this.soar(dt);
    if (this.filming && this.live) this.direct(dt);
    (w.flora.wind.value as THREE.Vector4).set(speed > 0.05 ? wind.x / speed : 1, speed > 0.05 ? wind.z / speed : 0, this.still ? 0.2 : Math.min(2.2, 0.35 + speed * 0.19), this.real);
    o.update(dt);
    w.mid.lerp(this.aim, this.cut || this.still ? 1 : smooth(7, dt));
    const near = o.now.dist;
    w.look(o.eye, o.yaw, o.pitch, near < 500 ? near : Infinity);
    this.uncover(dt);
    const H = this.host.clientHeight || 1, W = this.host.clientWidth || 1, focal = w.height / (2 * Math.tan((w.cam.fov * DEG) / 2));
    const pins: Pin[] = [], strips: Strip[] = [];
    this.fixed(pins);
    this.things.begin(w.cam, focal);
    this.vehicles(dt, pins, strips);
    this.gear();
    this.air(dt, pins);
    this.things.end();
    this.animals(dt, focal, pins);
    w.flora.guests = [...w.flora.guests, ...this.things.guests];
    B.setStrips(this.bare = strips);
    this.blaze.through = this.filming && this.director.now === 'air' ? this.director.view : null;
    this.blaze.update(w.cam, dt, this.real, wind, lapse, this.still);
    this.spray.update(dt, wind, this.flights.speed);
    this.drape();
    this.lines.update(W, H, near, w.cam.fov, w.frame.night);
    const f = this.v.subVectors(o.focus, o.eye), d = f.length();
    if (d > 60) f.multiplyScalar(60 / d);
    w.draw(f, Math.min(70, Math.max(9, d * 0.95)), dt, o.flying ? 7 : 4, 1 + w.frame.night * (0.3 + (this.filming && this.director.now === 'herd' ? 2.4 * this.open : 0))); // (at night the film camera is given more light for animals)
    this.label2(W, H, this.filming ? [] : pins, dt); // the film shows the land without markers; its caption says what is on the picture
    this.onCompass?.(o.yaw / DEG);
    this.cut = false;
  }

  /** Sun and sky follow the simulated clock (India Standard Time). Map pages keep daylight, or their data could not be read at night. */
  private daylight() {
    const w = this.world, ms = this.utc - this.glide.behind * 60_000 + 330 * 60_000, t = new Date(ms), hour = t.getUTCHours() + t.getUTCMinutes() / 60 + t.getUTCSeconds() / 3600;
    const el = Math.sin(Math.PI * ((hour - 6.2) / 12.4)), day = THREE.MathUtils.smoothstep(el, -0.12, 0.22), show = this.live || day > 0.75 ? hour : 9.6;
    const at = Math.floor(ms / 86_400_000) * 24 + show;
    if (!(Math.abs(at - this.lit) < 0.012)) {
      const jan = Date.UTC(t.getUTCFullYear(), 0, 1);
      w.frame.setTime(Math.floor((ms - jan) / 86_400_000) + 1, show);
      if (!(Math.abs(at - this.lit) < 0.6)) w.wake();
      this.lit = at;
    }
    const s = `${String(t.getUTCHours()).padStart(2, '0')}:${String(t.getUTCMinutes()).padStart(2, '0')} IST, ${day > 0.5 ? 'day' : day > 0.05 ? 'twilight' : 'night'}`;
    if (s !== this.label) { this.label = s; this.onClock?.(s); }
  }

  private spot(key: string, x: number, z: number, r: number) { let p = this.spots.get(key); if (!p) { p = parking(this.world.region, x, z, r); if (this.spots.size > 400) this.spots.clear(); this.spots.set(key, p); } return p; }
  private put(id: string, x: number, z: number, yaw: number, o: { flat?: boolean; lean?: number; up?: number; tint?: [number, number, number, number]; scale?: number } = {}) {
    const R = this.world.region, y = R.height(x, z) + (o.up ?? 0), g = o.flat ? R.base(x, z) : null;
    this.things.put(id, x, y, z, yaw, { ...(g ? { slope: { dx: g.dx, dz: g.dz } } : {}), lean: o.lean, tint: o.tint, scale: o.scale });
  }

  private vehicles(dt: number, pins: Pin[], strips: Strip[]) {
    const S = this.study, R = this.world.region, B = this.world.burn!, lines = this.spread?.lines ?? [], here = new Map<string, number>();
    this.work.on = this.filming && this.director.now === 'crew' ? this.director.subject : ''; this.work.begin(this.real, dt, this.orbit!.eye, this.blows()); this.work.keep(new Set(this.units.keys()));
    // the ground of the fire lines first: there is room for 48 cleared places
    for (const l of lines) if (l.half >= 0) strips.push(stripOf(S, l));
    for (const u of this.units.values()) {
      const v = u.v, k = smooth(2.5, dt), nx = u.x + (u.tx - u.x) * k, nz = u.z + (u.tz - u.z) * k, dx = nx - u.x, dz = nz - u.z, moving = Math.hypot(dx, dz) > 0.25 * dt || v.phase === 'en_route';
      u.x = nx; u.z = nz;
      const line = moving ? undefined : this.lineOf(v, lines), want = moving ? (Math.hypot(dx, dz) > 0.02 * dt ? Math.atan2(dz, dx) : v.target ? Math.atan2(zOf(S, v.target[0]) - u.z, xOf(S, v.target[1]) - u.x) : u.yaw) : u.yaw;
      u.yaw += turn(u.yaw, want) * smooth(4, dt);
      let x = u.x, z = u.z;
      const busy = v.phase === 'building_line' && !v.failed; let yaw = u.yaw, at: Crew['line'];
      if (!moving) {
        const cell = `${Math.round(v.row)},${Math.round(v.col)}`, n = here.get(cell) ?? 0;
        here.set(cell, n + 1);
        if (line) {
          const [e, s] = along(line.axis_deg), tx = xOf(S, line.target[1]), tz = zOf(S, line.target[0]);
          // vehicles wait on the side the fire reaches last
          const late = (q: number) => { const a = B.age(tx - s * q, tz + e * q); return a === null ? 1e6 : -a; }, side = late(70) >= late(-70) ? 1 : -1;
          const p = besideLine(S, line, n, side);
          x = p.x; z = p.z; yaw = p.yaw; at = { x: tx, z: tz, e, s, half: line.half * S.cell, side };
        } else {
          const a = n * 2.4, p = this.spot(`${cell}:${n}`, u.x + (n ? Math.cos(a) * 17 * Math.sqrt(n) : 0), u.z + (n ? Math.sin(a) * 17 * Math.sqrt(n) : 0), 6.5);
          x = p.x; z = p.z;
        }
      }
      const w = this.work.unit({ id: v.id, kind: v.kind, crew: v.failed ? 0 : u.crew, does: moving ? 'drives' : at ? (busy ? 'builds' : 'holds') : 'waits', x, z, yaw, line: v.failed ? undefined : at, model: MODEL[v.kind], active: !v.failed && v.phase !== 'standby' && v.phase !== 'cooldown' });
      // (cleared is the ground where it stands on the picture, which can be the place before the one the simulation names)
      if (!moving && strips.length < 44) strips.push({ ax: w.at.x, az: w.at.z, bx: w.at.x, bz: w.at.z, wide: v.kind === 'hand_crew' ? 6 : 7.5 });
      ({ x, z } = w);
      u.px = x; u.pz = z;
      const ph = PHASE[v.phase], y = R.base(x, z).y;
      pins.push({ key: `u${v.id}`, x, y: y + 3.4, z, icon: ICON[v.kind], colour: v.color ?? (v.failed ? C.red : ph.color), text: v.label ?? (v.failed ? `${v.name}, failed` : `${v.name}, ${ph.label.toLowerCase()}`), rank: 6, near: 120, stop: 46 });
    }
    for (const y of this.villages) if (strips.length < 46) strips.push({ ax: y.x, az: y.z, bx: y.x, bz: y.z, wide: y.yard });
    for (const p of this.posts) if (strips.length < 47) strips.push({ ax: p.x, az: p.z, bx: p.x, bz: p.z, wide: 4 });
    for (const p of this.rest) if (strips.length < 48) strips.push({ ax: p.x, az: p.z, bx: p.x, bz: p.z, wide: 7 });
  }
  /** A place of the flights (metres from the middle of the first cell) in region metres. */
  private onLand(p: { x: number; z: number }) { return { x: xOf(this.study, 0) + p.x, z: zOf(this.study, 0) + p.z }; }
  /** Where a helicopter waits beside its reservoir, each on its own place; the water plane lies on the water. */
  private shore(v: Pick<AircraftView, 'id' | 'kind'>) {
    const p = this.onLand(lakeOf(v.kind));
    if (v.kind !== 'helicopter') return p;
    this.shores ??= landings(this.world.region, p.x, p.z, 4);
    return this.shores[Math.max(0, this.aircraft.filter((a) => a.kind === 'helicopter').findIndex((a) => a.id === v.id)) % Math.max(1, this.shores.length)] ?? p;
  }
  private turned = new THREE.Quaternion(); private part = new THREE.Quaternion(); private e = new THREE.Euler(0, 0, 0, 'YZX'); private at3 = new THREE.Vector3(); private down = new THREE.Vector3(); private readonly up = new THREE.Vector3(0, 1, 0);

  /** Where the helicopters and water planes are: as three/flights.ts says, over the hills. Before the camera moves, because it may follow one. */
  private soar(dt: number) {
    const R = this.world.region, seen = new Set<string>(), quick = this.flights.speed;
    this.sky = [];
    for (const f of this.flights.step(dt)) {
      if (f.away) continue;
      seen.add(f.v.id);
      const heli = f.v.kind === 'helicopter', P = this.onLand({ x: f.col * GRID.cellMeters, z: f.row * GRID.cellMeters });
      // a waiting helicopter stands on the shore, not on the water
      if (heli && f.height < 25 && (f.v.phase === 'waiting' || f.v.phase === 'refuel')) { const s = this.shore(f.v), k = 1 - f.height / 25; P.x += (s.x - P.x) * k; P.z += (s.z - P.z) * k; }
      const c = Math.cos(f.yaw), n = Math.sin(f.yaw), ground = R.base(P.x, P.z).y;
      let top = ground;
      // it climbs in time for the hill in front of it; low over the fire it is slow and minds only what is near
      const ahead = heli ? Math.min(1, Math.max(0.1, (f.height - 58) / 60)) : Math.min(1, Math.max(0.4, (f.height - 45) / 90));
      if (f.height > 25) for (const q of [-160, 160, 340, 560]) top = Math.max(top, R.base(P.x + c * q * ahead, P.z + n * q * ahead).y - (q === 560 ? 40 * ahead : 0));
      let h = this.hover.get(f.v.id);
      if (!h) { h = { y: top + f.height, sx: 0, sz: 0, px: P.x, pz: P.z, poured: 0 }; this.hover.set(f.v.id, h); }
      h.y += (top + f.height - h.y) * (this.still ? 1 : smooth(1.6 * quick, dt));
      h.y = Math.max(h.y, ground + Math.min(f.height, 40));
      // its speed as the picture shows it; a change of plan can move it at once, which is no speed
      const pace = (d: number) => (dt > 0 ? Math.max(-95, Math.min(95, d / dt / quick)) : 0), vx = pace(P.x - h.px), vz = pace(P.z - h.pz), y = h.y + f.over;
      h.px = P.x; h.pz = P.z;
      this.sky.push({ f, h, x: P.x, y, z: P.z, ground, vx, vz });
    }
    for (const id of this.hover.keys()) if (!seen.has(id)) this.hover.delete(id);
  }
  /** Draws them, with their bucket and the water that falls. */
  private air(dt: number, pins: Pin[]) {
    const R = this.world.region, T = this.things, S = this.spray, quick = this.flights.speed;
    for (const { f, h, x, y, z, ground, vx, vz } of this.sky) {
      const heli = f.v.kind === 'helicopter', P = { x, z };
      const q = this.turned.setFromEuler(this.e.set(f.bank, -f.yaw, -f.pitch)), spot = (m: readonly number[]) => this.at3.set(m[0], m[1], m[2]).applyQuaternion(q), spinning = f.height > 0.8, turn = this.still ? 0 : this.real * 20;
      T.pose(heli ? 'heli' : 'boat', P.x, y, P.z, q);
      if (heli) {
        const r = spot(MOUNT.rotor), rx = P.x + r.x, ry = y + r.y, rz = P.z + r.z;
        T.pose('rotor', rx, ry, rz, this.part.setFromAxisAngle(this.up, spinning ? turn : 0.4).premultiply(q));
        if (spinning) S.disc(rx, ry + 0.1, rz, q, MOUNT.rotorRadius, true);
        const t = spot(MOUNT.tailrotor), flat = this.part.setFromEuler(new THREE.Euler(Math.PI / 2, 0, 0)).premultiply(q).clone();
        T.pose('tailrotor', P.x + t.x, y + t.y, P.z + t.z, new THREE.Quaternion().setFromAxisAngle(this.up, turn * 2.7).premultiply(flat));
        if (spinning) S.disc(P.x + t.x, y + t.y, P.z + t.z, flat, MOUNT.tailRadius, true, 1.3);
      } else for (const m of MOUNT.props) {
        const t = spot(m), flat = this.part.setFromEuler(new THREE.Euler(0, 0, -Math.PI / 2)).premultiply(q).clone();
        T.pose('prop', P.x + t.x, y + t.y, P.z + t.z, new THREE.Quaternion().setFromAxisAngle(this.up, turn * 3.1).premultiply(flat));
        S.disc(P.x + t.x, y + t.y, P.z + t.z, flat, MOUNT.propRadius, false, 1.6);
      }
      // the bucket hangs on its line and lags behind
      let bx = P.x, by = y + 0.6, bz = P.z;
      if (heli && f.height > LINE - 3) {
        const v = Math.hypot(vx, vz), lag = v > 0.5 ? Math.min(0.42, v * 0.0062) / v : 0, k = smooth(1.5 * Math.min(4, quick), dt), hook = spot(MOUNT.hook), hx = P.x + hook.x, hy = y + hook.y, hz = P.z + hook.z;
        h.sx += (-vx * lag + (this.still ? 0 : 0.018 * Math.sin(this.real * 1.1 + f.v.id.length)) - h.sx) * k; h.sz += (-vz * lag + (this.still ? 0 : 0.018 * Math.cos(this.real * 0.9)) - h.sz) * k;
        this.down.set(-h.sx, 1, -h.sz).normalize();
        bx = hx - this.down.x * LINE; by = hy - this.down.y * LINE; bz = hz - this.down.z * LINE;
        T.pose('bucket', bx, by, bz, this.part.setFromUnitVectors(this.up, this.down));
      }
      this.flare(f, dt * quick);
      let out = { vx: vx * LEAVES[f.v.kind].share, vz: vz * LEAVES[f.v.kind].share };
      const aim = f.falls > 0.02 && f.due <= 0 ? this.aims.get(f.v.id) : undefined;
      if (aim) out = onto(f.v.kind, aim, f.yaw, -f.due, { x: bx - this.study.x, z: bz - this.study.z }, by - ground, out.vx, out.vz, this.blows());
      this.pour(f.falls, f.fills, heli, h, dt * quick, bx, by, bz, out.vx, out.vz, ground);
      pins.push({ key: `v${f.v.id}`, x: P.x, y: y + (heli ? 7 : 10), z: P.z, icon: heli ? 'helicopter' : 'plane', colour: airColor(f.v), text: `${f.v.name}, ${airDoing(f.v).toLowerCase()}`, rank: 6.4, near: 200, stop: 260, flies: true });
    }
    for (const [id, q] of this.flared) if (q.f && !this.sky.some((s) => s.f.v.id === id)) this.flare(q.f, dt * quick, true);
    // the reservoirs, for those who look that far
    for (const kind of new Set(this.aircraft.map((a) => a.kind))) { const p = this.onLand(lakeOf(kind)); pins.push({ key: `l${kind}`, ...p, y: R.base(p.x, p.z).y + 6, icon: 'water', colour: C.blue, text: PARAMS.air[kind].reservoir.name, rank: 3.4, near: 500, stop: 1100 }); }
    // ground that has just been put out steams for some time
    if (this.wet.length && !this.still) for (const w of this.wet) {
      const old = this.glide.shown - w.at;
      if (old < 0 || old > 35 || Math.random() > dt * 2.6 * (1 - old / 40) * Math.min(1, 14 / this.wet.length)) continue;
      const x = w.x + (Math.random() - 0.5) * GRID.cellMeters, z = w.z + (Math.random() - 0.5) * GRID.cellMeters, g = R.base(x, z).y;
      // (close to the eye a cloud that is right for a view from the air would hide everything)
      const e = this.orbit!.eye, k = Math.min(1, Math.max(0, (Math.hypot(x - e.x, g - e.y, z - e.z) - 25) / 130));
      if (k > 0.05) S.add('steam', x, g + 2 * k, z, 0, 2 + Math.random() * 1.5, 0, (5 + Math.random() * 5) * k, 6 + Math.random() * 5, g, 0.75 * (0.4 + 0.6 * k));
    }
  }
  /** The first water in the simulation has to be seen before the ground is wet: up to this minute the picture may go. */
  private waits() { return this.wet.length ? this.flights.until(this.wet[0].at) : Infinity; }
  /** Where an aircraft lets its water go so that it lands on the flames that stand on this picture then (three/aim.ts). */
  private aimAt = (v: AircraftView, near: { x: number; z: number }, secs: number, dir: number, look: Look, over: number) => release({ flames: this.world.burn!.flames, cell: this.study.cell, minute: (s, falls) => this.glide.in(s, falls, this.waits()), speed: this.flights.speed, wind: this.blows() }, v, near, secs, dir, this.aims, look, over);
  /** Shows what an aircraft is about to hit: the fire burns high there, until the water is down. gone: this one is no longer on the picture. */
  private flare(f: Flight, ds: number, gone = false) {
    const F = this.blaze.flares, aim = this.aims.get(f.v.id), on = !gone && !!aim && f.due < 9 && f.due > -5;
    let q = this.flared.get(f.v.id);
    if (!q) { if (!on || F.length >= 4) return; this.flared.set(f.v.id, (q = { x: 0, z: 0, r: 1, k: 0 })); F.push(q); }
    q.f = f;
    if (on && f.due > 0) { q.x = aim.x + this.study.x; q.z = aim.z + this.study.z; q.r = f.v.kind === 'helicopter' ? 34 : 62; }
    q.k += ((on ? 1 : 0) - q.k) * (1 - Math.exp(-ds * (on ? 0.6 : 0.9)));
    if (!on && q.k < 0.02) { F.splice(F.indexOf(q), 1); this.flared.delete(f.v.id); }
  }
  /** Water reaches the ground: flames go down there, and where it hits them it steams. */
  private lands = (x: number, z: number, ground: number, fine: boolean) => {
    const B = this.world.burn!, r = Math.random, hot = B.flames.at(x - this.study.x, z - this.study.z, B.now);
    if (fine) {
      // out of a hose: less at once, on a small place
      if (hot > 0.06) { if (r() < 0.3) B.douse(x, z, true); if (r() < 0.22) this.spray.add('steam', x + (r() - 0.5) * 2, ground + 0.5, z + (r() - 0.5) * 2, (r() - 0.5) * 1.5, 2 + r() * 2, (r() - 0.5) * 1.5, 1 + r() * 1.4, 2 + r() * 2, ground, 0.5 + 0.4 * hot); }
      return;
    }
    B.douse(x, z);
    if (hot > 0.06 && r() < 0.34) this.spray.add('steam', x + (r() - 0.5) * 6, ground + 1 + r() * 3, z + (r() - 0.5) * 6, (r() - 0.5) * 3, 3.5 + r() * 3.5, (r() - 0.5) * 3, 3.2 + r() * 3.6, 3.5 + r() * 3.5, ground, 0.55 + 0.45 * hot);
  };
  /** Water out of a bucket or a belly; ds: seconds of the round that pass. */
  private pour(falls: number, fills: boolean, heli: boolean, h: Hover, ds: number, x: number, y: number, z: number, vx: number, vz: number, ground: number) {
    if (this.still) return;
    const r = Math.random;
    if (falls > 0.02 && y - ground < 130) {
      h.poured += falls * ds * (heli ? 150 : 700);
      const n = Math.min(70, Math.floor(h.poured));
      h.poured -= n;
      for (let i = 0; i < n; i++) { const a = r() * 6.28, q = Math.sqrt(r()) * (heli ? 1.1 : 1.4), back = heli ? 0 : (r() - 0.5) * 9; this.spray.add('water', x + Math.cos(a) * q * 0.6 - (vx / 62) * back, y - 0.6 - r() * 2, z + Math.sin(a) * q * 0.6 - (vz / 62) * back, vx + Math.cos(a) * q * (heli ? 1.5 : 3.4), -4 - r() * 7, vz + Math.sin(a) * q * (heli ? 1.5 : 3.4), (heli ? 0.45 : 0.8) + r() * 0.65, 12, ground); }
    } else if (fills) {
      // spray on the reservoir
      h.poured += ds * (heli ? 12 : 60);
      const n = Math.min(20, Math.floor(h.poured));
      h.poured -= n;
      for (let i = 0; i < n; i++) this.spray.add('mist', x + (r() - 0.5) * 4, ground + 0.6, z + (r() - 0.5) * 4, (r() - 0.5) * 7, 2 + r() * 3, (r() - 0.5) * 7, 1.4 + r() * 1.6, 1.4 + r(), ground, 0.6);
    } else h.poured = 0;
  }
  /** Branches and grass give way in front of animals and crews that the film shows from close by, and in front of the place where water lands. */
  private chased = '';
  private uncover(dt: number) {
    const o = this.orbit!, F = this.world.flora, c = F.clear.value as THREE.Vector4, D = this.director, runs = !this.filming && !!o.along && o.nears > 0.45 ? this.herds.get(this.chased) : undefined, id = runs?.scared ? this.chased : D.subject, herd = (this.filming && D.now === 'herd' && o.nears > 0.45) || !!runs?.scared, crew = this.filming && D.now === 'crew' && o.nears > 0.45, drop = this.filming && D.now === 'air' && D.lands, now = herd || crew || drop;
    if (now) { this.gap = herd ? Math.min(7, 3 + (this.herds.get(id)?.f.sp.spread ?? 6) * 0.35) : crew ? 9 : 11; F.low.value = herd || crew ? 0.9 : 0.01; }
    this.open += ((now ? 1 : 0) - this.open) * smooth(now ? 2.4 : 4, dt);
    if (this.open < 0.02) { c.set(0, 0, -1, 0); return; }
    const x = o.focus.x - o.eye.x, y = o.focus.y - o.eye.y, z = o.focus.z - o.eye.z, n = Math.hypot(x, y, z);
    c.set(x / n, y / n, z / n, n); F.body.value = this.gap * this.open;
  }
  private open = 0; private gap = 6;
  private lineOf(v: U, lines: BuiltLine[]) { return v.phase === 'building_line' || v.phase === 'holding' ? lines.filter((l) => l.unit === v.id).pop() : undefined; }
  /** Houses, masts, camera traps, and people where the simulation has them. */
  private gear() {
    this.villages.forEach((y, n) => {
      y.houses.forEach((h, i) => { const q = n * 9 + i; this.put('hut', h.x, h.z, h.yaw, { tint: [0.86 + 0.24 * roll(q, 1, 401), 0.86 + 0.2 * roll(q, 2, 401), 0.84 + 0.24 * roll(q, 3, 401), 0.5 + 0.5 * roll(q, 4, 401)], scale: 0.78 + 0.24 * roll(q, 5, 401) }); });
      this.work.village(`v${n}`, y.x, y.z, 4, 9, SHIRTS);
    });
    for (const h of this.rest) { this.put('hut', h.x, h.z, h.yaw); this.put('jeep', h.x + Math.cos(h.yaw) * 9 + 2, h.z + Math.sin(h.yaw) * 9 + 4, h.yaw + 1.9, { flat: true }); this.work.guard(`g${Math.round(h.x)}`, h.x + Math.cos(h.yaw) * 7, h.z + Math.sin(h.yaw) * 7 - 2, h.yaw + 0.4); }
    this.inputs.devices.forEach((d, i) => {
      const t = this.traps.get(d.id);
      if (!t) return;
      if (d.kind === 'thermal_camera') { this.put('mast', t.x, t.z, t.yaw); this.put('cctv', t.x + 0.5, t.z, t.yaw + (this.still ? 0 : Math.sin(this.real * 0.22 + i) * 1.1), { up: 27.4 }); } else { if (t.post) this.put('post', t.x, t.z, 0); this.put('trailcam', t.x + (t.post ? Math.cos(t.yaw) * 0.07 : 0), t.z + (t.post ? Math.sin(t.yaw) * 0.07 : 0), t.yaw, { up: t.post ? 0.88 : 0.55 }); }
    });
    this.people.forEach((d, n) => {
      const p = this.spot(`p${d.row},${d.col}`, xOf(this.study, d.col), zOf(this.study, d.row), 5);
      this.work.village(`p${n}`, p.x, p.z, 4, 4, SHIRTS);
      this.put('jeep', p.x + 6, p.z - 3.5, 0.7, { flat: true });
    });
  }

  /** The burning place next to a herd, or null: animals run from it and look back at it. Looked up once a second. */
  private fireBy(h: { x: number; z: number; fire?: { at: number; x: number; z: number } | null; seen?: number }, reach = 2600): { x: number; z: number } | null {
    if (h.seen !== undefined && this.real - h.seen < 1) return h.fire ?? null;
    h.seen = this.real; h.fire = null;
    const sp = this.spread, S = this.study, now = this.glide.shown;
    let far = reach;
    if (sp) for (let r = 0; r < S.rows; r++) for (let c = 0; c < S.cols; c++) { const a = sp.arrival[r * S.cols + c]; if (a > now || now > a + sp.stay[r * S.cols + c]) continue; const x = xOf(S, c), z = zOf(S, r), d = Math.hypot(x - h.x, z - h.z); if (d < far) { far = d; h.fire = { at: now, x, z }; } }
    return h.fire;
  }
  /** The flames next to a place, as they stand on the picture, or the nearest burning cell when that is asked for further away. */
  private flamesBy = (x: number, z: number, reach: number): { x: number; z: number } | null => {
    const B = this.world.burn!, S = this.study;
    if (reach > 100) return this.fireBy({ x, z }, reach);
    for (let r = 5; r <= reach; r += 3.5) for (let i = 0, n = Math.ceil(r * 0.9) + 6; i < n; i++) { const a = (i / n) * Math.PI * 2 + r, u = x + Math.cos(a) * r, w = z + Math.sin(a) * r; if (B.flames.at(u - S.x, w - S.z, B.now) > 0.2) return { x: u, z: w }; }
    return null;
  };
  /** The film camera is with this herd. */
  private watches(id: string) { return this.filming && this.director.now === 'herd' && this.director.subject === id; }
  private runner: Runner = { x: 0, z: 0, heading: 0, pace: 0 };
  /** Animals can run there: no water, and not too steep. */
  private dry = (x: number, z: number) => { if (this.world.region.shoreAt(x, z) > -4) return false; const g = this.world.region.base(x, z); return g.dx * g.dx + g.dz * g.dz < 0.75; };
  private animals(dt: number, focal: number, pins: Pin[]) {
    const w = this.world, A = this.actors, e = w.frame.eye, R = w.region;
    A.coarse = this.filming && this.director.now === 'herd' ? 0.45 : 1;
    A.begin(w.cam, focal, this.real, dt, 1, this.cut);
    if (this.showHerds) for (const h of this.herds.values()) {
      // whoever is near the flames is afraid, whatever the simulation calls its state, and runs as long as that lasts; whoever is on the
      // picture does so until the end of it: the simulation is hours ahead by then
      const near = this.spread && !this.still ? this.fireBy(h) : null;
      h.scared = !this.still && !h.f.sp.air && (h.v.state === 'fleeing' || (!!near && Math.hypot(near.x - h.x, near.z - h.z) < (h.v.state === 'displaced' ? DRIVEN : AFRAID) * (h.scared ? 1.25 : 1)) || (h.scared && h.shown && this.watches(h.v.id)));
      // the camera is on its way to a herd that flees: it comes running into the picture
      const seen = this.watches(h.v.id), flees = h.v.state === 'fleeing' || h.scared, run = h.scared ? panicOf(h.f.sp) : runOf(h.f.sp);
      if (seen && !h.shown && flees && !this.still) {
        const f = this.fireBy(h), a = f ? Math.atan2(h.tz - f.z, h.tx - f.x) : h.heading;
        let far = run * (h.scared ? 7 : 4.4);
        while (far > 4 && R.shoreAt(h.tx - Math.cos(a) * far, h.tz - Math.sin(a) * far) > -6) far *= 0.6;
        h.x = h.tx - Math.cos(a) * far; h.z = h.tz - Math.sin(a) * far; h.vx = h.vz = 0; h.heading = a; h.pace = h.scared ? run : 0; h.holds = !h.scared; h.runs = true;
      }
      h.shown = seen;
      if (!seen) h.holds = h.runs = false; else if (h.holds && this.orbit!.nears > 0.66) h.holds = false;
      if (h.runs && !h.holds && Math.hypot(h.tx - h.x, h.tz - h.z) < 1.5) h.runs = false;
      h.alarm = flees || h.runs ? 1 : h.alarm * Math.exp(-dt / 11);
      // (close to the camera they run all the way; far away they keep up with the simulation, which moves on by hundreds of metres a step)
      const away = Math.hypot(h.tx - h.x, h.tz - h.z), own = h.scared && (seen || away < ROOM * 2.2 || Math.hypot(h.x - e.x, R.base(h.x, h.z).y - e.y, h.z - e.z) < 160);
      if (own) { this.runner.x = h.x; this.runner.z = h.z; this.runner.heading = h.heading; this.runner.pace = h.pace; const was = h.heading; panic(this.runner, { x: h.tx, z: h.tz }, this.fireBy(h), this.real, dt, run, h.no * 0.37 + 0.1, this.dry); h.heading = this.runner.heading; h.pace = this.runner.pace; h.spin = turn(was, h.heading) / Math.max(dt, 1e-3); } else h.pace = 0;
      const { x: nx, z: nz } = own ? this.runner : h.holds ? h : herdWalk(h, { x: h.tx, z: h.tz }, dt, seen, flees || h.runs, run), q = smooth(6, dt);
      h.vx += ((nx - h.x) / Math.max(dt, 1e-3) - h.vx) * q; h.vz += ((nz - h.z) / Math.max(dt, 1e-3) - h.vz) * q; h.x = nx; h.z = nz;
      const going = Math.hypot(h.vx, h.vz);
      if (going > 0.4 && !own) h.heading += turn(h.heading, Math.atan2(h.vz, h.vx)) * smooth(4, dt);
      // on the way, when something disturbs them and for the camera they stand closer together; nobody is moved at once
      h.tight += (Math.min(seen ? (h.scared ? 0.5 : 0.42) : 1, h.v.state === 'aggregated' || h.v.state === 'disturbed' ? 0.62 : going > 0.4 ? 0.7 : 1) - h.tight) * smooth(1.1, dt);
      const y = R.base(h.x, h.z).y, d = Math.hypot(h.x - e.x, y - e.y, h.z - e.z), st = HERD_STATE[h.v.state], size = w.herd.model(h.f.animals[0].look.id)?.h ?? 0.8;
      const fire = h.v.state === 'normal' && !h.scared ? null : this.fireBy(h);
      if (d - h.f.sp.spread * 4 < A.sight(size * 2)) h.f.animals.forEach((an, i) => {
        const b = stray(h.f, i, this.real, { tight: h.tight, going: own ? h.pace : going, heading: h.heading, still: this.still, alarm: h.alarm, fear: h.scared, spin: own ? h.spin : 0 }, this.body);
        b.x += h.x; b.z += h.z;
        if (fire) b.worry = Math.atan2(fire.z - b.z, fire.x - b.x);
        if (R.shoreAt(b.x, b.z) < -1) A.put(h.no * 64 + i, an.look.id, an.size, (an.seed % 9973) / 9973, b);
      });
      pins.push({ key: `h${h.v.id}`, x: h.x, y: y + size + 0.6, z: h.z, face: SPECIES.indexOf(h.f.sp), ...('label' in h.v ? { colour: h.v.color ?? st.color, text: h.v.label ?? '', rank: h.v.loud ? 9 : h.v.minor ? 3 : 7, loud: h.v.loud } : { colour: st.color, text: `${shortSpecies(h.v.species)} ×${h.v.group_size}, ${st.label.toLowerCase()}`, rank: 5 }), near: 130, stop: 10 + h.f.sp.spread * 1.8 });
    }
    A.end();
  }

  /** Markers of everything that does not move by itself. */
  private fixed(pins: Pin[]) {
    const S = this.study, R = this.world.region, at = (row: number, col: number) => { const x = xOf(S, col), z = zOf(S, row); return { x, z, y: R.base(x, z).y }; };
    for (const a of this.alerts) {
      if (a.state === 'dismissed') continue;
      const st = ALERT_STATE[a.state], p = at(a.row, a.col);
      pins.push({ key: `a${a.id}`, ...p, y: p.y + 24, icon: 'fire', colour: st.color, text: `${a.id}, ${st.label}`, rank: 9, loud: true, stop: 620 });
    }
    for (const a of this.anomalies) {
      if (a.state === 'dismissed') continue;
      // where the group itself has a marker, that one carries the name (mapView.ts)
      const p = at(a.location.row, a.location.col), named = this.showHerds && this.herds.has(`map-${a.id}`);
      pins.push({ key: `n${a.id}`, ...p, y: p.y + 2, ring: true, colour: STATE[a.state].color, text: named ? '' : `${a.id}, wildlife anomaly, ${STATE[a.state].label.toLowerCase()}`, rank: 7, loud: a.state === 'potential_fire' || a.state === 'verified_incident', stop: 420 });
    }
    this.starts.forEach((g, i) => { const p = at(g.row, g.col); pins.push({ key: `s${i}`, ...p, y: p.y + 1, ring: true, colour: C.red, text: 'Fire start, truth', rank: 8, stop: 320 }); });
    this.people.forEach((d, i) => { const p = at(d.row, d.col); pins.push({ key: `m${i}`, ...p, y: p.y + 2.4, icon: 'people', colour: C.lichen, text: 'People, truth', rank: 8, near: 90, stop: 26 }); });
    for (const v of this.cameras) {
      const t = this.traps.get(v.id);
      if (!t) continue;
      const dead = v.status === 'offline' || v.status === 'no_response', closer = v.sampling !== 'normal', hot = v.kind === 'thermal_camera', what = v.saw === 'hot_spot' ? 'hot spot' : v.saw === 'fire_sign' ? 'smoke' : v.saw === 'species' ? 'animals' : v.saw === 'object' ? 'people' : '';
      pins.push({ key: `c${v.id}`, x: t.x, y: t.y + (hot ? 30 : 1.2), z: t.z, icon: hot ? 'thermal' : 'camera', colour: v.saw === 'hot_spot' || v.saw === 'fire_sign' ? C.orange : dead ? C.dim : hot ? C.amber : C.mist, text: closer || what || dead ? `${v.id}${dead ? ', offline' : what ? `, ${what}` : ', closer look'}` : v.id, rank: v.saw && v.saw !== 'clear' ? 4 : closer ? 3 : dead ? 1 : 2, near: hot ? 70 : 12, stop: hot ? 90 : 9 });
    }
    for (const a of this.inputs.assets) { if (!a.cells.length) continue; const p = at(a.cells.reduce((s, c) => s + c[0], 0) / a.cells.length, a.cells.reduce((s, c) => s + c[1], 0) / a.cells.length); pins.push({ key: `p${a.id}`, ...p, y: p.y + 16, colour: C.asset, text: a.name, rank: 4.5, stop: 520 }); }
    this.words.forEach((g, i) => { const p = at(g.row, g.col); pins.push({ key: `w${i}${g.text}`, ...p, y: p.y + 20, colour: g.color, text: g.text, rank: g.loud ? 6.5 : 4, loud: g.loud, stop: 1400 }); });
  }

  /** Routes, zones, tracks and the edge of the study area, laid over the land. */
  private drape() {
    const S = this.study, routes = [...this.units.values()].filter((u) => u.v.phase === 'en_route' && u.v.target), ways = new Map(this.aircraft.filter((a) => a.target).map((a) => [`${a.kind}${a.target}`, a])), key = `${this.filming}|${this.linesKey}|${this.cell}|${[...ways.keys()].join()}|${routes.map((u) => `${u.v.id}${u.v.row.toFixed(1)},${u.v.col.toFixed(1)}>${u.v.target}`).join(';')}`;
    const light = (css: string, a: number): [number, number, number, number] => { const c = new THREE.Color(css); return [c.r * 1.5, c.g * 1.5, c.b * 1.5, a]; }, p = ([r, c]: [number, number]): [number, number] => [xOf(S, c), zOf(S, r)];
    if (key === this.draped) return;
    this.draped = key;
    if (this.filming) { this.lines.set([], key); return; } // the film shows the land as it is
    const list: Line[] = [{ points: [p([-0.5, -0.5]), p([-0.5, S.cols - 0.5]), p([S.rows - 0.5, S.cols - 0.5]), p([S.rows - 0.5, -0.5])], colour: [0.75, 0.86, 1, 0.4], width: 1.4, closed: true }];
    for (const l of this.drawnLines) list.push({ points: l.points.map(p), colour: light(l.color, 0.95), width: 2.2, dashed: l.dashed, closed: l.closed });
    if (this.cell) { const [r, c] = this.cell; list.push({ points: [p([r - 0.5, c - 0.5]), p([r - 0.5, c + 0.5]), p([r + 0.5, c + 0.5]), p([r + 0.5, c - 0.5])], colour: light(C.accent, 1), width: 2.6, closed: true }); }
    for (const u of routes) list.push({ points: [p([u.v.row, u.v.col]), p(u.v.target!)], colour: light(C.mist, 0.9), width: 2, dashed: true });
    // the way of the aircraft to their reservoir
    for (const a of ways.values()) { const L = this.onLand(lakeOf(a.kind)); list.push({ points: [[L.x, L.z], p(a.target!)], colour: light(C.blue, 0.75), width: 1.8, dashed: true }); }
    this.lines.set(list, key);
  }
  private draped = '-';

  private label2(W: number, H: number, pins: Pin[], dt: number) {
    const w = this.world, e = w.frame.eye, q = this.m.multiplyMatrices(w.cam.projectionMatrix, w.cam.matrixWorldInverse).elements;
    // now and then: where buttons and cards stand
    if (this.looks++ % 24 === 0) { const b = this.host.getBoundingClientRect(); this.pins.solid = solidBoxes().flatMap((s) => [s.l - b.left, s.t - b.top, s.r - b.left, s.b - b.top]); }
    this.pins.draw(pins, (p, o) => {
      const x = p.x - e.x, y = p.y - e.y, z = p.z - e.z, ww = q[3] * x + q[7] * y + q[11] * z + q[15];
      if (ww < 0.1) return false;
      o.d = Math.hypot(x, y, z); o.sx = ((q[0] * x + q[4] * y + q[8] * z + q[12]) / ww * 0.5 + 0.5) * W; o.sy = (0.5 - (q[1] * x + q[5] * y + q[9] * z + q[13]) / ww * 0.5) * H;
      return true;
    }, (p) => {
      // is a hill between the eye and this place?
      const x = p.x - e.x, y = p.y - e.y, z = p.z - e.z, d = Math.hypot(x, y, z), n = Math.min(26, 6 + Math.floor(d / 500)), R = w.region;
      for (let i = 1; i < n; i++) { const k = (i / n) ** 0.8 * 0.98; if (R.base(e.x + x * k, e.z + z * k).y - 2 > e.y + y * k + d * 0.002) return true; }
      return false;
    }, dt, this.cut);
  }

  private leave() { this.watch.disconnect(); this.offFree(); this.canvas.remove(); this.flat.remove(); }
  dispose() {
    if (this.gone) return;
    this.gone = true;
    cancelAnimationFrame(this.raf);
    for (const f of this.off) f();
    this.orbit?.dispose(); this.blaze?.dispose(); this.things?.dispose(); this.lines?.dispose(); this.spray?.dispose();
    this.world.dispose();
    this.leave();
  }
}
