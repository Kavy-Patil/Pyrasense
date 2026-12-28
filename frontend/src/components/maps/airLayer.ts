// Aircraft on the 2D map: the way to their reservoir, the places where their last loads fell, and the aircraft themselves. They fly
// as in the 3D view (three/flights.ts): real places, at a pace the eye can follow, and they let their water go over flames that this map
// shows just then (three/aim.ts). The blue rings are the places where water fell in the simulation.
import { Marker, type GeoJSONSource, type Map as MLMap } from 'maplibre-gl';
import type { Feature } from 'geojson';
import { GRID } from '../../config';
import { airColor, airDoing } from '../../modes/Simulation';
import type { AircraftKind, Frame, WaterDrop } from '../../sim/types';
import { C } from '../../theme';
import { release, type Aimed } from '../../three/aim';
import { Flights, lakeOf, type Flight } from '../../three/flights';
import { cellCenter } from '../../utils/geo';
import type { FireLayer } from './fireLayer';
import { iconPin } from './pinHtml';

/** The place of a reservoir as [row, col]; it lies far outside the study area. */
export const lakeCell = (kind: AircraftKind): [number, number] => { const p = lakeOf(kind); return [p.z / GRID.cellMeters, p.x / GRID.cellMeters]; };
export const AIR_ICON: Record<AircraftKind, 'helicopter' | 'plane'> = { helicopter: 'helicopter', water_plane: 'plane' };
/** Loads that fell in the last so many minutes are marked. */
const RECENT = 40;
/** Dashes that run towards the fire: one pattern after the other (dash and gap in line widths). */
const DASH = 3, GAP = 3, STEPS = 12;
const FLOW: number[][] = Array.from({ length: STEPS }, (_, i) => { const s = (i / STEPS) * (DASH + GAP); return s < GAP ? [0, s, DASH, GAP - s] : [s - GAP, GAP, DASH + GAP - s, 0]; });

const layers = new WeakMap<MLMap, AirLayer>();
/** The aircraft on this map, for the Aircraft button (MapTools.tsx). */
export const aircraftOn = (map: MLMap | null) => (map ? layers.get(map) : undefined);

export class AirLayer {
  private flights = new Flights();
  /** the aircraft of the last picture, for the film camera (film2d.ts) */
  now: readonly Flight[] = [];
  /** what each of them aims at, in metres from the study area's north-west corner */
  readonly aims = new Map<string, Aimed>();
  private marks = new Map<string, { m: Marker; html: string }>();
  private raf = 0; private last = 0; private hidden = false; private some = false; private step = -1; private gone = false;

  /** before: layer of the map under which the ways and marks are drawn; fire: the fire they fight. */
  constructor(private map: MLMap, before: string, private fire: FireLayer) {
    layers.set(map, this);
    this.flights.still = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    fire.waits = (first) => ({ until: this.flights.until(first), pours: this.flights.pours });
    this.flights.aim = (v, near, secs, dir, look) => release({ flames: fire.flames, cell: GRID.cellMeters, minute: (s, falls) => fire.glide.in(s, falls, fire.hold().until), speed: this.flights.speed, wind: null }, v, near, secs, dir, this.aims, look);
    for (const id of ['airways', 'airdrops']) map.addSource(id, { type: 'geojson', data: { type: 'FeatureCollection', features: [] } });
    map.addLayer({ id: 'airways-edge', type: 'line', source: 'airways', paint: { 'line-color': '#0b1016', 'line-width': 4.2, 'line-opacity': 0.4 } }, before);
    map.addLayer({ id: 'airways', type: 'line', source: 'airways', paint: { 'line-color': C.blue, 'line-width': 2, 'line-opacity': 0.9, 'line-dasharray': FLOW[0] } }, before);
    map.addLayer({ id: 'airdrops', type: 'circle', source: 'airdrops', paint: { 'circle-radius': ['interpolate', ['linear'], ['zoom'], 12, 3.5, 16, 11], 'circle-color': C.blue, 'circle-opacity': ['*', 0.28, ['get', 'op']], 'circle-stroke-color': C.blue, 'circle-stroke-width': 1.6, 'circle-stroke-opacity': ['get', 'op'] } }, before);
  }

  /** What a step of the simulation says, or null when none is shown. */
  set(f: Frame | null, drops: readonly WaterDrop[]) {
    const views = f?.aircraft ?? [], t = f?.t_min ?? 0, set = (id: string, features: Feature[]) => (this.map.getSource(id) as GeoJSONSource | undefined)?.setData({ type: 'FeatureCollection', features });
    this.some = views.length > 0;
    this.flights.set(views, t, performance.now() / 1000);
    const ways = new Map<string, Feature>();
    for (const a of views) {
      if (!a.target) continue;
      ways.set(`${a.kind}${a.target}`, { type: 'Feature', properties: {}, geometry: { type: 'LineString', coordinates: [cellCenter(...lakeCell(a.kind)), cellCenter(a.target[0], a.target[1])] } });
    }
    set('airways', [...ways.values()]);
    set('airdrops', drops.filter((d) => d.t_min <= t && t - d.t_min < RECENT).map((d) => ({ type: 'Feature', properties: { op: 1 - ((t - d.t_min) / RECENT) ** 2 }, geometry: { type: 'Point', coordinates: cellCenter(d.row, d.col) } })));
    if (!this.some) { this.now = []; for (const id of this.marks.keys()) this.drop(id); }
    this.run();
  }
  /** Seconds of a round that pass in one second; and water is falling. */
  get speed() { return this.flights.speed; }
  get pours() { return this.flights.pours; }
  /** Somebody looks at this one now. */
  bring(id: string) { this.flights.bring(id); }
  /** Rests while the 3D view covers the map. */
  cover(hidden: boolean) { this.hidden = hidden; this.run(); }
  dispose() { this.gone = true; cancelAnimationFrame(this.raf); for (const id of [...this.marks.keys()]) this.drop(id); }

  private drop(id: string) { this.marks.get(id)?.m.remove(); this.marks.delete(id); }
  private run() { if (!this.raf && this.some && !this.hidden && !this.gone) { this.last = performance.now(); this.raf = requestAnimationFrame(this.tick); } }
  private tick = (now: number) => {
    this.raf = 0;
    if (this.hidden || !this.some || this.gone) return;
    const list = this.flights.step(Math.min(0.1, Math.max(0, (now - this.last) / 1000)));
    this.last = now;
    this.now = list;
    for (const x of list) this.show(x);
    // where it falls, the flames go down
    if (!this.flights.still) for (const x of list) if (x.falls > 0.2) this.fire.water.add((x.col + 0.5) * GRID.cellMeters, (x.row + 0.5) * GRID.cellMeters, x.v.kind === 'helicopter' ? 15 : 19);
    // the water runs from the reservoir to the fire
    const step = this.flights.still ? 0 : Math.floor(now / 70) % STEPS;
    if (step !== this.step && list.some((x) => x.v.target)) { this.step = step; this.map.setPaintProperty('airways', 'line-dasharray', FLOW[step]); }
    if (!this.flights.still || this.flights.speed > 1.01) this.raf = requestAnimationFrame(this.tick);
  };

  private show(x: Flight) {
    if (x.away) { this.drop(x.v.id); return; }
    let k = this.marks.get(x.v.id);
    if (!k) {
      const el = document.createElement('div');
      // the label shows when somebody points at it: these badges move all the time
      el.className = 'mk mk-up mk-hide-label';
      el.style.zIndex = '66';
      k = { m: new Marker({ element: el, anchor: 'left', offset: [-6, 0] }).setLngLat(cellCenter(x.row, x.col)).addTo(this.map), html: '' };
      this.marks.set(x.v.id, k);
    }
    const el = k.m.getElement(), html = `${iconPin(AIR_ICON[x.v.kind], airColor(x.v))}<span class="mk-label">${x.v.name}, ${airDoing(x.v).toLowerCase()}, ${x.v.drops === 1 ? '1 load' : `${x.v.drops} loads`}</span><span class="air-water" aria-hidden="true"><i></i><i></i><i></i><b></b></span>`;
    if (k.html !== html) { k.html = html; el.innerHTML = html; }
    el.classList.toggle('mk-pours', x.falls > 0.05);
    el.classList.toggle('mk-hide-label', x.v.phase !== 'waiting' && x.v.phase !== 'refuel');
    k.m.setLngLat(cellCenter(x.row, x.col));
  }
}
