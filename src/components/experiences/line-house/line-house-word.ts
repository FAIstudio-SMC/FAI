/*
 * The word the house begins with, printed so that a pen can draw it: every point knows how deep it lies in its
 * stroke (an outline grows into solid ink by it) and which letter it belongs to (each inks as the pen passes).
 */
/** "Far" for the distance transform: finite, so two far cells never meet as Infinity − Infinity. */
const EDT_FAR = 1e20;

/** Squared distance transform of one row or column (Felzenszwalb & Huttenlocher), in place. */
function edt1d(f: Float64Array, n: number, d: Float64Array, v: Int32Array, z: Float64Array) {
  let k = 0;
  v[0] = 0;
  z[0] = -Infinity;
  z[1] = Infinity;
  for (let q = 1; q < n; q++) {
    let s = (f[q] + q * q - (f[v[k]] + v[k] * v[k])) / (2 * q - 2 * v[k]);
    while (s <= z[k]) {
      k--;
      s = (f[q] + q * q - (f[v[k]] + v[k] * v[k])) / (2 * q - 2 * v[k]);
    }
    k++;
    v[k] = q;
    z[k] = s;
    z[k + 1] = Infinity;
  }
  k = 0;
  for (let q = 0; q < n; q++) {
    while (z[k + 1] < q) k++;
    d[q] = (q - v[k]) * (q - v[k]) + f[v[k]];
  }
  for (let q = 0; q < n; q++) f[q] = d[q];
}

/** Squared distance from each cell to the nearest zero cell (a grid of 0 and EDT_FAR), in place. */
function edt2d(grid: Float64Array, w: number, h: number) {
  const n = Math.max(w, h);
  const f = new Float64Array(n);
  const d = new Float64Array(n);
  const v = new Int32Array(n);
  const z = new Float64Array(n + 1);
  for (let x = 0; x < w; x++) {
    for (let y = 0; y < h; y++) f[y] = grid[y * w + x];
    edt1d(f, h, d, v, z);
    for (let y = 0; y < h; y++) grid[y * w + x] = f[y];
  }
  for (let y = 0; y < h; y++) {
    const row = grid.subarray(y * w, y * w + w);
    f.set(row);
    edt1d(f, w, d, v, z);
    row.set(f.subarray(0, w));
  }
}

/**
 * One word, printed for the sheet: r its ink; g how deep each point lies inside
 * its strokes (an outline grows into poché by it); b where each glyph begins
 * (each inks as its pen passes). The ink starts `pad` pixels in.
 */
export async function printWord(text: string, family: string, fontPx: number) {
  const pad = 32;
  const ctx = document.createElement("canvas").getContext("2d", { willReadFrequently: true })!;
  const font = `300 ${fontPx}px ${family}`;
  await document.fonts?.load(font, text);
  ctx.font = font;
  const m = ctx.measureText(text);
  const ascent = Math.ceil(m.actualBoundingBoxAscent);
  const inkWidth = Math.ceil(m.actualBoundingBoxLeft + m.actualBoundingBoxRight);
  const W = inkWidth + pad * 2;
  const H = ascent + Math.ceil(m.actualBoundingBoxDescent) + pad * 2;
  ctx.canvas.width = W;
  ctx.canvas.height = H;
  ctx.font = font;
  ctx.fillStyle = "#000";
  ctx.textBaseline = "alphabetic";
  const x0 = pad + m.actualBoundingBoxLeft;
  ctx.fillText(text, x0, pad + ascent);
  // Where each glyph begins (kerning included): the text's width less its rest's.
  const total = ctx.measureText(text).width;
  const starts: number[] = [];
  for (let i = 0; i < text.length; i++) if (text[i] !== " ") starts.push(x0 + total - ctx.measureText(text.slice(i)).width);
  const glyphAt = new Uint8Array(W);
  for (let c = 0, g = 0; c < W; c++) {
    while (g + 1 < starts.length && starts[g + 1] <= c) g++;
    glyphAt[c] = Math.round((255 * starts[g]) / W);
  }
  // Depth: the distance to the nearest point outside the ink.
  const ink = ctx.getImageData(0, 0, W, H).data;
  const grid = new Float64Array(W * H);
  for (let i = 0; i < grid.length; i++) grid[i] = ink[i * 4 + 3] >= 128 ? EDT_FAR : 0;
  edt2d(grid, W, H);
  let deepest = 1;
  for (let i = 0; i < grid.length; i++) if (grid[i] > deepest) deepest = grid[i];
  const depthMax = Math.sqrt(deepest) - 0.5;
  // Rows bottom-up (a data texture is not flipped), so the shader samples it as it would a canvas.
  const data = new Uint8Array(new ArrayBuffer(W * H * 4));
  for (let y = 0; y < H; y++) {
    const row = (H - 1 - y) * W * 4;
    for (let x = 0; x < W; x++) {
      const o = row + x * 4;
      const d2 = grid[y * W + x];
      data[o] = ink[(y * W + x) * 4 + 3];
      data[o + 1] = d2 > 0 ? Math.round(255 * Math.min(1, (Math.sqrt(d2) - 0.5) / depthMax)) : 0;
      data[o + 2] = glyphAt[x];
      data[o + 3] = 255;
    }
  }
  return { data, width: W, height: H, pad, ascent, inkWidth, depthMax };
}
