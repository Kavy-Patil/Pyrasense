// A herd that is afraid of a fire: it runs, and it goes on running as long as the fire is near. The simulation only says in which cell
// a herd is; between two of its steps the picture lets the herd gallop away from the flames, swerve, turn round before water and
// cliffs, and come back towards its cell from the side that is safe. All of it is a picture: nothing in the simulation reads it.
//
// No three.js and no scene: landscape.ts draws it, placetest.ts checks it in Node. Metres of the region, x east, z south; directions
// are radians, 0 east, growing towards the south.
import type { Species } from '../nilgiris/species';

const { sin, cos, atan2, hypot, min, max, PI } = Math;
const wrap = (a: number) => a - PI * 2 * Math.round(a / (PI * 2));
const ease = (a: number, b: number, v: number) => { const k = min(1, max(0, (v - a) / (b - a))); return k * k * (3 - 2 * k); };

/** Metres to the nearest burning cell within which animals are afraid, whatever the simulation calls their state. */
export const AFRAID = 1000;
/** The same for those that a fire has driven from their range. */
export const DRIVEN = 2600;
/** Metres round its place in which a frightened herd runs about. */
export const ROOM = 46;
/** Metres a second at which a species runs for its life on the picture: faster than it trots, slow enough to be seen. (An elephant that charges off is faster than the 4.5 m/s of the species list.) */
export const panicOf = (sp: Species) => (sp.run < 4 ? sp.run : max(5.4, min(8.5, sp.run * 0.7)));
/** The fastest a herd turns, radians a second. */
const TURN = 0.95;

export interface Runner { x: number; z: number; heading: number; /** metres a second */ pace: number }

/**
 * One picture later. place: where the simulation has the herd; fire: the nearest flames; t: seconds; seed: a number of the herd;
 * dry: whether animals can run there.
 */
export function panic(h: Runner, place: { x: number; z: number }, fire: { x: number; z: number } | null, t: number, dt: number, run: number, seed: number, dry: (x: number, z: number) => boolean): void {
  // away from the fire, and back to its place when it has got far from it; it never runs straight for long
  const hx = place.x - h.x, hz = place.z - h.z, home = hypot(hx, hz) || 1, back = 2.6 * ease(ROOM * 0.45, ROOM * 1.25, home);
  let x = 0.8 * cos(h.heading) + (hx / home) * back, z = 0.8 * sin(h.heading) + (hz / home) * back;
  if (fire) { const fx = h.x - fire.x, fz = h.z - fire.z, d = hypot(fx, fz) || 1, k = 1.1 - 0.5 * ease(400, 1400, d); x += (fx / d) * k; z += (fz / d) * k; }
  let want = atan2(z, x) + 0.42 * sin(t * 0.47 + seed * 5) + 0.3 * sin(t * 1.13 + seed * 11), quick = TURN;
  // water and cliffs ahead: round them, on the side that needs the smaller turn
  const free = (a: number) => dry(h.x + cos(a) * 9, h.z + sin(a) * 9) && dry(h.x + cos(a) * 20, h.z + sin(a) * 20);
  let blocked = false;
  if (!free(h.heading) || !free(want)) {
    blocked = true;
    for (let i = 1; i <= 16; i++) { const s = wrap(want - h.heading) >= 0 ? 1 : -1, a = h.heading + ((i % 2 ? s : -s) * Math.ceil(i / 2) * PI) / 8; if (free(a)) { want = a; blocked = false; break; } }
    quick = TURN * 2.4;
  }
  h.heading = wrap(h.heading + max(-quick * dt, min(quick * dt, wrap(want - h.heading) * (1 - Math.exp(-3.2 * dt)))));
  const to = run * (blocked ? 0.25 : 0.9 + 0.1 * sin(t * 0.7 + seed * 3)) * (1 - 0.15 * ease(0.6, 1.8, Math.abs(wrap(want - h.heading))));
  h.pace += (to - h.pace) * (1 - Math.exp(-dt * 2.6));
  const nx = h.x + cos(h.heading) * h.pace * dt, nz = h.z + sin(h.heading) * h.pace * dt;
  if (dry(nx, nz) || !dry(h.x, h.z)) { h.x = nx; h.z = nz; }
}
