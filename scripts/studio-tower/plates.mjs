import sharp from "sharp";
import path from "node:path";

const source = process.argv[2];
const directory = "public/images/studio-tower";


// Work on a paper composite so edges at the building silhouette are continuous.
const { data, info } = await sharp(source).flatten({ background: "#faf8f2" })
  .greyscale().blur(.65).raw().toBuffer({ resolveWithObject: true });
const { width, height } = info;
const drawing = Buffer.alloc(width * height * 4);
for (let y = 1; y < height - 1; y++) {
  for (let x = 1; x < width - 1; x++) {
    const i = y * width + x;
    const dx = data[i + 1] - data[i - 1];
    const dy = data[i + width] - data[i - width];
    const strength = Math.max(0, Math.hypot(dx, dy) - 3);
    drawing[i * 4] = 68;
    drawing[i * 4 + 1] = 64;
    drawing[i * 4 + 2] = 56;
    drawing[i * 4 + 3] = Math.min(215, strength * 2.7);
  }
}
await sharp(drawing, {raw: {width,height,channels:4}}).webp({lossless:true})
  .toFile(path.join(directory, "drawing.webp"));

// Print the lit render in two tones of ink on warm paper. Preserve its alpha
// and shadow geometry so every reveal edge registers with the line plate.
const pixels = await sharp(source).toColourspace("srgb").ensureAlpha().raw().toBuffer();
const paper = [243, 240, 228];
const ink = [34, 34, 31];
const clamp = value => Math.max(0, Math.min(1, value));
function grain(x, y) {
  let n = Math.imul(x + 137, 374761393) ^ Math.imul(y + 67, 668265263);
  n = Math.imul(n ^ (n >>> 13), 1274126177);
  return ((n ^ (n >>> 16)) >>> 0) / 4294967296;
}
for (let y = 0; y < height; y++) {
  for (let x = 0; x < width; x++) {
    const i = 4 * (y * width + x);
    if (!pixels[i + 3]) continue;
    const light = .213*pixels[i] + .715*pixels[i+1] + .072*pixels[i+2];
    const t = clamp((light - 25) / 144);
    const shade = 1 - t*t*(3-2*t);
    const tooth = grain(x >> 1, y >> 1);
    const fleck = grain(x >> 2, y >> 2);
    const density = clamp(.65*shade + (tooth < .04+.53*shade ? .32 : 0)
      + (fleck < .13*shade ? .20 : 0) + (grain(x,y)-.5)*.075);
    const contour = drawing[i+3]/255;
    const coverage = 1 - (1-density)*(1-contour);
    for (let c=0; c<3; c++) pixels[i+c] = Math.round(paper[c]+(ink[c]-paper[c])*coverage);
  }
}
await sharp(pixels, {raw:{width,height,channels:4}})
  .webp({quality:94,alphaQuality:98}).toFile(path.join(directory,"tower.webp"));
