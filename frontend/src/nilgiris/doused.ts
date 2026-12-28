// Places at which water from the air has just beaten the flames down. Both maps draw them where they show water land (render/burn.ts in
// 3D, components/maps/fireLayer.ts in 2D). It is part of the picture only: which ground is really out, and for good, the simulation
// says, and where its fire goes on, the flames come back after a while. No three.js, no map.

/** Places at once. */
export const WETS = 28;
/** Seconds for which water holds the flames down. */
const HOLDS = 16;
/** How much of the flames it holds down at a place (metres from the north-west corner of the study area), 0 to 1. ragged: metres by which the rim is moved there. */
export const DOUSE = /* glsl */ `
uniform vec4 uDouse[${WETS}]; // place, metres to its rim, how thoroughly
uniform int uDoused;
float doused(vec2 at, float ragged) {
  float w = 0.0;
  for (int i = 0; i < uDoused; i++) { vec4 d = uDouse[i]; w = max(w, d.w * (1.0 - smoothstep(d.z * 0.5, d.z, length(at - d.xy) + ragged))); }
  return w;
}`;

export class Doused {
  private list: { x: number; z: number; r: number; k: number; to: number; age: number }[] = [];
  /** the places as the graphics card wants them, and how many there are */
  readonly pack = new Float32Array(WETS * 4); count = 0;

  /** A gush has landed there: the more of it falls, the more thoroughly the flames go down. big: metres that one gush covers. The water of a hose leaves room in the list for that from the air. */
  add(x: number, z: number, big = 11) {
    let near = this.list.find((s) => s.age < HOLDS && Math.hypot(s.x - x, s.z - z) < big * 0.62);
    if (!near) {
      if (big < 9 && this.list.length >= WETS - 10) return;
      if (this.list.length >= WETS) this.list.shift();
      this.list.push((near = { x, z, r: big, k: 0, to: 0, age: 0 }));
    }
    near.to = Math.min(1, near.to + 0.07); near.r = Math.min(big * 1.5, near.r + 0.1); near.age = 0;
  }
  /** Water works and dries, by dt seconds. True: the picture has changed. */
  step(dt: number): boolean {
    if (!this.list.length) { const was = this.count > 0; this.count = 0; return was; }
    let fresh = this.count !== this.list.length;
    for (const s of this.list) { s.age += dt; const to = s.age > HOLDS ? 0 : s.to; s.k += (to - s.k) * (1 - Math.exp(-dt * (to > s.k ? 5 : 0.35))); }
    this.list = this.list.filter((s) => s.age < HOLDS || s.k > 0.02);
    this.list.forEach((s, i) => { const o = i * 4, P = this.pack; if (P[o] !== Math.fround(s.x) || P[o + 1] !== Math.fround(s.z) || Math.abs(P[o + 2] - s.r) > 0.05 || Math.abs(P[o + 3] - s.k) > 0.004) { fresh = true; P.set([s.x, s.z, s.r, s.k], o); } });
    this.count = this.list.length;
    return fresh;
  }
  /** The same as DOUSE for one place. */
  at(x: number, z: number): number {
    let w = 0;
    for (const s of this.list) { const k = Math.min(1, Math.max(0, (Math.hypot(x - s.x, z - s.z) - s.r * 0.5) / (s.r * 0.5))); w = Math.max(w, s.k * (1 - k * k * (3 - 2 * k))); }
    return w;
  }
  /** None any more, for example after a jump in time. */
  clear() { this.list = []; }
}
