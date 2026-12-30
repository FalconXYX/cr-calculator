/* The sorter's forward pass in plain TypeScript: model.bin in, a label and a name end for every line out. */
import type { Item, Pred } from './lib.ts';

interface T { d: Float32Array; shape: number[] }
export type Model = Record<string, T>;

/* model.bin: u32 header length, JSON header, then per tensor either int8 values with one float32 scale per row, or float32 values. */
export function load(buf: ArrayBuffer): Model {
  const n = new DataView(buf).getUint32(0, true);
  const head: { name: string; shape: number[]; q: boolean }[] = JSON.parse(new TextDecoder().decode(new Uint8Array(buf, 4, n)));
  const view = new DataView(buf);
  let at = 4 + n;
  const float = () => { const v = view.getFloat32(at, true); at += 4; return v; };
  const out: Model = {};
  for (const { name, shape, q } of head) {
    const size = shape.reduce((a, b) => a * b, 1), d = new Float32Array(size);
    if (q) {
      const rows = shape[0]!, per = size / rows;
      const scale = Array.from({ length: rows }, float);
      for (let i = 0; i < size; i++) d[i] = view.getInt8(at + i) * scale[Math.floor(i / per)]!;
      at += size;
    } else for (let i = 0; i < size; i++) d[i] = float();
    if (shape.length === 3) {
      /* A convolution is saved out × in × width; width before in keeps the inner loop contiguous. */
      const [o, i, k] = shape as [number, number, number], e = new Float32Array(size);
      for (let a = 0; a < o; a++) for (let b = 0; b < i; b++) for (let c = 0; c < k; c++) e[(a * k + c) * i + b] = d[(a * i + b) * k + c]!;
      out[name] = { d: e, shape: [o, k, i] };
    } else out[name] = { d, shape };
  }
  return out;
}

const EXTRA = '’‘“”–—•·×−…';
const code = (c: string): number => { const n = c.codePointAt(0)!; if (n < 128) return n; const i = EXTRA.indexOf(c); return i >= 0 ? 128 + i : 141; };

export function features(list: Item[]): number[][] {
  const lens = list.map((l) => [...l.t].length);
  const max = Math.max(1, ...lens);
  return list.map((l, i) => {
    const letters = l.t.replace(/[^A-Za-z]/g, ''), n = lens[i]!;
    return [n / max, Math.min(n, 200) / 100, l.blank, /^[A-Z]/.test(l.t) ? 1 : 0, letters.replace(/[^A-Z]/g, '').length / Math.max(1, letters.length),
      l.t.replace(/[^0-9]/g, '').length / Math.max(1, n), /[.!?]$/.test(l.t) ? 1 : 0, l.t.endsWith(':') ? 1 : 0, Math.min(l.t.split(/\s+/).length, 40) / 20,
      i === 0 ? 1 : 0, i / list.length];
  });
}

/* Four rows of W (each `step` apart) times the same stretch of x, added into y[to..to+3]: nearly all the time goes here.
   Sharing each read of x between four sums is what makes it quick in plain JavaScript. */
function dot4(W: Float32Array, at: number, step: number, x: Float32Array, from: number, n: number, y: Float32Array, to: number) {
  let a = 0, b = 0, c = 0, d = 0;
  const p = at + step, q = p + step, r = q + step;
  let i = 0;
  for (; i + 1 < n; i += 2) {
    const v = x[from + i]!, u = x[from + i + 1]!;
    a += W[at + i]! * v + W[at + i + 1]! * u; b += W[p + i]! * v + W[p + i + 1]! * u; c += W[q + i]! * v + W[q + i + 1]! * u; d += W[r + i]! * v + W[r + i + 1]! * u;
  }
  if (i < n) { const v = x[from + i]!; a += W[at + i]! * v; b += W[p + i]! * v; c += W[q + i]! * v; d += W[r + i]! * v; }
  y[to] = y[to]! + a; y[to + 1] = y[to + 1]! + b; y[to + 2] = y[to + 2]! + c; y[to + 3] = y[to + 3]! + d;
}
/* out = W x + b, W given as rows × x.length starting at row `from`. Every layer's row count divides by four, but for the two small heads. */
function affine(out: Float32Array, W: Float32Array, x: Float32Array, b: Float32Array, from: number) {
  const m = x.length;
  let r = 0;
  for (; r + 3 < out.length; r += 4) {
    out[r] = b[from + r]!; out[r + 1] = b[from + r + 1]!; out[r + 2] = b[from + r + 2]!; out[r + 3] = b[from + r + 3]!;
    dot4(W, (from + r) * m, m, x, 0, m, out, r);
  }
  for (; r < out.length; r++) { let s = b[from + r]!; for (let i = 0; i < m; i++) s += W[(from + r) * m + i]! * x[i]!; out[r] = s; }
}

/* Same-length 1-d convolution over a line's characters, then ReLU. x is characters × channels, flat. */
function conv(x: Float32Array, w: T, b: T, gap = 1): Float32Array {
  const [out, k, inn] = w.shape as [number, number, number], half = (k - 1) / 2, n = x.length / inn;
  const y = new Float32Array(n * out);
  for (let t = 0; t < n; t++) {
    const row = t * out;
    y.set(b.d, row);
    for (let o = 0; o < out; o += 4) {
      if (gap === 1) {
        /* Neighbouring characters sit side by side in x, so the whole window is one run. */
        const lo = Math.max(0, half - t), hi = Math.min(k, n - t + half);
        dot4(w.d, (o * k + lo) * inn, k * inn, x, (t - half + lo) * inn, (hi - lo) * inn, y, row + o);
      } else for (let j = 0; j < k; j++) {
        const at = t + (j - half) * gap;
        if (at >= 0 && at < n) dot4(w.d, (o * k + j) * inn, k * inn, x, at * inn, inn, y, row + o);
      }
    }
    for (let o = 0; o < out; o++) if (y[row + o]! < 0) y[row + o] = 0;
  }
  return y;
}

/* PyTorch's GRU: gates in the order reset, update, new. */
function gru(x: Float32Array[], m: Model, name: string): Float32Array[] {
  const tail = '_l0';
  const wi = m[`${name}.weight_ih${tail}`]!, wh = m[`${name}.weight_hh${tail}`]!.d, bi = m[`${name}.bias_ih${tail}`]!.d, bh = m[`${name}.bias_hh${tail}`]!.d;
  const H = wi.shape[0]! / 3;
  let h: Float32Array = new Float32Array(H);
  const out: Float32Array[] = new Array(x.length);
  const xr = new Float32Array(H), xz = new Float32Array(H), xn = new Float32Array(H), hr = new Float32Array(H), hz = new Float32Array(H), hn = new Float32Array(H);
  for (let s = 0; s < x.length; s++) {
    const v = x[s]!;
    affine(xr, wi.d, v, bi, 0); affine(xz, wi.d, v, bi, H); affine(xn, wi.d, v, bi, 2 * H);
    affine(hr, wh, h, bh, 0); affine(hz, wh, h, bh, H); affine(hn, wh, h, bh, 2 * H);
    const next = new Float32Array(H);
    for (let i = 0; i < H; i++) {
      const r = 1 / (1 + Math.exp(-(xr[i]! + hr[i]!))), z = 1 / (1 + Math.exp(-(xz[i]! + hz[i]!)));
      next[i] = (1 - z) * Math.tanh(xn[i]! + r * hn[i]!) + z * h[i]!;
    }
    h = next; out[s] = next;
  }
  return out;
}
const join = (a: Float32Array, b: Float32Array) => { const y = new Float32Array(a.length + b.length); y.set(a); y.set(b, a.length); return y; };
const bigru = (x: Float32Array[], m: Model, layer: number) => { const b = gru([...x].reverse(), m, `b${layer}`).reverse(); return gru(x, m, `f${layer}`).map((f, i) => join(f, b[i]!)); };
const linear = (x: Float32Array, m: Model, name: string) => { const y = new Float32Array(m[`${name}.weight`]!.shape[0]!); affine(y, m[`${name}.weight`]!.d, x, m[`${name}.bias`]!.d, 0); return y; };
const argmax = (a: ArrayLike<number>) => { let at = 0; for (let i = 1; i < a.length; i++) if (a[i]! > a[at]!) at = i; return at; };

export interface Out extends Pred { p: number }
export function sort(m: Model, list: Item[]): Out[] {
  if (!list.length) return [];
  const feats = features(list), E = m['emb.weight']!, dim = E.shape[1]!;
  const lines = list.map((l, i) => {
    const all = [...l.t];
    const chars = all.length > 128 ? [...all.slice(0, 96), ...all.slice(-32)] : all;
    const emb = new Float32Array(chars.length * dim);
    chars.forEach((c, k) => emb.set(E.d.subarray(code(c) * dim, (code(c) + 1) * dim), k * dim));
    const c2 = conv(conv(emb, m['c1.weight']!, m['c1.bias']!), m['c2.weight']!, m['c2.bias']!);
    const C = c2.length / chars.length, max = new Float32Array(C), mean = new Float32Array(C);
    for (let t = 0; t < chars.length; t++) for (let k = 0; k < C; k++) { const v = c2[t * C + k]!; if (v > max[k]!) max[k] = v; mean[k]! += v / chars.length; }
    const vec = join(join(join(join(max, mean), c2.subarray(0, C)), c2.subarray(c2.length - C)), Float32Array.from(feats[i]!));
    return { c2, v: linear(vec, m, 'proj').map((z) => Math.max(0, z)), total: all.length };
  });
  const ctx = bigru(bigru(lines.map((l) => l.v), m, 0), m, 1);
  return lines.map((l, i) => {
    const logits = linear(ctx[i]!, m, 'label'), y = argmax(logits);
    const top = logits[y]!;
    const p = 1 / logits.reduce((a, v) => a + Math.exp(v - top), 0);
    let end = 0;
    if (y < 6) {
      const c = linear(ctx[i]!, m, 'ctx');
      const n = Math.min(100, l.total), C = l.c2.length / Math.min(128, l.total);
      const x = new Float32Array(n * (C + c.length));
      for (let t = 0; t < n; t++) { x.set(l.c2.subarray(t * C, (t + 1) * C), t * (C + c.length)); x.set(c, t * (C + c.length) + C); }
      const h = [1, 2, 4].reduce((v, gap, k) => conv(v, m[`n${k + 1}.weight`]!, m[`n${k + 1}.bias`]!, gap), x);
      const H = h.length / n;
      end = argmax(Array.from({ length: n }, (_, t) => linear(h.subarray(t * H, (t + 1) * H), m, 'end')[0]!)) + 1;
    }
    return { y, end, p };
  });
}
