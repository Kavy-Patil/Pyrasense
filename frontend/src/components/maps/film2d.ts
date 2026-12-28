// The film camera on the 2D map. The same director as in 3D (three/film.ts) says what to show, for how long and how fast the run
// plays; the camera here looks down at a slant, glides from place to place and never stands quite still.
import type { Map as MLMap } from 'maplibre-gl';
import { GRID } from '../../config';
import type { Engine } from '../../sim/engine';
import type { Frame } from '../../sim/types';
import { Film } from '../../three/film';
import type { Hit } from '../../nilgiris/flames';
import type { Flight } from '../../three/flights';
import { cellCenter } from '../../utils/geo';
import { BY_HAND } from './look';

interface Told { frame: Frame; engine: Engine; truth: boolean; over: boolean; startUtc: string }
/** picture: the minute the map shows, how far that is behind the run, and whether it waits for the first water. */
interface Hooks { flights: () => { list: readonly Flight[]; speed: number; pours: boolean; aims: ReadonlyMap<string, Hit> }; picture: () => { minute: number; behind: number; late: boolean }; onStop: () => void; onBeat: (ms: number | null) => void; onCaption: (text: string) => void }

/** Goes to a value without overshooting: [value, speed] a moment later. time: seconds it takes, roughly. */
const glide = (p: number, v: number, to: number, time: number, dt: number): [number, number] => { const w = 2 / time, x = w * dt, e = 1 / (1 + x + 0.48 * x * x + 0.235 * x ** 3), d = p - to, t = (v + w * d) * dt; return [to + (d + t) * e, (v - w * t) * e]; };
const turn = (a: number) => a - 360 * Math.round(a / 360);

export class MapFilm {
  private director = new Film(); private told: Told | null = null;
  private raf = 0; private last = 0; private on = false; private beat = 0; private said = ''; private looked = false;
  private still = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  /** the camera: metres from the middle of the first cell, zoom, bearing and tilt in degrees; and how fast each of them changes */
  private cam: number[] = []; private v = [0, 0, 0, 0, 0];

  constructor(private map: MLMap, private hooks: Hooks) {
    const box = map.getCanvasContainer(), stop = () => { if (this.on) this.hooks.onStop(); };
    box.addEventListener('pointerdown', stop); box.addEventListener('wheel', stop, { passive: true });
  }

  /** A step of the run, or null when there is none. */
  set(t: Told | null) {
    if (!t || (this.told && (t.engine !== this.told.engine || t.frame.t_min < this.told.frame.t_min))) { this.director = new Film(); this.looked = false; }
    this.told = t;
  }
  film(on: boolean) {
    if (on === this.on) return;
    this.on = on;
    cancelAnimationFrame(this.raf); this.raf = 0;
    if (!on) { this.beat = 0; this.said = ''; this.hooks.onBeat(null); this.hooks.onCaption(''); return; }
    this.cam = [];
    this.last = performance.now();
    this.raf = requestAnimationFrame(this.tick);
  }
  dispose() { this.on = false; cancelAnimationFrame(this.raf); }

  private tick = (now: number) => {
    this.raf = requestAnimationFrame(this.tick);
    const dt = Math.min(0.1, (now - this.last) / 1000);
    this.last = now;
    if (this.told && dt > 0) this.step(dt, this.told);
  };

  private step(dt: number, { frame, engine: e, truth, over, startUtc }: Told) {
    const m = GRID.cellMeters, D = this.director, sky = this.hooks.flights(), pic = this.hooks.picture(), half = m / 2, H = Math.max(200, this.map.getContainer().clientHeight);
    const scene = D.see({
      frame, minute: pic.minute, over, truth, ignitions: e.ignitions, startUtc, arrival: e.w.fire.arrival, stay: e.w.fire.stay(), wet: e.w.drops.length ? e.w.fire.outAt : null,
      rows: GRID.rows, cols: GRID.cols, cell: m, at: (row, col) => ({ x: col * m, z: row * m }), spread: () => 20, open: () => true, from: (_x, _z, _far, _half, yaw) => ({ yaw, pitch: 0.55 }), // no tree stands in the way on a map
      sky: sky.list.map((f) => { const h = sky.aims.get(f.v.id); return { f, x: f.col * m, y: f.height, z: f.row * m, ...(h && { mark: { x: h.x - half, z: h.z - half } }) }; }), pace: sky.speed, pours: sky.pours, behind: pic.behind, late: pic.late, wide: 1, ground: () => 0,
    });
    if (this.still) {
      // without movement: once to the fire, and the rest is up to the viewer
      if (scene.fires.length && !this.looked) { this.looked = true; const p = scene.fires[0]; this.map.jumpTo({ center: cellCenter(p.z / m, p.x / m), zoom: 14 }, BY_HAND); }
      return;
    }
    D.step(dt, scene);
    if (D.beat !== this.beat) this.hooks.onBeat(this.beat = D.beat);
    if (D.caption !== this.said) this.hooks.onCaption(this.said = D.caption);
    // from the camera of the film to one that looks at a map: further away, and more from above
    const v = D.view, near = D.now === 'air' || D.now === 'crew' || D.now === 'edge', dist = Math.min(9000, Math.max(near ? 640 : 800, v.dist * 1.7)), c = this.map.getCenter();
    const zoom = Math.min(15.7, Math.log2((40_075_017 * Math.cos((GRID.center[1] * Math.PI) / 180) * 1.5 * H) / (512 * dist))), want = [v.x, v.z, zoom, (v.yaw * 180) / Math.PI, near ? 52 : 46];
    if (!this.cam.length) {
      const o = cellCenter(0, 0), q = cellCenter(1, 1);
      this.cam = [((c.lng - o[0]) / (q[0] - o[0])) * m, ((c.lat - o[1]) / (q[1] - o[1])) * m, this.map.getZoom(), this.map.getBearing(), this.map.getPitch()]; this.v = [0, 0, 0, 0, 0];
    }
    const time = D.now === 'air' ? 1.1 : 1.9;
    want[3] = this.cam[3] + turn(want[3] - this.cam[3]);
    want.forEach((to, i) => { [this.cam[i], this.v[i]] = glide(this.cam[i], this.v[i], to, i > 2 ? 2.6 : time, dt); });
    this.map.jumpTo({ center: cellCenter(this.cam[1] / m, this.cam[0] / m), zoom: this.cam[2], bearing: this.cam[3], pitch: this.cam[4] }, BY_HAND);
  }
}
