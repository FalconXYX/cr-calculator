/* Our own model's forward pass in plain TypeScript: model.bin in, a label and a name end for every line out. */
import type { Item, Pred } from './glue.ts';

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
    /* Matrices are turned to input × output, so a product adds whole columns and can pass over inputs that are zero. */
    if (shape.length === 3) {
      /* A convolution is saved out × in × width; here in × offset × out, offset being where the input lands against the output. */
      const [o, i, k] = shape as [number, number, number], e = new Float32Array(size);
      for (let a = 0; a < o; a++) for (let b = 0; b < i; b++) for (let c = 0; c < k; c++) e[(b * k + k - 1 - c) * o + a] = d[(a * i + b) * k + c]!;
      out[name] = { d: e, shape: [o, k, i] };
    } else if (shape.length === 2 && name !== 'emb.weight') {
      const [o, i] = shape as [number, number], e = new Float32Array(size);
      for (let a = 0; a < o; a++) for (let b = 0; b < i; b++) e[b * o + a] = d[a * i + b]!;
      out[name] = { d: e, shape };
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

/* Four stretches of W, each times one number, added to y from `to`: nearly all the time goes here. */
function add4(y: Float32Array, to: number, len: number, W: Float32Array, p: number, q: number, r: number, s: number, a: number, b: number, c: number, d: number) {
  for (let i = 0; i < len; i++) y[to + i] = y[to + i]! + W[p + i]! * a + W[q + i]! * b + W[r + i]! * c + W[s + i]! * d;
}
/* The inputs that are not zero, filled up to a multiple of four with zeros. */
let at = new Int32Array(512), val = new Float32Array(512);
function nonzero(x: Float32Array, from: number, n: number): number {
  if (n + 4 > at.length) { at = new Int32Array(n + 4); val = new Float32Array(n + 4); }
  let k = 0;
  for (let i = 0; i < n; i++) { const v = x[from + i]!; if (v !== 0) { at[k] = i; val[k++] = v; } }
  while (k & 3) { at[k] = 0; val[k++] = 0; }
  return k;
}
/* y += W x for the k inputs just gathered: input i's column of W starts at from + i × stride and is len long. */
function addColumns(y: Float32Array, to: number, len: number, W: Float32Array, from: number, stride: number, k: number) {
  for (let i = 0; i < k; i += 4) {
    add4(y, to, len, W, from + at[i]! * stride, from + at[i + 1]! * stride, from + at[i + 2]! * stride, from + at[i + 3]! * stride, val[i]!, val[i + 1]!, val[i + 2]!, val[i + 3]!);
  }
}
/* y = W x + b for every row of x at once (rows × inputs, flat). */
function affine(x: Float32Array, inputs: number, W: Float32Array, b: Float32Array): Float32Array {
  const outputs = b.length, rows = x.length / inputs, y = new Float32Array(rows * outputs);
  for (let r = 0; r < rows; r++) {
    y.set(b, r * outputs);
    addColumns(y, r * outputs, outputs, W, 0, outputs, nonzero(x, r * inputs, inputs));
  }
  return y;
}
const relu = (y: Float32Array) => { for (let i = 0; i < y.length; i++) if (y[i]! < 0) y[i] = 0; return y; };

/* One input position's share of a convolution over n positions: in one stretch when the offsets are side by side. */
function spread(y: Float32Array, n: number, t: number, W: Float32Array, from: number, stride: number, k: number, out: number, gap: number, nz: number) {
  const half = (k - 1) / 2;
  if (gap === 1) {
    const lo = Math.max(0, half - t), hi = Math.min(k, n - t + half);
    addColumns(y, (t - half + lo) * out, (hi - lo) * out, W, from + lo * out, stride, nz);
  } else for (let d = 0; d < k; d++) {
    const u = t + (d - half) * gap;
    if (u >= 0 && u < n) addColumns(y, u * out, out, W, from + d * out, stride, nz);
  }
}
/* Same-length 1-d convolution, then ReLU. x is positions × channels, flat. */
function conv(x: Float32Array, w: T, b: T, gap = 1): Float32Array {
  const [out, k, inn] = w.shape as [number, number, number], n = x.length / inn;
  const y = new Float32Array(n * out);
  for (let t = 0; t < n; t++) y.set(b.d, t * out);
  for (let t = 0; t < n; t++) spread(y, n, t, w.d, 0, k * out, k, out, gap, nonzero(x, t * inn, inn));
  return relu(y);
}

/* The first convolution reads one character's embedding at a time, so what each character adds is worked out once. */
const tables = new WeakMap<Model, Float32Array>();
function first(m: Model, codes: number[]): Float32Array {
  const w = m['c1.weight']!, [out, k, inn] = w.shape as [number, number, number], E = m['emb.weight']!, size = k * out;
  let table = tables.get(m);
  if (!table) {
    table = new Float32Array(E.shape[0]! * size);
    for (let c = 0; c < E.shape[0]!; c++) addColumns(table, c * size, size, w.d, 0, size, nonzero(E.d, c * inn, inn));
    tables.set(m, table);
  }
  const n = codes.length, half = (k - 1) / 2, y = new Float32Array(n * out), b = m['c1.bias']!.d;
  for (let t = 0; t < n; t++) y.set(b, t * out);
  for (let t = 0; t < n; t++) {
    const lo = Math.max(0, half - t), hi = Math.min(k, n - t + half), to = (t - half + lo) * out, from = codes[t]! * size + lo * out;
    for (let i = 0; i < (hi - lo) * out; i++) y[to + i] = y[to + i]! + table[from + i]!;
  }
  return relu(y);
}

/* PyTorch's GRU: gates in the order reset, update, new. x is lines × inputs, flat; the input products are done in one go. */
function gru(x: Float32Array, lines: number, m: Model, name: string, backward: boolean): Float32Array {
  const tail = '_l0';
  const wi = m[`${name}.weight_ih${tail}`]!, wh = m[`${name}.weight_hh${tail}`]!.d, bh = m[`${name}.bias_hh${tail}`]!.d;
  const H = wi.shape[0]! / 3;
  const input = affine(x, x.length / lines, wi.d, m[`${name}.bias_ih${tail}`]!.d);
  const out = new Float32Array(lines * H), h = new Float32Array(H), g = new Float32Array(3 * H);
  for (let s = 0; s < lines; s++) {
    const line = backward ? lines - 1 - s : s, from = line * 3 * H;
    g.set(bh);
    addColumns(g, 0, 3 * H, wh, 0, 3 * H, nonzero(h, 0, H));
    for (let i = 0; i < H; i++) {
      const r = 1 / (1 + Math.exp(-(input[from + i]! + g[i]!))), z = 1 / (1 + Math.exp(-(input[from + H + i]! + g[H + i]!)));
      h[i] = (1 - z) * Math.tanh(input[from + 2 * H + i]! + r * g[2 * H + i]!) + z * h[i]!;
    }
    out.set(h, line * H);
  }
  return out;
}
function bigru(x: Float32Array, lines: number, m: Model, layer: number): Float32Array {
  const f = gru(x, lines, m, `f${layer}`, false), b = gru(x, lines, m, `b${layer}`, true), H = f.length / lines;
  const y = new Float32Array(lines * 2 * H);
  for (let i = 0; i < lines; i++) { y.set(f.subarray(i * H, (i + 1) * H), 2 * i * H); y.set(b.subarray(i * H, (i + 1) * H), (2 * i + 1) * H); }
  return y;
}
const argmax = (a: ArrayLike<number>) => { let at = 0; for (let i = 1; i < a.length; i++) if (a[i]! > a[at]!) at = i; return at; };

/* Where the name ends: three convolutions over the line's characters, each character joined with the line's context.
   The context is the same at every character, so its share of the first convolution is worked out once. */
function nameEnd(m: Model, c2: Float32Array, C: number, n: number, context: Float32Array): number {
  const w = m['n1.weight']!, [out, k] = w.shape as [number, number, number], half = (k - 1) / 2, stride = k * out;
  const share = new Float32Array(stride);
  addColumns(share, 0, stride, w.d, C * stride, stride, nonzero(context, 0, context.length));
  const h1 = new Float32Array(n * out), bias = m['n1.bias']!.d;
  for (let u = 0; u < n; u++) {
    h1.set(bias, u * out);
    for (let d = 0; d < k; d++) {
      const t = u - (d - half);
      if (t >= 0 && t < n) for (let o = 0; o < out; o++) h1[u * out + o] = h1[u * out + o]! + share[d * out + o]!;
    }
  }
  for (let t = 0; t < n; t++) spread(h1, n, t, w.d, 0, stride, k, out, 1, nonzero(c2, t * C, C));
  const h = conv(conv(relu(h1), m['n2.weight']!, m['n2.bias']!, 2), m['n3.weight']!, m['n3.bias']!, 4);
  return argmax(affine(h, h.length / n, m['end.weight']!.d, m['end.bias']!.d)) + 1;
}

export interface Out extends Pred { p: number }
export function sort(m: Model, list: Item[]): Out[] {
  if (!list.length) return [];
  const feats = features(list), N = list.length;
  const C = m['c2.weight']!.shape[0]!, width = 4 * C + feats[0]!.length;
  const pooled = new Float32Array(N * width);
  const lines = list.map((l, i) => {
    const all = [...l.t];
    const chars = all.length > 128 ? [...all.slice(0, 96), ...all.slice(-32)] : all;
    const c2 = conv(first(m, chars.map(code)), m['c2.weight']!, m['c2.bias']!);
    const row = i * width;
    for (let t = 0; t < chars.length; t++) for (let k = 0; k < C; k++) { const v = c2[t * C + k]!; if (v > pooled[row + k]!) pooled[row + k] = v; pooled[row + C + k] = pooled[row + C + k]! + v / chars.length; }
    pooled.set(c2.subarray(0, C), row + 2 * C);
    pooled.set(c2.subarray(c2.length - C), row + 3 * C);
    pooled.set(feats[i]!, row + 4 * C);
    return { c2, total: all.length };
  });
  const v = relu(affine(pooled, width, m['proj.weight']!.d, m['proj.bias']!.d));
  const ctx = bigru(bigru(v, N, m, 0), N, m, 1), R = ctx.length / N;
  const labels = affine(ctx, R, m['label.weight']!.d, m['label.bias']!.d), L = labels.length / N;
  return lines.map((l, i) => {
    const logits = labels.subarray(i * L, (i + 1) * L), y = argmax(logits);
    const top = logits[y]!;
    const p = 1 / logits.reduce((a, v) => a + Math.exp(v - top), 0);
    const end = y < 6 ? nameEnd(m, l.c2, C, Math.min(100, l.total), affine(ctx.subarray(i * R, (i + 1) * R), R, m['ctx.weight']!.d, m['ctx.bias']!.d)) : 0;
    return { y, end, p };
  });
}
