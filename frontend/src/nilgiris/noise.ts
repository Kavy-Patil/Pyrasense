// The noise that makes edges ragged: clouds, smoke, the front of a fire. The graphics card reads it as a picture (render/maps.ts);
// where the processor has to know the very same edge (front.ts), it reads it here. No three.js, so that the 2D map can use it, too.

/** Side of the noise picture in pixels. */
export const NOISE = 512;
let made: Uint8Array | null = null;
/** Four kinds of noise, 0 to 255, that repeat without a seam. Made once. */
export function noiseBytes(): Uint8Array {
  if (made) return made;
  const N = NOISE, out = new Uint8Array(N * N * 4), f = new Float32Array(N * N);
  let s = 90217;
  const rnd = () => { s = (Math.imul(s, 1664525) + 1013904223) >>> 0; return s / 4294967296; };
  for (let c = 0; c < 3; c++) {
    f.fill(0);
    let cells = c === 2 ? 8 : 4, amp = 1, lo = 1e9, hi = -1e9;
    for (let o = 0; o < 6; o++, cells *= 2, amp *= 0.55) {
      const g = new Float32Array(cells * cells).map(() => rnd() * 2 - 1), k = cells / N;
      const at = new Int32Array(N), nx = new Int32Array(N), w = new Float32Array(N);
      for (let i = 0; i < N; i++) { const u = i * k, a = Math.floor(u), t = u - a; at[i] = a; nx[i] = (a + 1) % cells; w[i] = t * t * t * (t * (t * 6 - 15) + 10); }
      for (let y = 0; y < N; y++) {
        const r0 = at[y] * cells, r1 = nx[y] * cells, v = w[y];
        for (let x = 0; x < N; x++) {
          const a = at[x], b = nx[x], u = w[x], p = g[r0 + a] + (g[r0 + b] - g[r0 + a]) * u, q = g[r1 + a] + (g[r1 + b] - g[r1 + a]) * u;
          f[y * N + x] += (p + (q - p) * v) * amp;
        }
      }
    }
    for (const v of f) { if (v < lo) lo = v; if (v > hi) hi = v; }
    for (let i = 0; i < N * N; i++) out[i * 4 + c] = ((f[i] - lo) / (hi - lo)) * 255;
  }
  const C = 24, cell = N / C, px = new Float32Array(C * C), py = new Float32Array(C * C), pr = new Float32Array(C * C), pl = new Float32Array(C * C);
  for (let i = 0; i < C * C; i++) { px[i] = 0.12 + rnd() * 0.76; py[i] = 0.12 + rnd() * 0.76; pr[i] = 0.62 + rnd() * 0.34; pl[i] = 0.6 + rnd() * 0.4; }
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
    const u = x / cell, v = y / cell, a = Math.floor(u), b = Math.floor(v);
    let m = 0;
    for (let j = -1; j <= 1; j++) for (let i = -1; i <= 1; i++) {
      const k = ((b + j + C) % C) * C + ((a + i + C) % C), dx = u - a - i - px[k], dy = v - b - j - py[k], d = (dx * dx + dy * dy) / (pr[k] * pr[k]);
      if (d < 1) m = Math.max(m, Math.sqrt(1 - d) * pl[k]);
    }
    out[(y * N + x) * 4 + 3] = m * 255;
  }
  return (made = out);
}
/** The same picture at half the size, a quarter and so on: seen from afar the graphics card reads those, and fine detail is gone. */
const small: Uint8Array[] = [];
function half(l: number): Uint8Array {
  if (!small.length) small.push(noiseBytes());
  while (small.length <= l) {
    const P = small[small.length - 1], S = NOISE >> (small.length - 1), H = S >> 1, out = new Uint8Array(H * H * 4);
    for (let y = 0; y < H; y++) for (let x = 0; x < H; x++) for (let c = 0; c < 4; c++) { const o = (y * 2 * S + x * 2) * 4 + c; out[(y * H + x) * 4 + c] = Math.round((P[o] + P[o + 4] + P[o + S * 4] + P[o + S * 4 + 4]) / 4); }
    small.push(out);
  }
  return small[l];
}
/** One kind of noise (c: 0 to 2) at a place counted in pictures, as the graphics card reads it: 0 to 1. far: how often the picture is halved for that, 0 from close by. */
export function noiseAt(u: number, v: number, c: number, far = 0): number {
  if (far > 0) { const l = Math.min(7, Math.floor(far)), k = Math.min(1, far - l); return read(l, u, v, c) * (1 - k) + (k > 0 ? read(l + 1, u, v, c) * k : 0); }
  return read(0, u, v, c);
}
function read(level: number, u: number, v: number, c: number): number {
  const D = half(level), N = NOISE >> level, x = (u - Math.floor(u)) * N - 0.5, y = (v - Math.floor(v)) * N - 0.5, x0 = Math.floor(x), y0 = Math.floor(y), a = x - x0, b = y - y0, M = N - 1;
  const l = x0 & M, r = (x0 + 1) & M, t = (y0 & M) * N, d = ((y0 + 1) & M) * N;
  return ((D[(t + l) * 4 + c] * (1 - a) + D[(t + r) * 4 + c] * a) * (1 - b) + (D[(d + l) * 4 + c] * (1 - a) + D[(d + r) * 4 + c] * a) * b) / 255;
}
