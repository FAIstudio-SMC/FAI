/**
 * Line House: the finale photograph, for the web.
 *
 *   node scripts/line-to-place/finale_web.mjs <render dir> [--name finale] [--out public/lab/line-to-place/finale]
 *
 * Reads what render_finale.py wrote with --window and --depth (<name>.png, <name>-depth.png,
 * <name>.json: an overscan of the image plane, wider and taller than any screen's view from
 * the station) and writes:
 *
 *   photo.webp           the whole image (landscape screens)
 *   photo-portrait.webp  its middle, for portrait screens (a smaller download)
 *   depth.webp           distance on a log scale, median-filtered and halved: it only
 *                        orders the photograph's arrival
 *   photo.json           the station, and the window of the image plane each file covers
 *                        (tangents of the view: x0, x1, y0, y1)
 */
import { mkdir, readFile, stat, writeFile } from "node:fs/promises";
import path from "node:path";
import sharp from "sharp";

const args = process.argv.slice(2);
const opt = (key, fallback) => (args.includes(key) ? args[args.indexOf(key) + 1] : fallback);
const src = args[0];
if (!src || src.startsWith("--")) {
  console.error("usage: node scripts/line-to-place/finale_web.mjs <render dir> [--name finale] [--out <dir>]");
  process.exit(1);
}
const name = opt("--name", "finale");
const out = path.resolve(opt("--out", "public/lab/line-to-place/finale"));
/** The tangents every portrait screen (aspect < 0.9) sees from the station, with a margin. */
const PORTRAIT_X = [-0.63, 0.76];

const meta = JSON.parse(await readFile(path.join(src, `${name}.json`), "utf8"));
const [x0, x1, y0, y1] = meta.window;
const [W, H] = meta.size;
const round = (v) => Math.round(v * 1e5) / 1e5;
const tanX = (px) => round(x0 + ((x1 - x0) * px) / W);

await mkdir(out, { recursive: true });
const photo = sharp(path.join(src, `${name}.png`)).removeAlpha();
const webp = { quality: 82, effort: 6, smartSubsample: true };

await photo.clone().webp(webp).toFile(path.join(out, "photo.webp"));

const left = Math.floor(((PORTRAIT_X[0] - x0) / (x1 - x0)) * W);
const right = Math.ceil(((PORTRAIT_X[1] - x0) / (x1 - x0)) * W);
await photo
  .clone()
  .extract({ left, top: 0, width: right - left, height: H })
  .webp(webp)
  .toFile(path.join(out, "photo-portrait.webp"));

// Glass and the sheer leave speckles in the depth (transparency at low samples): a median
// filter takes them out before it is halved.
await sharp(path.join(src, meta.depth.file))
  .greyscale()
  .median(5)
  .resize(Math.round(W / 2), Math.round(H / 2), { kernel: "linear" })
  .webp({ quality: 90, effort: 6 })
  .toFile(path.join(out, "depth.webp"));

const description = {
  station: meta.station,
  az: meta.az,
  el: meta.el,
  window: meta.window,
  images: {
    landscape: { file: "photo.webp", window: meta.window },
    portrait: { file: "photo-portrait.webp", window: [tanX(left), tanX(right), y0, y1] },
  },
  depth: { file: "depth.webp", window: meta.window, near: meta.depth.near, far: meta.depth.far },
};
await writeFile(path.join(out, "photo.json"), JSON.stringify(description, null, 2) + "\n");

for (const file of ["photo.webp", "photo-portrait.webp", "depth.webp"]) {
  const m = await sharp(path.join(out, file)).metadata();
  console.log(`${file}: ${m.width}x${m.height}, ${((await stat(path.join(out, file))).size / 1024).toFixed(0)} KB`);
}
console.log(`photo.json: portrait window x ${description.images.portrait.window.slice(0, 2).join(" .. ")}`);
