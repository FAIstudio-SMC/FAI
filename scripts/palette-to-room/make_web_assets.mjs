/*
 * Palette to Room, still life I: turns the Cycles outputs into the prototype's web assets.
 *
 *   node scripts/palette-to-room/make_web_assets.mjs plate <render dir>
 *     still-life.png → public/lab/palette-to-room/still-life.webp; the wall mask → wall-mask.png (alpha);
 *     prints the velvet's crop (from its mask) and the --region to render the brushed variants with.
 *   node scripts/palette-to-room/make_web_assets.mjs velvet <render dir> x y w h
 *     velvet-light.png / velvet-dark.png (the region renders) → webp, registered against the plate
 *     (the offset that best matches the plate outside the velvet), plus the rest crop and its mask.
 */
import fs from "node:fs";
import path from "node:path";

import sharp from "sharp";

const OUT = path.resolve("public/lab/palette-to-room");
const [mode, dir, ...rest] = process.argv.slice(2);
const src = (name) => path.join(dir, name);
const mask = (label) => {
  const hit = fs.readdirSync(dir).find((f) => f.startsWith(`still-life-${label}-mask`) && f.endsWith(".png"));
  if (!hit) throw new Error(`no ${label} mask in ${dir}`);
  return src(hit);
};
fs.mkdirSync(OUT, { recursive: true });

async function grey(file) {
  const { data, info } = await sharp(file).greyscale().raw().toBuffer({ resolveWithObject: true });
  return { data, width: info.width, height: info.height };
}

/** A white image whose alpha is the mask (CSS masks read alpha). */
async function alphaMask(file, width, out) {
  const g = await sharp(file).greyscale().resize({ width }).raw().toBuffer({ resolveWithObject: true });
  await sharp({ create: { width: g.info.width, height: g.info.height, channels: 3, background: "#ffffff" } })
    .joinChannel(g.data, { raw: { width: g.info.width, height: g.info.height, channels: 1 } })
    .png({ compressionLevel: 9 })
    .toFile(out);
}

if (mode === "plate") {
  const meta = await sharp(src("still-life.png")).metadata();
  await sharp(src("still-life.png")).toColourspace("srgb").webp({ quality: 90, effort: 6 }).toFile(path.join(OUT, "still-life.webp"));
  await alphaMask(mask("wall"), 1280, path.join(OUT, "wall-mask.png"));

  // The velvet's bounds, padded for the brush's feather, on even pixels.
  const v = await grey(mask("velvet"));
  let x0 = v.width, y0 = v.height, x1 = 0, y1 = 0;
  for (let y = 0; y < v.height; y++)
    for (let x = 0; x < v.width; x++)
      if (v.data[y * v.width + x] > 8) {
        x0 = Math.min(x0, x); x1 = Math.max(x1, x);
        y0 = Math.min(y0, y); y1 = Math.max(y1, y);
      }
  const pad = 24;
  x0 = Math.max(0, (x0 - pad) & ~1); y0 = Math.max(0, (y0 - pad) & ~1);
  x1 = Math.min(meta.width, (x1 + pad + 1 + 1) & ~1); y1 = Math.min(meta.height, (y1 + pad + 1 + 1) & ~1);
  const W = meta.width, H = meta.height;
  console.log(JSON.stringify({ velvet: { x: x0, y: y0, width: x1 - x0, height: y1 - y0 } }));
  // Blender's border is in fractions from the bottom left.
  console.log(`--region ${x0 / W},${x1 / W},${1 - y1 / H},${1 - y0 / H}`);
} else if (mode === "velvet") {
  const [x, y, w, h] = rest.map(Number);
  const plate = await sharp(src("still-life.png")).toColourspace("srgb").removeAlpha().raw().toBuffer({ resolveWithObject: true });
  const vm = await grey(mask("velvet"));
  const variant = async (name) =>
    sharp(src(name)).toColourspace("srgb").removeAlpha().raw().toBuffer({ resolveWithObject: true });
  const dark = await variant("velvet-dark.png");
  const vw = dark.info.width, vh = dark.info.height;
  // Registration: compare the variant with the plate where neither the velvet nor its reflections are.
  let best = { dx: 0, dy: 0, err: Infinity };
  for (let dy = -2; dy <= 2; dy++)
    for (let dx = -2; dx <= 2; dx++) {
      let err = 0, n = 0;
      for (let j = 4; j < vh - 4; j += 2)
        for (let i = 4; i < vw - 4; i += 2) {
          const px = x + dx + i, py = y + dy + j;
          if (vm.data[py * vm.width + px] > 0) continue;
          const a = (py * plate.info.width + px) * 3, b = (j * vw + i) * 3;
          err += Math.abs(plate.data[a] - dark.data[b]) + Math.abs(plate.data[a + 1] - dark.data[b + 1]) + Math.abs(plate.data[a + 2] - dark.data[b + 2]);
          n++;
        }
      err /= n;
      if (err < best.err) best = { dx, dy, err };
    }
  const rx = x + best.dx, ry = y + best.dy;
  console.log(JSON.stringify({ registration: best, crop: { x: rx, y: ry, width: vw, height: vh }, asked: { width: w, height: h } }));
  const region = { left: rx, top: ry, width: vw, height: vh };
  await sharp(src("still-life.png")).toColourspace("srgb").extract(region).webp({ quality: 92 }).toFile(path.join(OUT, "velvet-rest.webp"));
  for (const name of ["velvet-light", "velvet-dark"])
    await sharp(src(`${name}.png`)).toColourspace("srgb").removeAlpha().webp({ quality: 92 }).toFile(path.join(OUT, `${name}.webp`));
  await sharp(mask("velvet")).greyscale().extract(region).blur(0.8).png({ compressionLevel: 9 }).toFile(path.join(OUT, "velvet-mask.png"));
} else {
  console.error("mode: plate | velvet");
  process.exit(1);
}
