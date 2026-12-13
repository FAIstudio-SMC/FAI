/*
 * Line to Place — the motion study: from a line to a place (three.js, loaded on demand).
 *
 * One stage, one camera, one model. The page is both the drawing sheet and the
 * site: the word "Line" is printed on it and a single stroke runs out of its
 * baseline. The stroke swells into the line of stone the house is built
 * against (a garden wall, the house's two-storey spine, the garden wall again),
 * the plan draws itself around it, then the camera tilts the sheet and gains
 * perspective while the drawing stands up: the line in a wave along its length,
 * the floor, then the frame storey by storey (the columns grow to the first
 * floor and lift it, then grow on to the roof while the timber volume, the
 * double-height glass and the hearth climb with them). Light then travels along
 * the line and turns the drawing into the white model. Every change so far
 * follows the pen, west to east.
 *
 * Then matter rises out of the ground, a level front with an uneven tide: the
 * garden spreads from under the house into the page, each surface turns to its
 * material as the front passes its height, the glass clears and the house is lit
 * within. The camera comes down to meet it.
 *
 * Last, the model becomes the place: the camera settles on the station the
 * finale photograph was taken from (concept_two_storey.py --window --depth, then
 * finale_web.mjs), and the photograph develops over the live frame, the air
 * first, then the land from the house's far end to the viewer's feet. The
 * geometry under it is the same view, so nothing moves.
 *
 * Everything reads one state object (tweened by a scrubbed GSAP timeline). The
 * model, its edges, its baked light and its textures come from
 * scripts/line-to-place/web_two_storey.py; nothing is rebuilt or re-rendered.
 *
 * Coordinates: three.js metres, x east, y up, z south.
 */
import * as THREE from "three";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";

import type { Vec3 } from "../line-house-scene";

export interface MotionState {
  /** Camera target (metres). */
  tx: number;
  ty: number;
  tz: number;
  /** Bearing the camera looks towards (deg, clockwise from north) and its downward tilt (deg; 90 = plan). */
  az: number;
  el: number;
  /** Vertical field of view (deg): ~1 reads as a drawing (parallel projection), 20+ as a view. */
  fov: number;
  /** Metres that must fit around the target, and where the target sits (fraction of the stage from its centre). */
  fitW: number;
  fitH: number;
  sx: number;
  sy: number;
  /** The stroke: metres drawn along the line, and its swell to the wall's thickness (0–1). */
  pen: number;
  swell: number;
  /** Plan strokes (0–1): the line's outline, the floor (stone, deck, steps), the frame. */
  outline: number;
  floorPlan: number;
  roofPlan: number;
  /** Standing up: the line's wave front (metres along it), the floor, the frame's two storeys (0–1 each). */
  wall: number;
  floor: number;
  storey1: number;
  storey2: number;
  /** Light front (metres east): behind it, the drawing has become the white model. */
  light: number;
  /** Matter front (metres up): below it, the white model has become its materials (and the page its garden). */
  matter: number;
  /** Vertical lens shift (fraction of the half-height; positive lowers the image, verticals stay vertical). */
  rise: number;
  /** Distance haze towards the page (0–1). */
  air: number;
  /**
   * The camera moves to the photograph's station (0–1): it keeps the framing,
   * fitted by its field of view instead of its distance, so every viewport sees
   * the house from where the photograph was taken.
   */
  lock: number;
  /** The live model becomes the photograph of the place (0–1). */
  photo: number;
}

export interface MotionNoteInput {
  el: HTMLElement;
  at: Vec3;
  group: number;
  side: string;
  /** Portrait screens: another anchor and/or side (notes left out in portrait are hidden by CSS). */
  portrait?: { at?: Vec3; side?: string };
}

export interface LineMotionOptions {
  /** Drawn at the size the page gives it (one viewport). */
  canvas: HTMLCanvasElement;
  /** The house's files (house.glb, house-meta.json, lightmaps, finale/). */
  base: string;
  /** The material textures' folder. */
  textures: string;
  /** CSS font-family of the printed word (the display face). */
  typeFamily: string;
  /** The word the line is drawn out of. */
  word: string;
  notes: MotionNoteInput[];
  /** Called after each frame is drawn. */
  onFrame?: () => void;
}

export interface LineMotionScene {
  state: MotionState;
  /** Metres east where the stroke begins (just after the word) and where the line ends. */
  readonly lineStart: number;
  readonly lineEnd: number;
  /** Wave length of the line standing up, for the timeline to finish the wave. */
  readonly wave: number;
  /** Matter front before anything is matter, and once everything is. */
  readonly matterFrom: number;
  readonly matterTo: number;
  /**
   * The opening (every value at rest means "written"): the stroke's cap (metres
   * east), the pen that draws the word (metres east), the pencil guide's front
   * across the frame (0–1) and its opacity.
   */
  intro: { pen: number; word: number; guide: number; guideAlpha: number };
  /** Where the word's ink lies (metres east). */
  readonly type: { wordStart: number; wordEnd: number };
  /** How far the word's pen travels while one glyph is drawn (metres). */
  readonly wordSoft: number;
  /** The stretch of the line the frame shows now (metres east). */
  span: () => { from: number; to: number };
  /** The camera's station in plan (metres), bearing (deg) and horizontal field (tangents left and right of its axis). */
  readonly view: { x: number; z: number; az: number; l: number; r: number };
  invalidate: () => void;
  dispose: () => void;
}

/* ---------------------------------------------------------------------------
 * The design (metres), as in concept_two_storey.py.
 * ------------------------------------------------------------------------- */
const FLOOR = 0.45;
/** The first floor: its underside and its top. */
const SLAB1 = 3.7;
const L1 = 4.05;
const WALL_TOP = 8.4;
const GARDEN_WALL = 2.4;
const WT = 0.6;
/** The line: the garden wall from 4 m, the spine (two storeys of stone) 15.6–42 m, the garden wall to 58 m. */
const LINE_X0 = 4.0;
const SPINE: [number, number] = [15.6, 42.0];
const LINE_END = 58.0;
const WAVE = 14;
/** The site: the house's footprint with its garden (centre, half size) and how far the garden spreads beyond it (m). */
const SITE = { c: [31.0, 10.0], half: [27.0, 10.0], r: 34 };
/** The matter front: the garden spreads below ground level, then the house turns to matter up to its chimney. */
const MATTER_FROM = -3.4;
const SITE_FROM = -3.2;
const SITE_TO = -0.4;
const MATTER_TO = 10.9;
/**
 * The photograph's arrival, by its depth (log scale: 0 at 3 m, 0.38 at 28 m, 0.44 at 40 m, 1 the
 * sky). Beyond AIR it comes with the air (where the live scene is only the page); the land from
 * LAND[1] (the house's far end) to LAND[0] (the viewer's feet).
 */
const AIR: [number, number] = [0.455, 0.49];
const LAND: [number, number] = [0.06, 0.455];
/** The finale photograph (concept_two_storey.py --window --depth, then finale_web.mjs). */
const PHOTO_DIR = "finale/";
const f1 = (n: number) => n.toFixed(2);
const f3 = (n: number) => n.toFixed(3);

interface HouseMeta {
  sun: { vector: Vec3 };
  /** The page's bake: its scale, the lit page's colour, and its extent (Blender x0, x1, y0, y1). */
  lightmap: { scale: number; paperLit: Vec3; paper: [number, number, number, number] };
}

interface PhotoImage {
  file: string;
  /** The part of the image plane it shows: tangents of the view (x0, x1, y0, y1). */
  window: [number, number, number, number];
}
interface PhotoMeta {
  /** Where the photograph was taken (three.js metres), and its bearing and tilt (deg). */
  station: Vec3;
  az: number;
  el: number;
  /** The whole render's window; every live frame from the station stays inside it. */
  window: [number, number, number, number];
  images: { landscape: PhotoImage; portrait: PhotoImage };
  /** Distance on a log scale: 0 at `near`, 1 at `far` and the sky. */
  depth: PhotoImage & { near: number; far: number };
}

/** -1 the page, 0 the line, 1 the floor, 2 the frame (storey by storey), 3 furniture (arrives with the light). */
function groupOf(owner: string) {
  if (owner === "paper") return -1;
  if (owner.startsWith("wall_")) return 0;
  if (owner === "floor") return 1;
  if (owner.startsWith("frame_")) return 2;
  return 3;
}

/* ---------------------------------------------------------------------------
 * Shaders
 * ------------------------------------------------------------------------- */
const COMMON = /* glsl */ `
uniform vec3 uPaper;
uniform vec3 uPoche;
uniform vec3 uModel;
uniform float uWallFront;
uniform float uWave;
uniform float uFloor;
uniform float uStorey1;
uniform float uStorey2;
uniform float uLightFront;
uniform float uLightBlend;
uniform float uMatter;

float luma(vec3 c) { return dot(c, vec3(0.2126, 0.7152, 0.0722)); }

// 1 where the light has passed (west of its front), 0 ahead of it.
float litAt(float x) { return 1.0 - smoothstep(uLightFront - uLightBlend, uLightFront + uLightBlend, x); }

// Ordered dither: opaque surfaces dissolve in without sorting.
float bayer2(vec2 a) { a = floor(a); return fract(dot(a, vec2(0.5, a.y * 0.75))); }
float bayer4(vec2 a) { return bayer2(0.5 * a) * 0.25 + bayer2(a); }

float hash1(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
vec3 hash3(vec2 p) {
  vec3 q = vec3(dot(p, vec2(127.1, 311.7)), dot(p, vec2(269.5, 183.3)), dot(p, vec2(419.2, 371.9)));
  return fract(sin(q) * 43758.5453);
}
float vnoise(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash1(i), hash1(i + vec2(1.0, 0.0)), f.x), mix(hash1(i + vec2(0.0, 1.0)), hash1(i + vec2(1.0, 1.0)), f.x), f.y);
}
float fbm(vec2 p) { return 0.5 * vnoise(p) + 0.3 * vnoise(p * 2.03 + 7.1) + 0.2 * vnoise(p * 4.07 + 3.7); }

// Matter rises as a level front with an uneven tide: metres ahead of (or behind) the level.
float tide(vec2 xz) { return (fbm(xz * 0.11) - 0.5) * 1.3; }
`;

// The house stands up: the line in a wave along its length (s), the floor as a
// plane, and the frame storey by storey from the floor: first everything up to
// the first floor (the columns grow, the slab rides up on them), then everything
// above it (the columns grow on, the timber volume and the roof rise).
const LIFT = /* glsl */ `
float riseOf(float g, float s) {
  if (g < -0.5) return 1.0;
  if (g < 0.5) {
    float r = clamp((uWallFront - s) / uWave, 0.0, 1.0);
    return r * r * (3.0 - 2.0 * r);
  }
  if (g < 1.5) return uFloor;
  return uStorey1;
}
vec3 lift(vec3 p, float g, float r) {
  if (g < -0.5) return p;
  if (g < 1.5) return vec3(p.x, p.y * r, p.z);
  float y = ${f3(FLOOR)} * uFloor + (min(p.y, ${f3(L1)}) - ${f3(FLOOR)}) * uStorey1 + max(p.y - ${f3(L1)}, 0.0) * uStorey2;
  return vec3(p.x, y, p.z);
}
`;

const SURFACE_VERTEX = /* glsl */ `
${COMMON}
${LIFT}
attribute vec2 uv1;
attribute float aGroup;
attribute float aS;
varying vec3 vWorld;
varying vec3 vNormalW;
varying vec2 vUv;
varying vec2 vUv1;
varying float vRise;
varying float vGroup;
varying float vY0;
void main() {
  vec4 w = modelMatrix * vec4(position, 1.0);
  vY0 = w.y;
  vRise = riseOf(aGroup, aS);
  w.xyz = lift(w.xyz, aGroup, vRise);
  vWorld = w.xyz;
  vNormalW = normalize(mat3(modelMatrix) * normal);
  vGroup = aGroup;
  vUv = uv;
  vUv1 = uv1;
  gl_Position = projectionMatrix * viewMatrix * w;
}
`;

const SURFACE_FRAGMENT = /* glsl */ `
${COMMON}
uniform sampler2D uLm;
uniform sampler2D uLmPaper;
uniform vec3 uLmNorm;
uniform vec4 uPaperRect;
uniform sampler2D uType;
uniform vec4 uTypeRect;
uniform vec3 uTypeInk;
// The opening: the pen over the word (m east), how far it travels while a glyph is drawn (m),
// and the word's deepest interior (m); the pencil guide the word is written on: its front
// (m east), opacity and width (m).
uniform vec2 uInk;
uniform float uInkDepth;
uniform vec3 uGuide;
uniform vec3 uGuideInk;
uniform vec3 uSunDir;
uniform float uAir;
uniform float uExposure;
// A printed word drawn by its pen: each glyph in outline once the pen reaches it, its poché
// flooding inward as the pen goes on (rect: where the print lies; depth: its deepest interior).
float drawnType(sampler2D print, vec4 rect, vec2 xz, float pen, float soft, float depthMax, float px) {
  vec2 tuv = (xz - rect.xy) / (rect.zw - rect.xy);
  vec3 t = texture2D(print, vec2(clamp(tuv.x, 0.0, 1.0), 1.0 - clamp(tuv.y, 0.0, 1.0))).rgb;
  float depth = t.g * depthMax;
  float depthAA = fwidth(depth);
  float inside = step(0.0, tuv.x) * step(tuv.x, 1.0) * step(0.0, tuv.y) * step(tuv.y, 1.0);
  float k = clamp((pen - mix(rect.x, rect.z, t.b)) / soft, 0.0, 1.0);
  float band = mix(1.2 * px, depthMax + px, k * k);
  return t.r * inside * smoothstep(0.0, 0.04, k) * (1.0 - smoothstep(band - depthAA, band + depthAA, depth));
}
// Each material.
uniform sampler2D uColorMap;
uniform sampler2D uRoughMap;
uniform float uTile;
uniform vec2 uBlock;
uniform float uJoint;
uniform vec3 uTint;
uniform float uSat;
uniform vec2 uRough;
uniform vec3 uBase;
uniform float uCourse;
uniform float uJitter;
uniform float uVary;
varying vec3 vWorld;
varying vec3 vNormalW;
varying vec2 vUv;
varying vec2 vUv1;
varying float vRise;
varying float vGroup;
varying float vY0;

vec3 toSRGB(vec3 c) { return mix(c * 12.92, 1.055 * pow(c, vec3(1.0 / 2.4)) - 0.055, step(0.0031308, c)); }
vec3 toLinear(vec3 c) { return mix(c / 12.92, pow((c + 0.055) / 1.055, vec3(2.4)), step(0.04045, c)); }

// The white model's tone: lit white reaches the page's own white, brighter light rolls off.
vec3 shoulder(vec3 x) {
  vec3 k = 0.85 + 0.15 * (1.0 - exp(-(x - 0.85) / 0.15));
  return mix(x, k, step(0.85, x));
}

// Matter's tone: Khronos PBR Neutral, as the static plates were calibrated.
vec3 neutral(vec3 color) {
  const float startCompression = 0.8 - 0.04;
  const float desaturation = 0.15;
  float x = min(color.r, min(color.g, color.b));
  float offset = x < 0.08 ? x - 6.25 * x * x : 0.04;
  color -= offset;
  float peak = max(color.r, max(color.g, color.b));
  if (peak < startCompression) return color;
  const float d = 1.0 - startCompression;
  float newPeak = 1.0 - d * d / (peak + d - startCompression);
  color *= newPeak / peak;
  float g = 1.0 - 1.0 / (desaturation * (peak - newPeak) + 1.0);
  return mix(color, vec3(newPeak), g);
}

// The white model: the bake's light, mostly neutral, shadows warmed towards the page.
vec3 modelShade(vec3 lm) {
  float g = luma(lm);
  vec3 shade = mix(vec3(g), lm, 0.35);
  vec3 warm = mix(vec3(0.93, 0.88, 0.82), vec3(1.0), smoothstep(0.15, 0.95, g));
  return uModel * shade * warm;
}

// The sky the house reflects (the bake used Blender's Nishita sky and a sun).
vec3 sky(vec3 d) {
  float h = d.y;
  vec3 zenith = vec3(0.30, 0.42, 0.60);
  vec3 horizon = vec3(0.86, 0.85, 0.82);
  vec3 ground = vec3(0.30, 0.34, 0.2);
  vec3 c = h > 0.0 ? mix(horizon, zenith, pow(h, 0.55)) : mix(horizon, ground, pow(-h, 0.35));
  float s = max(dot(d, uSunDir), 0.0);
  return c + vec3(1.0, 0.93, 0.82) * (pow(s, 900.0) * 40.0 + pow(s, 16.0) * 0.5);
}

vec3 specular(vec3 n, vec3 v, vec3 f0, float rough) {
  vec3 r = reflect(-v, n);
  float nv = clamp(dot(n, v), 0.0, 1.0);
  vec3 fres = f0 + (1.0 - f0) * pow(1.0 - nv, 5.0) * (1.0 - rough);
  vec3 env = mix(sky(r), vec3(0.62, 0.62, 0.6), rough * rough);
  return env * fres;
}

// Distance: what lies far off leans towards the page.
vec3 air(vec3 c) {
  float d = distance(cameraPosition, vWorld);
  return mix(c, uPaper, uAir * 0.35 * (1.0 - exp(-max(d - 60.0, 0.0) / 120.0)));
}

void write(vec3 linear, float alpha) {
  gl_FragColor = vec4(linear, alpha);
  #include <colorspace_fragment>
}

#ifdef KIND_PAPER
// The site: how far the garden has spread from under the house into the page (0 page, 1 garden).
float siteAt(vec2 xz) {
  vec2 q = abs(xz - vec2(${f1(SITE.c[0])}, ${f1(SITE.c[1])})) - vec2(${f1(SITE.half[0])}, ${f1(SITE.half[1])});
  float d = length(max(q, 0.0)) + min(max(q.x, q.y), 0.0);
  d += (fbm(xz * 0.03) - 0.5) * 12.0 + (fbm(xz * 0.12 + 11.0) - 0.5) * 2.0;
  float t = clamp((uMatter - ${f1(SITE_FROM)}) / ${f1(SITE_TO - SITE_FROM)}, 0.0, 1.0);
  float reach = mix(-26.0, ${f1(SITE.r)}, t);
  float soft = mix(3.0, 16.0, t);
  return 1.0 - smoothstep(reach - soft, reach, d);
}

// The garden (the photograph's, in brief): a mown lawn in bands parallel to the line, the beds
// of grasses before the deck and along the east wall, travertine stepping stones on the door's axis.
vec3 garden(vec2 xz) {
  float n = fbm(xz * 0.35) * 0.65 + fbm(xz * 2.3 + 5.0) * 0.35;
  vec3 lawn = toLinear(mix(vec3(0.15, 0.21, 0.07), vec3(0.24, 0.3, 0.11), n));
  lawn *= mix(0.95, 1.04, smoothstep(-0.6, 0.6, sin(xz.y * 1.9635)));
  vec2 b = step(vec2(15.6, 14.8), xz) * step(xz, vec2(27.0, 16.8));
  vec2 e = step(vec2(43.6, 0.3), xz) * step(xz, vec2(45.4, 11.0));
  float bed = max(b.x * b.y, e.x * e.y);
  vec3 grasses = toLinear(mix(vec3(0.46, 0.44, 0.27), vec3(0.66, 0.61, 0.38), fbm(xz * 3.1)));
  vec3 c = mix(lawn, grasses, bed);
  float k = clamp(floor((xz.y - 16.3) / 0.85 + 0.5), 0.0, 11.0);
  vec2 q = abs(xz - vec2(28.5, 16.3 + 0.85 * k));
  float stone = step(q.x, 0.75) * step(q.y, 0.28);
  return mix(c, toLinear(vec3(0.86, 0.81, 0.73)), stone);
}
#else
// The lamps within, once the house is matter: the kitchen's pendants, the dining light, the fire
// and the ring over the living room (its double height), the bedroom's globes upstairs.
float lamp(vec3 p, vec3 n, vec3 at, float k) {
  vec3 d = at - p;
  float r2 = dot(d, d);
  return k * (max(dot(n, d * inversesqrt(r2)), 0.0) * 0.75 + 0.25) / (1.0 + r2 * 0.14);
}
vec3 roomLight(vec3 n) {
  vec3 p = vWorld;
  if (p.x < 17.4 || p.x > 40.2 || p.z < 0.3 || p.z > 9.65 || p.y > 7.35) return vec3(0.0);
  vec3 warm = vec3(1.0, 0.72, 0.45);
  vec3 c = vec3(0.0);
  float ground = step(p.y, ${f1(SLAB1)});
  float upper = step(${f1(L1)}, p.y) * step(p.x, 30.75);
  float living = step(31.65, p.x);
  c += warm * lamp(p, n, vec3(20.3, 2.5, 5.05), 1.1) * ground * (1.0 - living);
  c += warm * lamp(p, n, vec3(25.0, 2.55, 5.0), 1.2) * ground * (1.0 - living);
  c += warm * lamp(p, n, vec3(36.0, 5.1, 4.95), 2.2) * living;
  c += vec3(1.0, 0.5, 0.22) * lamp(p, n, vec3(31.9, 1.1, 6.6), 1.0) * living;
  c += warm * lamp(p, n, vec3(23.9, 6.1, 4.9), 1.2) * upper;
  return c * 1.3;
}

// What each surface becomes, and when: \`settle\` is the front's height at which it arrives.
// Stone keeps to its courses and blocks, boards and panels to themselves, each a little
// early or late; \`joint\` is the masonry's setting-out (drawn just ahead of the stone).
vec3 matterShade(vec3 lm, vec3 n, vec3 v, float tideHere, out float settle, out float joint) {
  joint = 0.0;
  float y = vWorld.y;
  #if defined(KIND_TEXTURED)
  vec2 uvm = vec2(vUv.x, 1.0 - vUv.y); // Blender's UVMap, in metres
  #ifdef PLANAR
  if (abs(n.y) > 0.5) uvm = vec2(vWorld.x, -vWorld.z);
  #endif
  vec2 cells = uvm / uBlock;
  #ifdef BOND
  cells.x += floor(cells.y) * 0.41; // a running bond
  #endif
  vec3 rnd = hash3(floor(cells));
  if (uCourse > 0.0 && abs(n.y) < 0.5) y = (floor(y / uCourse) + 0.5) * uCourse;
  settle = y + (rnd.y - 0.5) * uJitter + tideHere;
  vec2 tuv = uvm / uTile + rnd.xy;
  #ifdef ROTATE
  tuv = vec2(-tuv.y, tuv.x);
  #endif
  vec3 albedo = texture2D(uColorMap, tuv).rgb;
  albedo = mix(vec3(luma(albedo)), albedo, uSat) * uTint * (1.0 - 0.5 * uVary + uVary * rnd.z);
  if (uJoint > 0.0) {
    // A joint thinner than a pixel is drawn as a fainter pixel-wide line.
    vec2 f = fract(cells);
    vec2 dm = min(f, 1.0 - f) * uBlock;
    float dj = min(dm.x, dm.y);
    float px = max(fwidth(uvm.x), fwidth(uvm.y));
    float w = max(uJoint, px);
    joint = (1.0 - smoothstep(0.5 * w, 1.5 * w, dj)) * clamp(uJoint / px, 0.0, 1.0);
    albedo *= mix(vec3(1.0), vec3(0.62, 0.6, 0.58), joint);
  }
  float rough = mix(uRough.x, uRough.y, texture2D(uRoughMap, tuv).r);
  // The bake's light keeps only part of its colour: the material's own colour leads.
  vec3 lmc = mix(vec3(luma(lm)), lm, 0.35) + roomLight(n);
  return albedo * lmc + specular(n, v, vec3(0.04), rough) * 0.5 * smoothstep(0.2, 0.9, luma(lm));
  #elif defined(KIND_METAL)
  settle = y + tideHere;
  float sun = smoothstep(0.55, 0.95, luma(lm));
  vec3 h = normalize(uSunDir + v);
  float glint = pow(max(dot(n, h), 0.0), 60.0) * sun;
  vec3 c = uBase * (lm * 0.35 + roomLight(n)) + specular(n, v, uBase, uRough.y) * (0.3 + 0.4 * luma(lm)) + uBase * glint * 1.5;
  // Cast: bronze arrives warm and cools.
  float d = uMatter - settle;
  return c + vec3(1.0, 0.62, 0.3) * smoothstep(0.0, 0.05, d) * (1.0 - smoothstep(0.05, 0.55, d)) * 0.7;
  #elif defined(KIND_GLOW)
  // A lamp or the fire: lit once it is matter.
  settle = y + tideHere;
  return uBase;
  #elif defined(KIND_FLAT)
  settle = y + tideHere;
  return uBase * (mix(vec3(luma(lm)), lm, 0.35) + roomLight(n));
  #else
  settle = y + tideHere;
  return modelShade(lm);
  #endif
}
#endif

void main() {
  #ifdef KIND_PAPER
  vec2 xz = vWorld.xz;
  // The sheet: the printed word (blended in sRGB, as type is), and the sun's shadow as a light
  // warm wash once the light has passed.
  vec3 col = uPaper;
  // The pencil guide the word is written on (only while it is written), ruled across the sheet.
  if (uGuide.y > 0.0) {
    float aa = fwidth(xz.y);
    float g = 1.0 - smoothstep(0.5 * uGuide.z, 0.5 * uGuide.z + aa, abs(xz.y));
    g *= 1.0 - smoothstep(uGuide.x - 0.4, uGuide.x, xz.x);
    col = toLinear(mix(toSRGB(col), toSRGB(uGuideInk), g * uGuide.y));
  }
  float px = length(fwidth(xz));
  // The word recedes to a faint print as the light passes it (the drawing gives way to the model).
  float a = drawnType(uType, uTypeRect, xz, uInk.x, uInk.y, uInkDepth, px) * (1.0 - 0.8 * litAt(xz.x));
  if (a > 0.001) col = toLinear(mix(toSRGB(col), toSRGB(uTypeInk), a));
  // The bake covers the sheet's first extent; beyond it, open light.
  vec2 luv = (xz - uPaperRect.xy) / (uPaperRect.zw - uPaperRect.xy);
  vec2 edge = min(luv, 1.0 - luv);
  float keep = smoothstep(0.0, 0.06, min(edge.x, edge.y));
  vec3 lm = mix(vec3(1.0), texture2D(uLmPaper, clamp(luv, 0.0, 1.0)).rgb * uLmNorm, keep);
  float g = luma(lm);
  float shadow = (1.0 - smoothstep(0.5, 0.88, g)) * litAt(xz.x - 2.5);
  vec3 page = col * (1.0 - shadow * vec3(0.15, 0.17, 0.2));
  if (uMatter <= ${f1(SITE_FROM)}) { write(page, 1.0); return; }
  float site = siteAt(xz);
  if (site < 0.002) { write(page, 1.0); return; }
  // The garden, in the house's light and shadow.
  vec3 alb = garden(xz) * (0.94 + 0.12 * fbm(xz * 0.17));
  vec3 ground = air(neutral(alb * mix(vec3(g), lm, 0.35) * 1.15));
  write(mix(page, ground, site), 1.0);
  #else
  // Still flat: the drawing (lines and the stroke) shows instead.
  if (vRise < 0.003) discard;
  float lit = litAt(vWorld.x);
  // The frame's upper storey shows once it begins to rise (flattened on the first floor until then).
  float upper = vY0 > ${f3(L1 + 0.01)} ? smoothstep(0.0, 0.08, uStorey2) : 1.0;
  float show = vGroup > 2.5 ? lit : (vGroup > 1.5 ? smoothstep(0.0, 0.14, uStorey1) * upper : (vGroup > 0.5 ? smoothstep(0.0, 0.25, uFloor) : 1.0));
  if (show < 0.999 && bayer4(gl_FragCoord.xy) >= show) discard;
  vec3 n = normalize(vNormalW);
  if (!gl_FrontFacing) n = -n;
  vec3 v = normalize(cameraPosition - vWorld);
  float tideHere = tide(vWorld.xz);
  #if defined(KIND_GLASS)
  // In the drawing, glass hides nothing; in the white model, a faint film. Matter clears it into
  // glass from the floor up, a sheen running at the front; the rooms behind it show through.
  if (lit < 0.01) discard;
  float d = uMatter - (vWorld.y + tideHere);
  float m = smoothstep(0.0, 0.3, d);
  float nv = abs(dot(n, v));
  float fres = 0.04 + 0.96 * pow(1.0 - nv, 5.0);
  float sheen = exp(-d * d * 14.0);
  vec3 rg = reflect(-v, n);
  vec3 below = mix(vec3(0.34, 0.38, 0.24), vec3(0.28, 0.3, 0.2), smoothstep(0.0, -0.5, rg.y));
  vec3 above = mix(vec3(0.07, 0.042, 0.024), sky(rg), smoothstep(0.38, 0.62, rg.y));
  vec3 env = mix(below, above, smoothstep(-0.14, 0.08, rg.y));
  vec3 glass = mix(vec3(0.03, 0.028, 0.026), neutral(env), clamp(fres * 1.5, 0.0, 1.0));
  vec3 c = mix(vec3(0.86, 0.86, 0.83), glass, m) + vec3(1.0, 0.96, 0.9) * sheen * 0.3;
  float a = mix(0.07 * lit, mix(0.2, 0.9, fres), m) + sheen * 0.2;
  write(air(c), clamp(a, 0.0, 1.0));
  #else
  // The drawing's surfaces are the page itself (they only hide the lines behind them);
  // the white model; then matter.
  vec3 lm = texture2D(uLm, vUv1).rgb * uLmNorm;
  float settle;
  float joint;
  vec3 matter = matterShade(pow(lm, vec3(1.3)), n, v, tideHere, settle, joint);
  float ahead = settle - uMatter;
  vec3 white = shoulder(modelShade(lm)) * (1.0 - 0.16 * joint * smoothstep(1.1, 0.25, ahead));
  vec3 c = mix(white, neutral(matter * uExposure), smoothstep(0.0, 0.3, -ahead));
  write(air(mix(uPaper, c, lit)), 1.0);
  #endif
  #endif
}
`;

const LINE_VERTEX = /* glsl */ `
${COMMON}
${LIFT}
attribute float aGroup;
attribute float aS;
attribute float aAlong;
attribute float aStart;
attribute float aDur;
attribute float aLen;
attribute float aDash;
varying vec3 vWorld;
varying float vGroup;
varying float vAlong;
varying float vStart;
varying float vDur;
varying float vLen;
varying float vDash;
void main() {
  vec4 w = modelMatrix * vec4(position, 1.0);
  w.xyz = lift(w.xyz, aGroup, riseOf(aGroup, aS));
  vWorld = w.xyz;
  vGroup = aGroup;
  vAlong = aAlong;
  vStart = aStart;
  vDur = aDur;
  vLen = aLen;
  vDash = aDash;
  gl_Position = projectionMatrix * viewMatrix * w;
}
`;

const LINE_FRAGMENT = /* glsl */ `
${COMMON}
uniform vec3 uInk;
uniform vec3 uDraw;
varying vec3 vWorld;
varying float vGroup;
varying float vAlong;
varying float vStart;
varying float vDur;
varying float vLen;
varying float vDash;
void main() {
  float a = 1.0;
  if (vGroup < 0.5) {
    a = uDraw.x;
  } else if (vGroup < 2.5) {
    // Each stroke is drawn from its west (or north) end, in turn.
    float progress = vGroup < 1.5 ? uDraw.y : uDraw.z;
    if (vAlong > (progress - vStart) / vDur) discard;
  }
  float lit = litAt(vWorld.x);
  if (vGroup > 2.5) a *= lit;
  // Above the plan's cut (the upper storey, the roof), while it still lies on the floor: dashed.
  if (vDash > 0.5 && uStorey1 < 0.03 && mod(vAlong * vLen, 0.5) > 0.3) discard;
  a *= mix(1.0, 0.22, lit);
  // The last of the drawing goes just before matter arrives.
  a *= 1.0 - smoothstep(-0.3, 0.1, uMatter - (vWorld.y + tide(vWorld.xz)));
  if (a < 0.004) discard;
  gl_FragColor = vec4(uInk, a);
  #include <colorspace_fragment>
}
`;

// The stroke: a hairline (constant on screen) that swells into the line's
// thickness and, as the line stands up, rides on its top as the cut (poché).
const STROKE_VERTEX = /* glsl */ `
${COMMON}
${LIFT}
attribute float aDist;
attribute float aSide;
attribute float aFlag;
attribute float aTop;
uniform float uSwell;
uniform float uHair;
varying float vDist;
varying float vFlag;
varying float vX;
void main() {
  float wall = aFlag < 0.5 ? 1.0 : 0.0;
  float r = wall * riseOf(0.0, aDist);
  float width = mix(uHair, ${f3(WT)}, uSwell * wall);
  vec3 p = position + vec3(0.0, 0.0, aSide * 0.5 * width);
  p.y = aTop * r + 0.004;
  vDist = aDist;
  vFlag = aFlag;
  vX = p.x;
  gl_Position = projectionMatrix * viewMatrix * modelMatrix * vec4(p, 1.0);
}
`;

const STROKE_FRAGMENT = /* glsl */ `
${COMMON}
uniform float uPen;
uniform float uSwell;
uniform vec3 uHairInk;
varying float vDist;
varying float vFlag;
varying float vX;
void main() {
  if (vDist > uPen) discard;
  vec3 c = uHairInk;
  float a = 1.0;
  if (vFlag < 0.5) {
    c = mix(uHairInk, uPoche, uSwell);
    a = 1.0 - litAt(vX);
  } else {
    a = 1.0 - smoothstep(0.0, 0.6, uSwell); // the lead-in from the word goes as the line swells
  }
  if (a < 0.004) discard;
  gl_FragColor = vec4(c, a);
  #include <colorspace_fragment>
}
`;

// The finale: the photograph of the place, taken from the station the camera now
// stands at, is laid over the live model (a quad filling the screen). The page's
// air goes first: the sky and the land beyond the house, from the horizon up.
// Then the house and its garden, from its far end towards the viewer, each part
// coming into focus as it arrives; the lawn at the viewer's feet comes last.
const PHOTO_VERTEX = /* glsl */ `
varying vec2 vNdc;
void main() {
  vNdc = position.xy;
  gl_Position = vec4(position.xy, 0.0, 1.0);
}
`;

const PHOTO_FRAGMENT = /* glsl */ `
${COMMON}
uniform sampler2D uPhoto;
uniform sampler2D uDepth;
uniform vec4 uPhotoMap; // the photograph's uv = ndc * xy + zw
uniform vec4 uDepthMap; // the depth's, likewise
uniform vec4 uTan;      // tangents of the view = ndc * xy + zw
uniform float uT;
uniform float uShow;
varying vec2 vNdc;
void main() {
  vec2 uv = vNdc * uPhotoMap.xy + uPhotoMap.zw;
  vec2 view = vNdc * uTan.xy + uTan.zw;
  float depth = texture2D(uDepth, vNdc * uDepthMap.xy + uDepthMap.zw).r;
  // When each part arrives (0-1). The air comes first: the sky and all beyond the house (where
  // the live scene is only the page), from the horizon up, in level strata like haze lifting.
  // Then the house and its garden, from its far end to the viewer's feet, a little unevenly.
  float air = smoothstep(${f3(AIR[0])}, ${f3(AIR[1])}, depth);
  float aAir = 0.3 * pow(clamp(view.y / 0.8, 0.0, 1.0), 0.8) + (fbm(vec2(view.x * 1.6, view.y * 14.0)) - 0.5) * 0.05;
  float aLand = 0.72 - 0.57 * clamp((depth - ${f3(LAND[0])}) / ${f3(LAND[1] - LAND[0])}, 0.0, 1.0) + (fbm(uv * vec2(14.0, 9.0)) - 0.5) * 0.07;
  float a = max(mix(aLand, aAir, air), 0.0);
  const float W = 0.2;
  float m = smoothstep(0.0, 1.0, (uT - a) / W);
  // Soft while faint, in focus by the time it is there.
  float focus = (1.0 - m) * (1.0 - m);
  vec3 c = texture2D(uPhoto, uv, 2.8 * focus).rgb;
  // Light passes with the front.
  c *= 1.0 + 0.2 * m * (1.0 - m);
  gl_FragColor = vec4(c, m * uShow);
  #include <colorspace_fragment>
}
`;

/* ---------------------------------------------------------------------------
 * Geometry helpers
 * ------------------------------------------------------------------------- */
/**
 * The stroke: the lead-in from the word (a hairline that never swells), then the line itself in
 * three runs, each riding on its own wall's top once it stands (the garden wall, the spine, the
 * garden wall). Stations every 0.6 m, as the walls are cut.
 */
function strokeGeometry(lineStart: number) {
  const runs = [
    { x0: lineStart, x1: LINE_X0, top: 0, flag: 2 },
    { x0: LINE_X0, x1: SPINE[0], top: GARDEN_WALL, flag: 0 },
    { x0: SPINE[0], x1: SPINE[1], top: WALL_TOP, flag: 0 },
    { x0: SPINE[1], x1: LINE_END, top: GARDEN_WALL, flag: 0 },
  ];
  const pos: number[] = [];
  const dist: number[] = [];
  const side: number[] = [];
  const flag: number[] = [];
  const top: number[] = [];
  const index: number[] = [];
  for (const run of runs) {
    const first = pos.length / 3;
    const n = Math.max(1, Math.ceil((run.x1 - run.x0) / 0.6));
    for (let i = 0; i <= n; i++) {
      const x = run.x0 + ((run.x1 - run.x0) * i) / n;
      for (const k of [-1, 1]) {
        pos.push(x, 0, 0);
        dist.push(x);
        side.push(k);
        flag.push(run.flag);
        top.push(run.top);
      }
    }
    for (let i = 0; i < n; i++) {
      const a = first + i * 2;
      index.push(a, a + 2, a + 1, a + 1, a + 2, a + 3);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute("aDist", new THREE.Float32BufferAttribute(dist, 1));
  g.setAttribute("aSide", new THREE.Float32BufferAttribute(side, 1));
  g.setAttribute("aFlag", new THREE.Float32BufferAttribute(flag, 1));
  g.setAttribute("aTop", new THREE.Float32BufferAttribute(top, 1));
  g.setIndex(index);
  return g;
}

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
async function printType(text: string, family: string, fontPx: number, maxAniso: number) {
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
  const data = new Uint8Array(W * H * 4);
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
  const texture = new THREE.DataTexture(data, W, H, THREE.RGBAFormat);
  texture.colorSpace = THREE.NoColorSpace;
  texture.anisotropy = maxAniso;
  texture.magFilter = THREE.LinearFilter;
  texture.minFilter = THREE.LinearMipmapLinearFilter;
  texture.generateMipmaps = true;
  texture.needsUpdate = true;
  return { texture, width: W, height: H, pad, ascent, inkWidth, depthMax };
}

/* ---------------------------------------------------------------------------
 * Scene
 * ------------------------------------------------------------------------- */
const DEG = Math.PI / 180;
/** The printed word: its size (metres per em) and the gap between its last letter and the stroke. */
const WORD_EM = 6.4;
const WORD_GAP = 0.35;
/** The word's texels. */
const WORD_PX = 720;
/** How far the word's pen travels while one glyph is drawn (m). */
const WORD_SOFT = 3.2;

/* Materials: the house's library (concept_two_storey.py's names), calibrated for the page,
 * with how each arrives: by the course (m) and how early or late each block, board or panel is (m). */
type Kind = "paper" | "glass" | "textured" | "metal" | "flat" | "glow";
type TextureName = keyof typeof TEXTURES;

interface Spec {
  kind: Kind;
  map?: TextureName;
  rough?: TextureName;
  /** Metres per texture repeat. */
  tile?: number;
  /** Stone courses / boards (metres). */
  block?: [number, number];
  joint?: number;
  tint?: [number, number, number];
  saturation?: number;
  rotate?: boolean;
  roughness?: [number, number];
  /** Base colour (linear) for metal / flat / glow. */
  base?: [number, number, number];
  course?: number;
  jitter?: number;
  /** How much each block, board or panel differs in tone (0–1). */
  vary?: number;
  /** Horizontal faces mapped from the world (x, −z), in metres. */
  planar?: boolean;
  /** Courses laid in a running bond. */
  bond?: boolean;
}

/** Texture files, with their mean colour (sRGB) standing in until they arrive. */
const TEXTURES = {
  travertine: { file: "travertine_color.jpg", color: true, mean: [0.876, 0.797, 0.675] },
  travertineRough: { file: "travertine_rough.jpg", color: false, mean: [0.037, 0.037, 0.037] },
  walnut: { file: "walnut_color.jpg", color: true, mean: [0.618, 0.484, 0.38] },
  walnutRough: { file: "walnut_rough.jpg", color: false, mean: [0.556, 0.556, 0.556] },
  boucle: { file: "boucle_color.jpg", color: true, mean: [0.768, 0.765, 0.758] },
  wool: { file: "wool_color.jpg", color: true, mean: [0.736, 0.69, 0.579] },
} as const;

const STONE: Spec = { kind: "textured", map: "travertine", rough: "travertineRough", tile: 1.2, block: [1.2, 0.6], tint: [1.05, 1.02, 0.97], saturation: 0.42, vary: 0.15 };
const WALNUT: Spec = { kind: "textured", map: "walnut", rough: "walnutRough", tile: 0.9, block: [2.4, 0.07], tint: [0.72, 0.64, 0.6], saturation: 1.05, roughness: [0.38, 0.6], jitter: 0.3, vary: 0.15 };
const SPECS: Record<string, Spec> = {
  // The line: stacked travertine in thin courses, each stone its own tone.
  ledgestone: { ...STONE, block: [0.62, 0.105], joint: 0.007, bond: true, tint: [1.02, 0.95, 0.86], saturation: 0.6, roughness: [0.6, 0.85], course: 0.42, jitter: 0.7, vary: 0.34 },
  travertine: { ...STONE, saturation: 0.6, roughness: [0.42, 0.62], jitter: 0.3 },
  travertine_floor: { ...STONE, saturation: 0.55, tint: [1.06, 1.0, 0.92], joint: 0.003, roughness: [0.3, 0.5], jitter: 0.15 },
  walnut: WALNUT,
  walnut_v: { ...WALNUT, block: [0.6, 2.7], joint: 0.004, rotate: true, tint: [0.7, 0.62, 0.58], jitter: 0.6 },
  // Oiled thermo-ash outside, paler and warmer than the walnut within.
  deck: { ...WALNUT, tile: 1.4, block: [2.4, 0.145], joint: 0.006, planar: true, tint: [0.98, 0.82, 0.72], saturation: 0.72, roughness: [0.5, 0.7] },
  soffit: { ...WALNUT, tile: 1.4, block: [3.0, 0.095], joint: 0.008, planar: true, tint: [1.34, 1.1, 0.86], saturation: 0.85, roughness: [0.6, 0.7], jitter: 0.5 },
  slat: { ...WALNUT, tile: 1.2, block: [0.15, 3.4], rotate: true, tint: [1.06, 0.85, 0.7], saturation: 0.95, roughness: [0.5, 0.6], jitter: 0.5, vary: 0.22 },
  boucle: { kind: "textured", map: "boucle", tile: 0.25, tint: [1, 0.95, 0.86], saturation: 0.35, roughness: [0.9, 1], jitter: 0.2 },
  wool: { kind: "textured", map: "wool", tile: 0.6, tint: [1.04, 0.98, 0.9], saturation: 0.7, roughness: [1, 1] },
  bronze: { kind: "metal", base: [0.34, 0.22, 0.11], roughness: [0.36, 0.36] },
  bronze_dark: { kind: "metal", base: [0.075, 0.05, 0.032], roughness: [0.42, 0.42] },
  backing: { kind: "flat", base: [0.0085, 0.0079, 0.0072] },
  render: { kind: "flat", base: [0.787, 0.729, 0.621] },
  plaster: { kind: "flat", base: [0.848, 0.807, 0.729] },
  roof_top: { kind: "flat", base: [0.107, 0.095, 0.078] },
  velvet: { kind: "flat", base: [0.089, 0.1, 0.033] },
  linen: { kind: "flat", base: [0.787, 0.748, 0.656] },
  rust: { kind: "flat", base: [0.274, 0.059, 0.02] },
  canvas: { kind: "flat", base: [0.5, 0.36, 0.22] },
  terracotta: { kind: "flat", base: [0.393, 0.147, 0.073] },
  ceramic: { kind: "flat", base: [0.748, 0.692, 0.587] },
  soot: { kind: "flat", base: [0.0025, 0.0023, 0.002] },
  bark: { kind: "flat", base: [0.073, 0.059, 0.047] },
  foliage: { kind: "flat", base: [0.171, 0.205, 0.107] },
  glass: { kind: "glass" },
  glass_rail: { kind: "glass" },
  lamp: { kind: "glow", base: [2.2, 1.55, 0.95] },
  lamp_soft: { kind: "glow", base: [1.5, 1.08, 0.7] },
  ember: { kind: "glow", base: [1.7, 0.45, 0.1] },
  flame: { kind: "glow", base: [2.1, 1.05, 0.38] },
  // The page, and the garden once matter spreads into it.
  paper: { kind: "paper" },
};

export async function createLineMotion(opts: LineMotionOptions): Promise<LineMotionScene> {
  const { canvas, base } = opts;

  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true, powerPreference: "high-performance" });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 1.75));
  renderer.setClearColor(0x000000, 0);
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.NoToneMapping;
  const maxAniso = Math.min(8, renderer.capabilities.getMaxAnisotropy());

  const loader = new THREE.TextureLoader();
  const lightmap = async (file: string) => {
    const t = await loader.loadAsync(`${base}${file}`);
    t.colorSpace = THREE.SRGBColorSpace;
    t.flipY = false;
    t.generateMipmaps = false;
    t.minFilter = THREE.LinearFilter;
    t.magFilter = THREE.LinearFilter;
    return t;
  };
  const [meta, gltf, lmHouse, lmPaper, printed] = await Promise.all([
    fetch(`${base}house-meta.json`).then((r) => r.json() as Promise<HouseMeta>),
    new GLTFLoader().loadAsync(`${base}house.glb`),
    lightmap("lightmap-house.webp"),
    lightmap("lightmap-paper.webp"),
    printType(opts.word, opts.typeFamily, WORD_PX, maxAniso),
  ]);

  // Where the word lies: baseline on z = 0, its last letter just short of the stroke, which
  // reaches the line's first stone 0.6 m on.
  const mPerPx = WORD_EM / WORD_PX;
  const lineStart = LINE_X0 - 0.6;
  const typeX1 = lineStart - WORD_GAP + printed.pad * mPerPx;
  const typeX0 = typeX1 - printed.width * mPerPx;
  const typeZ0 = -(printed.pad + printed.ascent) * mPerPx;
  const typeZ1 = typeZ0 + printed.height * mPerPx;
  const type = { wordStart: typeX0 + printed.pad * mPerPx, wordEnd: lineStart - WORD_GAP };

  const lm = meta.lightmap;
  const [px0, px1, py0, py1] = lm.paper;
  const shared = {
    uPaper: { value: new THREE.Color("#f9f5ef") },
    uPoche: { value: new THREE.Color("#2a231e") },
    uModel: { value: new THREE.Color("#faf7f1") },
    uWallFront: { value: -100 },
    uWave: { value: WAVE },
    uFloor: { value: 0 },
    uStorey1: { value: 0 },
    uStorey2: { value: 0 },
    uLightFront: { value: -100 },
    uLightBlend: { value: 6 },
    uMatter: { value: MATTER_FROM },
  };
  const sun = meta.sun.vector;
  const surfaceUniforms = {
    ...shared,
    uLm: { value: lmHouse },
    uLmPaper: { value: lmPaper },
    uLmNorm: { value: new THREE.Vector3(1 / lm.paperLit[0], 1 / lm.paperLit[1], 1 / lm.paperLit[2]) },
    // The page's bake (x0, z0, x1, z1 in three.js; Blender's y is −z).
    uPaperRect: { value: new THREE.Vector4(px0, -py1, px1, -py0) },
    uType: { value: printed.texture },
    uTypeRect: { value: new THREE.Vector4(typeX0, typeZ0, typeX1, typeZ1) },
    uTypeInk: { value: new THREE.Color("#292622") },
    uInk: { value: new THREE.Vector2(1e6, WORD_SOFT) },
    uInkDepth: { value: printed.depthMax * mPerPx },
    uGuide: { value: new THREE.Vector3(1e6, 0, 0.02) },
    uGuideInk: { value: new THREE.Color("#a59c8f") },
    uSunDir: { value: new THREE.Vector3(sun[0], sun[2], -sun[1]).normalize() },
    uAir: { value: 0 },
    /** Matter sits a step below the page, so lit stone keeps its texture. */
    uExposure: { value: 0.88 },
  };

  // Textures follow once the study is ready (matter comes late); their mean colour stands in.
  const pixel = (rgb: readonly number[], srgb: boolean) => {
    const t = new THREE.DataTexture(new Uint8Array([...rgb.map((c) => Math.round(c * 255)), 255]), 1, 1);
    t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
    t.needsUpdate = true;
    return t;
  };
  const textureEntries = Object.entries(TEXTURES) as [TextureName, (typeof TEXTURES)[TextureName]][];
  const textures = {} as Record<TextureName, THREE.IUniform<THREE.Texture>>;
  for (const [name, t] of textureEntries) textures[name] = { value: pixel(t.mean, t.color) };
  const smooth0 = { value: pixel([0, 0, 0], false) };

  const materialCache = new Map<string, THREE.ShaderMaterial>();
  const materialFor = (name: string) => {
    if (!SPECS[name] && process.env.NODE_ENV !== "production") console.warn(`[FAI] Line to Place: no material "${name}"; stone stands in.`);
    const key = SPECS[name] ? name : "travertine";
    const cached = materialCache.get(key);
    if (cached) return cached;
    const spec = SPECS[key];
    const defines: Record<string, string> = { [`KIND_${spec.kind.toUpperCase()}`]: "" };
    if (spec.rotate) defines.ROTATE = "";
    if (spec.planar) defines.PLANAR = "";
    if (spec.bond) defines.BOND = "";
    const material = new THREE.ShaderMaterial({
      name: key,
      defines,
      uniforms: {
        ...surfaceUniforms,
        uColorMap: textures[spec.map ?? "travertine"],
        uRoughMap: spec.rough ? textures[spec.rough] : smooth0,
        uTile: { value: spec.tile ?? 1 },
        uBlock: { value: new THREE.Vector2(...(spec.block ?? [1e4, 1e4])) },
        uJoint: { value: spec.joint ?? 0 },
        uTint: { value: new THREE.Vector3(...(spec.tint ?? [1, 1, 1])) },
        uSat: { value: spec.saturation ?? 1 },
        uRough: { value: new THREE.Vector2(...(spec.roughness ?? [0.5, 0.5])) },
        uBase: { value: new THREE.Vector3(...(spec.base ?? [0.8, 0.8, 0.8])) },
        uCourse: { value: spec.course ?? 0 },
        uJitter: { value: spec.jitter ?? 0 },
        uVary: { value: spec.vary ?? 0.15 },
      },
      vertexShader: SURFACE_VERTEX,
      fragmentShader: SURFACE_FRAGMENT,
      side: spec.kind === "paper" ? THREE.FrontSide : THREE.DoubleSide,
      transparent: spec.kind === "glass",
      depthWrite: spec.kind !== "glass",
      // Surfaces sit a hair behind their own edges, so the drawing's lines win.
      polygonOffset: true,
      polygonOffsetFactor: 1,
      polygonOffsetUnits: 1,
    });
    materialCache.set(key, material);
    return material;
  };

  const scene = new THREE.Scene();
  const house = gltf.scene;
  scene.add(house);
  house.updateMatrixWorld(true);

  // Lines: every crease edge of the model, tagged with its part, its place along
  // the line and the order in which the plan draws it.
  const L = { pos: [] as number[], group: [] as number[], s: [] as number[], along: [] as number[], start: [] as number[], dur: [] as number[], len: [] as number[], dash: [] as number[] };
  let seed = 7;
  const rand = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  const RANGE: Record<number, [number, number]> = { 1: [15.6, 46.0], 2: [15.6, 42.6] };
  const a = new THREE.Vector3();
  const b = new THREE.Vector3();
  const pushEdges = (geometry: THREE.BufferGeometry, matrix: THREE.Matrix4, group: number, angle: number) => {
    const edges = new THREE.EdgesGeometry(geometry, angle);
    const p = edges.getAttribute("position");
    for (let i = 0; i < p.count; i += 2) {
      a.fromBufferAttribute(p, i).applyMatrix4(matrix);
      b.fromBufferAttribute(p, i + 1).applyMatrix4(matrix);
      // Draw from the west end (or the north end of a north–south line).
      const flip = Math.abs(b.x - a.x) >= Math.abs(b.z - a.z) ? a.x > b.x : a.z > b.z;
      const [p0, p1] = flip ? [b, a] : [a, b];
      const len = p0.distanceTo(p1);
      const [x0, x1] = RANGE[group] ?? [LINE_X0, LINE_END];
      const start = 0.72 * THREE.MathUtils.clamp(((p0.x + p1.x) / 2 - x0) / (x1 - x0), 0, 1) + 0.08 * rand();
      const dur = THREE.MathUtils.clamp(len / 24, 0.02, 0.2);
      // Above the plan's cut (the first floor's underside and up): dashed while it lies on the floor.
      const dash = group === 2 && Math.min(p0.y, p1.y) > SLAB1 - 0.05;
      for (const [q, along] of [
        [p0, 0],
        [p1, 1],
      ] as const) {
        L.pos.push(q.x, q.y, q.z);
        L.group.push(group);
        L.s.push(group === 0 ? q.x : -1);
        L.along.push(along);
        L.start.push(start);
        L.dur.push(dur);
        L.len.push(len);
        L.dash.push(dash ? 1 : 0);
      }
    }
    edges.dispose();
  };

  house.traverse((o) => {
    const mesh = o as THREE.Mesh;
    if (!mesh.isMesh) return;
    const old = mesh.material as THREE.Material;
    const matName = old.name;
    old.dispose();
    const owner = mesh.parent && mesh.parent !== house ? mesh.parent.name : mesh.name;
    const group = groupOf(owner);
    mesh.material = materialFor(matName);
    if (SPECS[matName]?.kind === "glass") mesh.renderOrder = 1;
    mesh.frustumCulled = false; // vertices move in the shader

    const geo = mesh.geometry;
    const pos = geo.getAttribute("position");
    const s = new Float32Array(pos.count).fill(-1);
    if (group === 0) {
      const v = new THREE.Vector3();
      for (let i = 0; i < pos.count; i++) s[i] = v.fromBufferAttribute(pos, i).applyMatrix4(mesh.matrixWorld).x;
    }
    geo.setAttribute("aGroup", new THREE.Float32BufferAttribute(new Float32Array(pos.count).fill(group), 1));
    geo.setAttribute("aS", new THREE.Float32BufferAttribute(s, 1));
    // Columns are smooth cylinders: every facet edge, so the bundle reads as one fine column.
    pushEdges(geo, mesh.matrixWorld, group, owner === "frame_columns" ? 5 : 20);
  });

  // The sheet: wide enough that a low camera still stands on the page (the bake is read by position).
  const sheetGeo = new THREE.PlaneGeometry(640, 640, 32, 32).rotateX(-Math.PI / 2).translate(31, 0, 8);
  const sheetCount = sheetGeo.getAttribute("position").count;
  sheetGeo.setAttribute("aGroup", new THREE.Float32BufferAttribute(new Float32Array(sheetCount).fill(-1), 1));
  sheetGeo.setAttribute("aS", new THREE.Float32BufferAttribute(new Float32Array(sheetCount).fill(-1), 1));
  const sheet = new THREE.Mesh(sheetGeo, materialFor("paper"));
  sheet.frustumCulled = false;
  scene.add(sheet);

  const lineGeo = new THREE.BufferGeometry();
  lineGeo.setAttribute("position", new THREE.Float32BufferAttribute(L.pos, 3));
  lineGeo.setAttribute("aGroup", new THREE.Float32BufferAttribute(L.group, 1));
  lineGeo.setAttribute("aS", new THREE.Float32BufferAttribute(L.s, 1));
  lineGeo.setAttribute("aAlong", new THREE.Float32BufferAttribute(L.along, 1));
  lineGeo.setAttribute("aStart", new THREE.Float32BufferAttribute(L.start, 1));
  lineGeo.setAttribute("aDur", new THREE.Float32BufferAttribute(L.dur, 1));
  lineGeo.setAttribute("aLen", new THREE.Float32BufferAttribute(L.len, 1));
  lineGeo.setAttribute("aDash", new THREE.Float32BufferAttribute(L.dash, 1));
  const lineMat = new THREE.ShaderMaterial({
    uniforms: { ...shared, uInk: { value: new THREE.Color("#7d6139") }, uDraw: { value: new THREE.Vector3() } },
    vertexShader: LINE_VERTEX,
    fragmentShader: LINE_FRAGMENT,
    transparent: true,
    depthWrite: false,
  });
  const lines = new THREE.LineSegments(lineGeo, lineMat);
  lines.frustumCulled = false;
  lines.renderOrder = 3;
  scene.add(lines);

  const strokeMat = new THREE.ShaderMaterial({
    uniforms: {
      ...shared,
      uPen: { value: 0 },
      uSwell: { value: 0 },
      uHair: { value: 0.05 },
      uHairInk: { value: new THREE.Color("#292622") },
    },
    vertexShader: STROKE_VERTEX,
    fragmentShader: STROKE_FRAGMENT,
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
  });
  const stroke = new THREE.Mesh(strokeGeometry(lineStart), strokeMat);
  stroke.frustumCulled = false;
  stroke.renderOrder = 2;
  scene.add(stroke);

  const blank = pixel([0, 0, 0], false);
  const photoUniforms = {
    uPhoto: { value: blank as THREE.Texture },
    uDepth: { value: blank as THREE.Texture },
    uPhotoMap: { value: new THREE.Vector4() },
    uDepthMap: { value: new THREE.Vector4() },
    uTan: { value: new THREE.Vector4() },
    uT: { value: 0 },
    uShow: { value: 0 },
  };
  const photoMat = new THREE.ShaderMaterial({
    uniforms: { ...shared, ...photoUniforms },
    vertexShader: PHOTO_VERTEX,
    fragmentShader: PHOTO_FRAGMENT,
    transparent: true,
    depthTest: false,
    depthWrite: false,
  });
  const photoQuad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), photoMat);
  photoQuad.frustumCulled = false;
  photoQuad.renderOrder = 10; // after everything, glass included
  photoQuad.visible = false;
  scene.add(photoQuad);

  /* -------------------------------------------------------------------------
   * Camera: a bearing, a tilt and a field of view around a target. The field
   * of view is a dolly zoom: narrow and far reads as a drawing, wide and near
   * as a view; the framing (fitW × fitH at the target) is kept.
   * ----------------------------------------------------------------------- */
  const camera = new THREE.PerspectiveCamera();
  const f = new THREE.Vector3();
  const r = new THREE.Vector3();
  const u = new THREE.Vector3();
  const look = new THREE.Vector3();
  const rel = new THREE.Vector3();
  /** The finale photograph (once its description has arrived) and the station it was taken from. */
  const photo = {
    meta: null as PhotoMeta | null,
    station: new THREE.Vector3(),
    textures: new Map<string, THREE.Texture>(),
    readyAt: new Map<string, number>(),
    pending: new Set<string>(),
    /** Its images may load (after the materials' textures). */
    go: false,
    /** The camera looks the way the photograph does. */
    aligned: false,
  };
  /** The lens shifts of the projection (NDC): x for the station's framing, y the rising front. */
  const shift = { x: 0, y: 0 };
  const intro = { pen: Infinity, word: Infinity, guide: 1, guideAlpha: 0 };
  const place = (st: MotionState, w: number, h: number) => {
    const az = st.az * DEG;
    const el = st.el * DEG;
    f.set(Math.sin(az) * Math.cos(el), -Math.sin(el), -Math.cos(az) * Math.cos(el));
    r.set(Math.cos(az), 0, Math.sin(az));
    u.crossVectors(r, f).normalize();
    const mpp = Math.max(st.fitW / w, st.fitH / h);
    let tanV = Math.tan((Math.max(0.3, st.fov) * DEG) / 2);
    let dist = (mpp * h) / 2 / tanV;
    look.set(st.tx, st.ty, st.tz).addScaledVector(r, -st.sx * w * mpp).addScaledVector(u, -st.sy * h * mpp);
    camera.position.copy(look).addScaledVector(f, -dist);
    shift.x = 0;
    shift.y = st.rise;
    const meta = photo.meta;
    // Only a view in the photograph's own direction can become it.
    photo.aligned = !!meta && Math.abs(st.az - meta.az) < 0.01 && Math.abs(st.el - meta.el) < 0.01;
    if (st.lock > 0 && meta && photo.aligned) {
      // From the photograph's station, the same fitW × fitH around the target, framed by
      // the field of view (and a lens shift), and never beyond the photograph's edges.
      const [x0, x1, y0, y1] = meta.window;
      const aspect = w / h;
      rel.copy(look).sub(photo.station);
      const d = Math.max(1, rel.dot(f));
      const cx = rel.dot(r) / d;
      const cy = rel.dot(u) / d;
      const fit = Math.max(st.fitH / 2, st.fitW / 2 / aspect) / d;
      const tv = Math.min(fit, (x1 - cx) / aspect, (cx - x0) / aspect, (y1 - cy) / (1 + st.rise), (cy - y0) / (1 - st.rise));
      const k = st.lock;
      camera.position.lerp(photo.station, k);
      tanV += (tv - tanV) * k;
      dist += (d - dist) * k;
      shift.x = (k * cx) / (tanV * aspect);
      shift.y = st.rise + (k * cy) / tanV;
    }
    camera.up.copy(u);
    camera.lookAt(rel.copy(camera.position).add(f));
    camera.fov = (2 * Math.atan(tanV)) / DEG;
    camera.aspect = w / h;
    camera.near = Math.max(0.3, dist - 170);
    camera.far = dist + 220;
    camera.updateProjectionMatrix();
    if (shift.x || shift.y) {
      // Lens shifts (as on a view camera): the image moves, the verticals stay upright.
      camera.projectionMatrix.elements[8] = shift.x;
      camera.projectionMatrix.elements[9] = shift.y;
      camera.projectionMatrixInverse.copy(camera.projectionMatrix).invert();
    }
    camera.updateMatrixWorld();
    return mpp;
  };

  const state: MotionState = {
    tx: 0, ty: 0, tz: 0, az: 0, el: 90, fov: 1, fitW: 40, fitH: 20, sx: 0, sy: 0,
    pen: LINE_END, swell: 0, outline: 0, floorPlan: 0, roofPlan: 0,
    wall: -WAVE, floor: 0, storey1: 0, storey2: 0, light: -100, matter: MATTER_FROM, rise: 0, air: 0, lock: 0, photo: 0,
  };
  const view = { x: 0, z: 0, az: 0, l: -1, r: 1 };

  // Notes ride with their part of the house (the same lift as the shader).
  const smooth = (t: number) => t * t * (3 - 2 * t);
  const liftPoint = (at: Vec3, group: number, out: THREE.Vector3) => {
    const [x, y, z] = at;
    if (group === 0) return out.set(x, y * smooth(THREE.MathUtils.clamp((state.wall - x) / WAVE, 0, 1)), z);
    if (group === 1) return out.set(x, y * state.floor, z);
    return out.set(x, FLOOR * state.floor + (Math.min(y, L1) - FLOOR) * state.storey1 + Math.max(y - L1, 0) * state.storey2, z);
  };
  const projected = new THREE.Vector3();

  let w = 1;
  let h = 1;
  let portrait = false;
  let disposed = false;
  // The photograph for this orientation, and the depth that orders its arrival
  // (once the materials' textures are in: the photograph is needed last).
  const loadPhoto = () => {
    const meta = photo.meta;
    if (!meta || !photo.go) return;
    for (const file of [meta.depth.file, meta.images[portrait ? "portrait" : "landscape"].file]) {
      if (photo.textures.has(file) || photo.pending.has(file)) continue;
      photo.pending.add(file);
      loader.loadAsync(`${base}${PHOTO_DIR}${file}`).then(
        (t) => {
          if (disposed) return t.dispose();
          if (file === meta.depth.file) {
            t.colorSpace = THREE.NoColorSpace; // data: its bytes are the values
            t.generateMipmaps = false;
            t.minFilter = THREE.LinearFilter;
          } else {
            t.colorSpace = THREE.SRGBColorSpace;
            t.anisotropy = maxAniso;
          }
          renderer.initTexture(t);
          photo.textures.set(file, t);
          photo.readyAt.set(file, performance.now());
          invalidate();
        },
        (error) => console.warn(`[FAI] Line to Place: ${file} did not load; the live model ends the study.`, error),
      );
    }
  };
  const resize = () => {
    w = Math.max(1, canvas.clientWidth);
    h = Math.max(1, canvas.clientHeight);
    portrait = w / h <= 0.9; // as (max-aspect-ratio: 9/10), which picks the portrait camera
    renderer.setSize(w, h, false);
    for (const n of opts.notes) n.el.dataset.side = (portrait && n.portrait?.side) || n.side;
    loadPhoto();
    invalidate();
  };

  /** The stretch of the line the frame shows (metres east, at the camera's look). */
  const spanAt = (mpp: number) => {
    const half = ((Math.abs(r.x) * w + Math.abs(u.x) * h) * mpp) / 2;
    return { from: look.x - half, to: look.x + half };
  };

  /** Sets the photograph over the live frame; returns how fully it covers it (0–1). */
  const PHOTO_FADE_MS = 600;
  const photoLayer = (st: MotionState) => {
    const meta = photo.meta;
    const image = meta?.images[portrait ? "portrait" : "landscape"];
    const tex = image && photo.textures.get(image.file);
    const depth = meta && photo.textures.get(meta.depth.file);
    photoQuad.visible = false;
    if (!meta || !image || !tex || !depth || st.photo <= 0 || st.lock < 0.999 || !photo.aligned) return 0;
    // A photograph that arrives late fades in, rather than appearing at once.
    const since = Math.max(photo.readyAt.get(image.file) ?? 0, photo.readyAt.get(meta.depth.file) ?? 0);
    const show = Math.min(1, (performance.now() - since) / PHOTO_FADE_MS);
    if (show < 1) invalidate();
    // Screen -> tangents of the view -> each image's uv (its window of the image plane).
    const tv = Math.tan((camera.fov * DEG) / 2);
    const th = tv * camera.aspect;
    const map = (win: PhotoImage["window"], out: THREE.Vector4) =>
      out.set(th / (win[1] - win[0]), tv / (win[3] - win[2]), (shift.x * th - win[0]) / (win[1] - win[0]), (shift.y * tv - win[2]) / (win[3] - win[2]));
    map(image.window, photoUniforms.uPhotoMap.value);
    map(meta.depth.window, photoUniforms.uDepthMap.value);
    photoUniforms.uTan.value.set(th, tv, shift.x * th, shift.y * tv);
    photoUniforms.uPhoto.value = tex;
    photoUniforms.uDepth.value = depth;
    photoUniforms.uT.value = st.photo;
    photoUniforms.uShow.value = show;
    photoQuad.visible = true;
    return st.photo >= 1 ? show : 0;
  };

  let frameId = 0;
  const invalidate = () => {
    if (!frameId) frameId = requestAnimationFrame(draw);
  };
  const draw = () => {
    frameId = 0;
    const st = state;
    const mpp = place(st, w, h);
    const th = Math.tan((camera.fov * DEG) / 2) * camera.aspect;
    Object.assign(view, { x: camera.position.x, z: camera.position.z, az: st.az, l: (shift.x - 1) * th, r: (shift.x + 1) * th });
    // The word's pen, and the guide ruled across the frame.
    surfaceUniforms.uInk.value.set(Math.min(intro.word, 1e6), WORD_SOFT);
    const span = spanAt(mpp);
    surfaceUniforms.uGuide.value.set(span.from + Math.min(1, intro.guide) * (span.to - span.from + 0.4), intro.guideAlpha, mpp);
    // Once the photograph covers the screen, the model under it needn't be drawn.
    const covered = photoLayer(st) >= 1;
    house.visible = sheet.visible = lines.visible = stroke.visible = !covered;
    shared.uWallFront.value = st.wall;
    shared.uFloor.value = st.floor;
    shared.uStorey1.value = st.storey1;
    shared.uStorey2.value = st.storey2;
    shared.uLightFront.value = st.light;
    shared.uMatter.value = st.matter;
    surfaceUniforms.uAir.value = st.air;
    strokeMat.uniforms.uPen.value = Math.min(st.pen, intro.pen);
    strokeMat.uniforms.uSwell.value = st.swell;
    strokeMat.uniforms.uHair.value = 1.6 * mpp;
    (lineMat.uniforms.uDraw.value as THREE.Vector3).set(st.outline, st.floorPlan, st.roofPlan);
    renderer.render(scene, camera);
    for (const n of opts.notes) {
      liftPoint((portrait && n.portrait?.at) || n.at, n.group, projected).project(camera);
      const x = (projected.x * 0.5 + 0.5) * w;
      const y = (-projected.y * 0.5 + 0.5) * h;
      n.el.style.transform = `translate3d(${x.toFixed(1)}px, ${y.toFixed(1)}px, 0)`;
    }
    opts.onFrame?.();
  };

  const ro = new ResizeObserver(resize);
  ro.observe(canvas);
  resize();
  // Every program compiled now (the photograph's too), so no stage of the scroll waits on one.
  place(state, w, h);
  photoQuad.visible = true;
  renderer.compile(scene, camera);
  photoQuad.visible = false;

  // The textures, behind the first frame.
  const settling = textureEntries.map(([name, t]) =>
    loader.loadAsync(`${opts.textures}${t.file}`).then(
      (texture) => {
        if (disposed) return texture.dispose();
        texture.colorSpace = t.color ? THREE.SRGBColorSpace : THREE.NoColorSpace;
        texture.wrapS = texture.wrapT = THREE.RepeatWrapping;
        texture.anisotropy = maxAniso;
        renderer.initTexture(texture);
        textures[name].value.dispose();
        textures[name].value = texture;
        invalidate();
      },
      (error) => console.warn(`[FAI] Line to Place: ${t.file} did not load; its mean colour stands in.`, error),
    ),
  );
  // The finale photograph's description (the station locks the camera to), then its images.
  // Without it, the live model ends the study.
  fetch(`${base}${PHOTO_DIR}photo.json`)
    .then((res) => (res.ok ? (res.json() as Promise<PhotoMeta>) : Promise.reject(new Error(`HTTP ${res.status}`))))
    .then((meta) => {
      if (disposed) return;
      photo.meta = meta;
      photo.station.set(...meta.station);
      loadPhoto();
      invalidate();
    })
    .catch((error) => console.warn("[FAI] Line to Place: no finale photograph; the live model ends the study.", error));
  Promise.allSettled(settling).then(() => {
    photo.go = true;
    loadPhoto();
  });

  return {
    state,
    lineStart,
    lineEnd: LINE_END,
    wave: WAVE,
    matterFrom: MATTER_FROM,
    matterTo: MATTER_TO,
    intro,
    type,
    wordSoft: WORD_SOFT,
    span: () => spanAt(place(state, w, h)),
    view,
    invalidate,
    dispose() {
      disposed = true;
      cancelAnimationFrame(frameId);
      ro.disconnect();
      scene.traverse((o) => {
        const m = o as THREE.Mesh;
        if (m.geometry) m.geometry.dispose();
      });
      for (const m of [...materialCache.values(), lineMat, strokeMat, photoMat]) m.dispose();
      for (const t of [lmHouse, lmPaper, printed.texture, smooth0.value, blank, ...photo.textures.values(), ...Object.values(textures).map((u) => u.value)]) t.dispose();
      renderer.dispose();
    },
  };
}
