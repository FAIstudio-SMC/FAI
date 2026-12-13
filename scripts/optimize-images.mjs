/**
 * Derives web-ready masters from the untouched owner-supplied originals.
 *
 *   public/images/**  (originals, never modified)
 *     -> src/assets/photos/<name>.jpg   long edge <= 2560px, mozjpeg q86, 4:4:4
 *     -> src/assets/photos/tones.json   average tone per photo (loading placeholder)
 *   public/images/Elegant FAI STUDIO® Serif Logo.png
 *     -> src/assets/brand/fai-studio-logo.png      transparent padding trimmed (lossless)
 *     -> src/assets/brand/fai-studio-logo-640.png  640px wide mask for header/loader
 *
 * next/image then serves AVIF/WebP variants at the widths each layout requests.
 * Run with: npm run images
 */
import { mkdir, readdir, writeFile } from "node:fs/promises";
import path from "node:path";
import sharp from "sharp";

const root = path.resolve(import.meta.dirname, "..");
const srcDir = path.join(root, "public", "images");
const photoOut = path.join(root, "src", "assets", "photos");
const brandOut = path.join(root, "src", "assets", "brand");
const LONG_EDGE = 2560;

async function* walk(dir) {
  for (const entry of await readdir(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) yield* walk(full);
    else yield full;
  }
}

const toHex = (n) => Math.round(n).toString(16).padStart(2, "0");

async function photos() {
  await mkdir(photoOut, { recursive: true });
  const tones = {};
  for await (const file of walk(srcDir)) {
    // JPEGs anywhere; PNG photographs only in subfolders (the root PNG is the brand logo, below).
    const isPhoto = /\.jpe?g$/i.test(file) || (/\.png$/i.test(file) && path.dirname(file) !== srcDir);
    if (!isPhoto) continue;
    const name = path.basename(file).replace(/\.(jpe?g|png)$/i, "");
    const out = path.join(photoOut, `${name}.jpg`);
    const pipeline = sharp(file).rotate().resize({
      width: LONG_EDGE,
      height: LONG_EDGE,
      fit: "inside",
      withoutEnlargement: true,
    });
    const info = await pipeline
      .clone()
      .jpeg({ quality: 86, mozjpeg: true, chromaSubsampling: "4:4:4", progressive: true })
      .toFile(out);
    const { channels } = await sharp(file).resize(64, 64, { fit: "inside" }).stats();
    tones[name] = `#${channels.slice(0, 3).map((c) => toHex(c.mean)).join("")}`;
    console.log(`${name}: ${info.width}x${info.height} ${(info.size / 1024).toFixed(0)}KB tone ${tones[name]}`);
  }
  // Editorial detail crops (fractions of the original frame).
  const crops = [
    // Cantilevered stair treads against the stone wall: a material detail for the
    // Interiors spread, distinct from the full-room view of the same photograph.
    { from: "interiors/int-01.jpg", name: "int-01-detail", x: 0.38, y: 0, w: 0.62, h: 0.44 },
    // The room itself without the stair (shown in the detail): linen sofa against
    // the stone wall, so the two Interiors images never repeat a subject.
    { from: "interiors/int-01.jpg", name: "int-01-room", x: 0, y: 0.3, w: 0.7, h: 0.7 },
    // Object & Grain (furniture prototype): material details lifted out of the
    // furniture photographs, cut from the originals so they stay sharp when
    // enlarged. The same fractions place each detail on its photograph
    // (src/components/experiences/object-grain/object-grain-content.ts).
    { from: "furniture/furniture-cane-chair.jpg", name: "detail-cane-cord", x: 0.46, y: 0.55, w: 0.24, h: 0.16 },
    { from: "furniture/furniture-cane-chair.jpg", name: "detail-cane-joint", x: 0.33, y: 0.6, w: 0.16, h: 0.16 },
    { from: "furniture/furniture-chair.jpg", name: "detail-chair-leather", x: 0.08, y: 0.43, w: 0.26, h: 0.2 },
    { from: "furniture/furniture-chair.jpg", name: "detail-chair-leg", x: 0.24, y: 0.68, w: 0.18, h: 0.19 },
    { from: "furniture/furniture-sofa.jpg", name: "detail-sofa-velvet", x: 0.86, y: 0.425, w: 0.105, h: 0.19 },
    { from: "furniture/furniture-sofa.jpg", name: "detail-sofa-piping", x: 0.66, y: 0.5, w: 0.2, h: 0.16 },
  ];
  for (const c of crops) {
    const file = path.join(srcDir, c.from);
    const meta = await sharp(file).metadata();
    const region = {
      left: Math.round(meta.width * c.x),
      top: Math.round(meta.height * c.y),
      width: Math.round(meta.width * c.w),
      height: Math.round(meta.height * c.h),
    };
    const out = path.join(photoOut, `${c.name}.jpg`);
    const info = await sharp(file)
      .extract(region)
      .resize({ width: LONG_EDGE, height: LONG_EDGE, fit: "inside", withoutEnlargement: true })
      .jpeg({ quality: 86, mozjpeg: true, chromaSubsampling: "4:4:4", progressive: true })
      .toFile(out);
    const { channels } = await sharp(out).resize(64, 64, { fit: "inside" }).stats();
    tones[c.name] = `#${channels.slice(0, 3).map((ch) => toHex(ch.mean)).join("")}`;
    console.log(`${c.name}: ${info.width}x${info.height} ${(info.size / 1024).toFixed(0)}KB tone ${tones[c.name]}`);
  }

  await writeFile(path.join(photoOut, "tones.json"), `${JSON.stringify(tones, null, 2)}\n`);
}

async function logo() {
  await mkdir(brandOut, { recursive: true });
  const file = path.join(srcDir, "Elegant FAI STUDIO® Serif Logo.png");
  const { data, info } = await sharp(file).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  // Bounds of meaningful alpha (>= 10/255). Pixels outside are an invisible haze
  // (alpha <= 1), so trimming them is visually lossless. Strokes are not thresholded.
  let minX = info.width, minY = info.height, maxX = 0, maxY = 0;
  for (let y = 0; y < info.height; y++) {
    for (let x = 0; x < info.width; x++) {
      if (data[(y * info.width + x) * 4 + 3] >= 10) {
        if (x < minX) minX = x;
        if (x > maxX) maxX = x;
        if (y < minY) minY = y;
        if (y > maxY) maxY = y;
      }
    }
  }
  const pad = 6;
  const region = {
    left: Math.max(0, minX - pad),
    top: Math.max(0, minY - pad),
    width: Math.min(info.width, maxX + pad + 1) - Math.max(0, minX - pad),
    height: Math.min(info.height, maxY + pad + 1) - Math.max(0, minY - pad),
  };

  // The artwork is used as a CSS mask, so only alpha matters. Normalise RGB to white
  // and clear the invisible haze (alpha < 6) lying more than 4px from any solid
  // stroke (alpha > 128). Strokes and their anti-aliased edges are left untouched.
  const { width: W, height: H } = info;
  const solid = new Uint8Array(W * H);
  for (let i = 0; i < W * H; i++) solid[i] = data[i * 4 + 3] > 128 ? 1 : 0;
  const R = 4;
  const near = new Uint8Array(W * H);
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      if (!solid[y * W + x]) continue;
      for (let dy = -R; dy <= R; dy++) {
        const yy = y + dy;
        if (yy < 0 || yy >= H) continue;
        for (let dx = -R; dx <= R; dx++) {
          const xx = x + dx;
          if (xx >= 0 && xx < W) near[yy * W + xx] = 1;
        }
      }
    }
  }
  const clean = Buffer.from(data);
  let cleared = 0;
  for (let i = 0; i < W * H; i++) {
    clean[i * 4] = 255;
    clean[i * 4 + 1] = 255;
    clean[i * 4 + 2] = 255;
    if (!near[i] && clean[i * 4 + 3] < 6 && clean[i * 4 + 3] > 0) {
      clean[i * 4 + 3] = 0;
      cleared++;
    }
  }
  const cleaned = () => sharp(clean, { raw: { width: W, height: H, channels: 4 } }).extract(region);
  const full = await cleaned().png({ compressionLevel: 9 }).toFile(path.join(brandOut, "fai-studio-logo.png"));
  const small = await cleaned()
    .resize({ width: 640, kernel: "lanczos3" })
    .png({ compressionLevel: 9 })
    .toFile(path.join(brandOut, "fai-studio-logo-640.png"));
  console.log(`logo: cleared ${cleared} invisible haze pixels; ${(full.size / 1024).toFixed(0)}KB / ${(small.size / 1024).toFixed(0)}KB`);

  // App icon: the unaltered artwork, tinted champagne, centred on walnut.
  const ICON = 192;
  const markW = Math.round(ICON * 0.78);
  const mark = await cleaned()
    .resize({ width: markW, kernel: "lanczos3" })
    .ensureAlpha()
    .extractChannel("alpha")
    .toBuffer({ resolveWithObject: true });
  const tinted = await sharp({
    create: { width: mark.info.width, height: mark.info.height, channels: 3, background: "#cdb283" },
  })
    .joinChannel(mark.data, { raw: { width: mark.info.width, height: mark.info.height, channels: 1 } })
    .png()
    .toBuffer();
  await sharp({ create: { width: ICON, height: ICON, channels: 4, background: "#201b17" } })
    .composite([{ input: tinted, gravity: "center" }])
    .png({ compressionLevel: 9 })
    .toFile(path.join(root, "src", "app", "icon.png"));
  console.log("icon: src/app/icon.png");
  console.log(`logo: crop ${JSON.stringify(region)} -> ${full.width}x${full.height}, 640w -> ${small.width}x${small.height}`);
}

await photos();
await logo();
