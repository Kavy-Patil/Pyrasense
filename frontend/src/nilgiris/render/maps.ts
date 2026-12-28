// Pictures the shaders need that are made here or filled piece by piece.
import * as THREE from 'three';
import { NOISE, noiseBytes } from '../noise';

/** Soft random patterns that repeat without a seam: three cloudy ones and, in the fourth channel, round tree crowns. */
export function noiseMap(): THREE.DataTexture {
  const N = NOISE;
  const t = new THREE.DataTexture(noiseBytes(), N, N, THREE.RGBAFormat);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.magFilter = THREE.LinearFilter; t.minFilter = THREE.LinearMipmapLinearFilter; t.generateMipmaps = true; t.anisotropy = 4;
  t.needsUpdate = true;
  return t;
}

/** Many equally sized pictures in one texture. Space is reserved once and layers are copied in as they arrive. */
export class Stack {
  readonly tex: THREE.DataArrayTexture;
  readonly w: number;
  readonly h: number;
  constructor(w: number, h: number, layers: number, o: { srgb?: boolean; aniso?: number; repeat?: boolean } = {}) {
    this.w = w; this.h = h;
    const t = (this.tex = new THREE.DataArrayTexture(null, w, h, layers));
    if (o.srgb) t.colorSpace = THREE.SRGBColorSpace;
    if (o.repeat) t.wrapS = t.wrapT = THREE.RepeatWrapping;
    t.minFilter = THREE.LinearMipmapLinearFilter; t.magFilter = THREE.LinearFilter; t.generateMipmaps = true;
    t.anisotropy = o.aniso ?? 4;
    t.source.dataReady = false; // reserve only
    t.needsUpdate = true;
  }
  /** Copies pictures into a layer: the full size first, then each half size. */
  put(r: THREE.WebGLRenderer, layer: number, levels: (ImageBitmap | Uint8Array)[]) {
    const gl = this.bind(r);
    let w = this.w, h = this.h;
    levels.forEach((img, l) => {
      if (img instanceof Uint8Array) gl.texSubImage3D(gl.TEXTURE_2D_ARRAY, l, 0, 0, layer, w, h, 1, gl.RGBA, gl.UNSIGNED_BYTE, img);
      else gl.texSubImage3D(gl.TEXTURE_2D_ARRAY, l, 0, 0, layer, w, h, 1, gl.RGBA, gl.UNSIGNED_BYTE, img);
      w = Math.max(1, w >> 1); h = Math.max(1, h >> 1);
    });
    r.state.unbindTexture();
  }
  /** Makes the smaller sizes of every layer on the graphics card. */
  shrink(r: THREE.WebGLRenderer) {
    const gl = this.bind(r);
    gl.generateMipmap(gl.TEXTURE_2D_ARRAY);
    r.state.unbindTexture();
  }
  private bind(r: THREE.WebGLRenderer): WebGL2RenderingContext {
    const gl = r.getContext() as WebGL2RenderingContext;
    r.initTexture(this.tex);
    r.state.activeTexture(gl.TEXTURE0);
    r.state.bindTexture(gl.TEXTURE_2D_ARRAY, (r.properties.get(this.tex) as { __webglTexture: WebGLTexture }).__webglTexture);
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
    gl.pixelStorei(gl.UNPACK_COLORSPACE_CONVERSION_WEBGL, gl.NONE);
    gl.pixelStorei(gl.UNPACK_ALIGNMENT, 4); gl.pixelStorei(gl.UNPACK_ROW_LENGTH, 0); gl.pixelStorei(gl.UNPACK_SKIP_ROWS, 0); gl.pixelStorei(gl.UNPACK_SKIP_PIXELS, 0);
    return gl;
  }
  dispose() { this.tex.dispose(); }
}

const RAW = { premultiplyAlpha: 'none', colorSpaceConversion: 'none' } as const;
export async function fetchBlob(url: string): Promise<Blob> {
  const r = await fetch(url);
  if (!r.ok) throw new Error(`${url}: ${r.status}`);
  return r.blob();
}
/** A picture and all its half sizes, made off the main thread. */
export async function withSizes(b: Blob, w: number, h: number): Promise<ImageBitmap[]> {
  const jobs: Promise<ImageBitmap>[] = [createImageBitmap(b, RAW)];
  for (let x = w >> 1, y = h >> 1; ; x >>= 1, y >>= 1) {
    const last = x <= 1 && y <= 1;
    jobs.push(createImageBitmap(b, { ...RAW, resizeWidth: Math.max(1, x), resizeHeight: Math.max(1, y), resizeQuality: 'medium' }));
    if (last) break;
  }
  return Promise.all(jobs);
}
/** Cuts a tall picture into its square layers. */
export async function cutLayers(url: string, size: number, layers: number): Promise<ImageBitmap[]> {
  const b = await fetchBlob(url);
  const all = await createImageBitmap(b, RAW);
  const out = await Promise.all(Array.from({ length: layers }, (_, i) => createImageBitmap(all, 0, i * size, size, size, RAW)));
  all.close();
  return out;
}
