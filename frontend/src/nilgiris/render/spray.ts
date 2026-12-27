// Water in the air for the 3D fire view: the curtain that falls from a bucket or a water plane, the mist where it lands, steam from
// ground that has just been put out, and the blur of turning rotors. All of it is there to be looked at; where water falls and
// which ground is out comes from the simulation.
import * as THREE from 'three';
import { shader, type Frame } from './frame';
import { LIGHT } from './glsl';

const VERT = /* glsl */ `
in vec2 position;
in vec4 iA;         // place relative to the eye, kind (0 falling water, 1 mist, 2 steam, 3 rotor)
in vec4 iX;         // half its width as a vector, opacity
in vec4 iY;         // half its height as a vector, random
uniform mat4 viewMatrix;
uniform mat4 projectionMatrix;
out vec2 vUv;
out vec3 vRel;
flat out vec3 vK;   // kind, opacity, random
void main() {
  vRel = iA.xyz + iX.xyz * position.x + iY.xyz * position.y;
  vUv = position; vK = vec3(iA.w, iX.w, iY.w);
  gl_Position = projectionMatrix * viewMatrix * vec4(vRel, 1.0);
}`;

const FRAG = /* glsl */ `
${LIGHT}
uniform float uNight;
in vec2 vUv;
in vec3 vRel;
flat in vec3 vK;
out vec4 o;
void main() {
  float r2 = dot(vUv, vUv), al = 0.0; vec3 c = vec3(0.0);
  vec3 light = uSunCol * 0.5 + sky(vec3(0.0, 1.0, 0.0)) * 0.75;
  if (vK.x > 2.5) {
    // blades in motion: a thin veil, denser where a blade has just passed, with a bright rim of the tips
    float r = sqrt(r2), a = atan(vUv.y, vUv.x), n = vK.z > 0.5 ? 5.0 : 4.0, s = pow(0.5 + 0.5 * cos(a * n + vK.z * 40.0), 3.0);
    if (r > 1.0) discard;
    al = (0.07 + 0.20 * s) * smoothstep(0.04, 0.12, r) * vK.y;
    c = mix(vec3(0.035), vec3(0.5, 0.36, 0.05), smoothstep(0.93, 0.955, r)) * light;
  } else {
    if (r2 > 1.0) discard;
    vec2 q = vec2(vK.z * 13.7, vK.z * 5.1);
    float n = texture(uCloudMap, vUv * 0.16 + q).r * 0.55 + texture(uCloudMap, vUv * 0.5 + q * 1.7).g * 0.45;
    if (vK.x < 0.5) {
      // strings of drops: broken up across, drawn out along the fall
      float t = texture(uCloudMap, vec2(vUv.x * 0.55, vUv.y * 0.035) + q).g * 0.6 + texture(uCloudMap, vec2(vUv.x * 1.5, vUv.y * 0.12) + q.yx).b * 0.4;
      al = smoothstep(1.0, 0.1, vUv.x * vUv.x) * smoothstep(1.0, 0.3, abs(vUv.y)) * smoothstep(0.40, 0.68, t);
      c = vec3(0.78, 0.87, 0.95) * light * 1.05;
    } else {
      al = smoothstep(1.0, 0.0, r2) * smoothstep(0.30, 0.72, n + 0.16 * (1.0 - r2));
      c = (vK.x < 1.5 ? vec3(0.74, 0.81, 0.88) : vec3(0.90, 0.92, 0.94)) * light;
    }
    // sun behind the water makes it shine
    c += uSunCol * 0.35 * pow(max(dot(normalize(vRel), uSun), 0.0), 6.0);
    c += vec3(0.05, 0.06, 0.08) * uNight;
    al *= vK.y;
  }
  if (al < 0.004) discard;
  o = vec4(haze(c, vRel) * al, al);
}`;

const MOST = 1100;
export type Drop = 'water' | 'mist' | 'steam';

export class Spray {
  readonly scene = new THREE.Group();
  private mesh: THREE.Mesh; private geo = new THREE.InstancedBufferGeometry(); private mat: THREE.Material;
  private a: THREE.InstancedBufferAttribute; private bx: THREE.InstancedBufferAttribute; private by: THREE.InstancedBufferAttribute;
  private night = { value: 0 };
  // one entry per puff: place, speed, age and life in seconds, size, kind, height of the ground below, random
  private p = new Float64Array(MOST * 3); private v = new Float32Array(MOST * 3); private age = new Float32Array(MOST).fill(1); private life = new Float32Array(MOST).fill(1);
  private size = new Float32Array(MOST); private kind = new Uint8Array(MOST); private floor = new Float32Array(MOST); private rnd = new Float32Array(MOST); private thick = new Float32Array(MOST);
  private free = 0; private spin = 0;
  private discs: { x: number; y: number; z: number; q: THREE.Quaternion; r: number; five: boolean; k: number }[] = [];
  private order = new Uint32Array(MOST); private depth = new Float32Array(MOST);
  private t = new THREE.Vector3(); private s = new THREE.Vector3(); private u = new THREE.Vector3();

  constructor(private frame: Frame) {
    const at = () => new THREE.InstancedBufferAttribute(new Float32Array((MOST + 16) * 4), 4).setUsage(THREE.DynamicDrawUsage) as THREE.InstancedBufferAttribute;
    this.a = at(); this.bx = at(); this.by = at();
    this.geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array([-1, -1, 1, -1, 1, 1, -1, 1]), 2)); this.geo.setIndex([0, 1, 2, 0, 2, 3]);
    this.geo.setAttribute('iA', this.a); this.geo.setAttribute('iX', this.bx); this.geo.setAttribute('iY', this.by);
    this.geo.instanceCount = 0; this.geo.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 1e6);
    this.mat = shader(frame, VERT, FRAG, { uNight: this.night }, { transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: THREE.CustomBlending, blendEquation: THREE.AddEquation, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor });
    this.mesh = new THREE.Mesh(this.geo, this.mat);
    this.mesh.frustumCulled = false; this.mesh.matrixAutoUpdate = false; this.mesh.visible = false; this.mesh.renderOrder = 42; // over smoke and flames: it falls between them and the eye
    this.scene.add(this.mesh);
  }

  /** Something new in the air: place and speed in region metres (per second), size in metres, life in seconds, height of the ground below it. */
  add(kind: Drop, x: number, y: number, z: number, vx: number, vy: number, vz: number, size: number, life: number, floor: number, thick = 1) {
    for (let k = 0; k < MOST; k++) {
      const i = (this.free + k) % MOST;
      if (this.age[i] < this.life[i]) continue;
      this.free = i + 1;
      this.p.set([x, y, z], i * 3); this.v.set([vx, vy, vz], i * 3); this.age[i] = 0; this.life[i] = life; this.size[i] = size; this.floor[i] = floor; this.rnd[i] = Math.random(); this.thick[i] = thick;
      this.kind[i] = kind === 'water' ? 0 : kind === 'mist' ? 1 : 2;
      return;
    }
  }
  /** The blur of a rotor for this picture: middle, turn of its plane (axis along the turned y), radius. */
  disc(x: number, y: number, z: number, q: THREE.Quaternion, r: number, five: boolean, k = 1) { if (this.discs.length < 16) this.discs.push({ x, y, z, q: q.clone(), r, five, k }); }
  /** Everything gone at once, for example after a jump in time. */
  clear() { this.age.fill(1); this.life.fill(1); }

  /** dt: seconds; wind: metres per second to the east and south; rate: how much faster than real time the picture runs. */
  update(dt: number, wind: { x: number; z: number }, rate: number) {
    this.spin = (this.spin + dt * 0.9) % 1;
    const e = this.frame.eye, A = this.a.array as Float32Array, X = this.bx.array as Float32Array, Y = this.by.array as Float32Array, step = Math.min(0.1, dt * Math.min(4, rate)), O = this.order;
    this.night.value = this.frame.night;
    let n = 0;
    for (let i = 0; i < MOST; i++) {
      if (this.age[i] >= this.life[i]) continue;
      const o = i * 3, k = this.kind[i];
      this.age[i] += step;
      if (k === 0) {
        // heavy drops fall and are carried off a little; where they land, mist flies up
        const drag = Math.exp(-step * 0.55), pull = 1 - Math.exp(-step * 0.5);
        this.v[o] += (wind.x - this.v[o]) * pull; this.v[o + 2] += (wind.z - this.v[o + 2]) * pull; this.v[o + 1] = Math.max(-19, this.v[o + 1] * drag - 9.8 * step);
      } else { const soft = 1 - Math.exp(-step * (k === 1 ? 1.4 : 0.5)); this.v[o] += (wind.x * 0.7 - this.v[o]) * soft; this.v[o + 2] += (wind.z * 0.7 - this.v[o + 2]) * soft; this.v[o + 1] += ((k === 1 ? -0.4 : 1.6) - this.v[o + 1]) * soft; }
      this.p[o] += this.v[o] * step; this.p[o + 1] += this.v[o + 1] * step; this.p[o + 2] += this.v[o + 2] * step;
      if (k === 0 && this.p[o + 1] < this.floor[i] + 1.5) {
        this.age[i] = this.life[i];
        if (this.rnd[i] < 0.3) this.add('mist', this.p[o], this.floor[i] + 2, this.p[o + 2], (Math.random() - 0.5) * 7, 1.5 + Math.random() * 2.5, (Math.random() - 0.5) * 7, 5 + Math.random() * 4, 2.4 + Math.random() * 1.6, this.floor[i], 0.5);
        continue;
      }
      const x = this.p[o] - e.x, y = this.p[o + 1] - e.y, z = this.p[o + 2] - e.z;
      this.depth[i] = x * x + y * y + z * z; O[n++] = i;
    }
    O.subarray(0, n).sort((a, b) => this.depth[b] - this.depth[a]);
    let q = 0;
    const put = (x: number, y: number, z: number, kind: number, w: THREE.Vector3, h: THREE.Vector3, al: number, r: number) => { const o = q++ * 4; A[o] = x; A[o + 1] = y; A[o + 2] = z; A[o + 3] = kind; X[o] = w.x; X[o + 1] = w.y; X[o + 2] = w.z; X[o + 3] = al; Y[o] = h.x; Y[o + 1] = h.y; Y[o + 2] = h.z; Y[o + 3] = r; };
    const { t, s, u } = this;
    for (let j = 0; j < n; j++) {
      const i = O[j], o = i * 3, x = this.p[o] - e.x, y = this.p[o + 1] - e.y, z = this.p[o + 2] - e.z, d = Math.sqrt(this.depth[i]), g = Math.min(1, this.age[i] / this.life[i]), k = this.kind[i];
      t.set(x, y, z).divideScalar(Math.max(d, 0.1));
      if (k === 0) {
        // drawn out along its way
        u.set(this.v[o], this.v[o + 1], this.v[o + 2]); const v = u.length(); u.divideScalar(Math.max(v, 0.1)); s.crossVectors(t, u).normalize();
        const old = Math.min(1, this.age[i] / 2), wide = this.size[i] * (0.45 + 1.25 * old);
        put(x, y, z, 0, s.multiplyScalar(wide), u.multiplyScalar(0.5 + v * 0.13), this.thick[i] * Math.min(1, this.age[i] * 9) * (0.62 - 0.3 * old), this.rnd[i]);
      } else {
        s.set(t.z, 0, -t.x).normalize(); u.crossVectors(t, s);
        const a = this.rnd[i] * 6.28 + g * (this.rnd[i] - 0.5), c = Math.cos(a), b = Math.sin(a), r = this.size[i] * (k === 1 ? 0.7 + 1.5 * g : 0.6 + 2.6 * g), al = this.thick[i] * (k === 1 ? 0.5 : 0.42) * Math.min(1, g * 9) * (1 - g) ** 1.4 * Math.min(1, d / (r * 2));
        put(x, y, z, k, new THREE.Vector3(s.x * c + u.x * b, s.y * c + u.y * b, s.z * c + u.z * b).multiplyScalar(r), new THREE.Vector3(u.x * c - s.x * b, u.y * c - s.y * b, u.z * c - s.z * b).multiplyScalar(r), al, this.rnd[i]);
      }
    }
    for (const c of this.discs) { s.set(c.r, 0, 0).applyQuaternion(c.q); u.set(0, 0, c.r).applyQuaternion(c.q); put(c.x - e.x, c.y - e.y, c.z - e.z, 3, s, u, c.k, (c.five ? 0.55 : 0) + 0.4 * this.spin); }
    this.discs.length = 0;
    this.mesh.visible = q > 0; this.geo.instanceCount = q;
    if (q) for (const b of [this.a, this.bx, this.by]) { b.clearUpdateRanges(); b.addUpdateRange(0, q * 4); b.needsUpdate = true; }
  }
  dispose() { this.geo.dispose(); this.mat.dispose(); }
}
