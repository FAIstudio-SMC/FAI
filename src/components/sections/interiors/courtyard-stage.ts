/*
 * The walk through the courtyard house, drawn live from the studio's six photographs (scripts/courtyard).
 *
 * - Colour: a photograph is dyed once, into a texture of its own, when a colour changes. For every pixel it is
 *   kept how much of it one thing covers, and how much a second one behind it; and the first one's pure colour.
 *   So an edge takes both new colours, and no rim of an old one is left. Untouched, it is the photograph itself.
 * - Camera: at first it only draws back, from the marble to the room (one photograph lies in the other, to the
 *   pixel). Then it walks: every photograph is a net whose knots know where they lie at each of the four places
 *   the photographs were taken from, so all of them move as one house while one gives way to the next. The
 *   doorway is cut out of its wall: the dining room already stands behind it. The furniture stands in the room,
 *   piece by piece, and passes by. At rest a photograph is shown exactly as it was taken.
 *
 * Nothing is drawn while nothing changes, but for the fire, while it is in view.
 */
import { asFound, colourOf, PICTURE, stations, thingOf } from "@/content/courtyard";
import type { Palette, Shade, Station, ThingId } from "@/content/courtyard";

import { courtyard, courtyardPicture } from "./courtyard-pictures";
import type { CourtyardFile, PictureId, SheetId } from "./courtyard-pictures";

const [PW, PH] = PICTURE;
const MOST = 12; // things a picture can hold, counted from 1; the last is the painting's cream
const CREAM = 11;
const CHANGE = 1.5;
/** The camera's pace: how fast it goes at most (steps of the walk a second), how quickly it gathers speed, how it comes to rest. */
const PACE = { top: 0.76, gather: 1.6, rest: 3.4 };
/** At the table it stands still while the paper comes: that goes this much faster. */
const BRISK = 2.6;
const WAYS = stations.map((s) => s.way);
const [ROOM, TABLE, END] = [WAYS[1], WAYS[2], WAYS[3]];
/** Where on the way from the room to the table the doorway view and the threshold lie (0 … 1): an even walk (scripts/courtyard/path.py). */
const KEYS = [0, 0.172, 0.839, 1] as const;
/** How close the marble is at first; and the middle of the opening picture, on the dark seam (picture px). */
const CLOSE = 20;
const SEAM = [702.6, 722.4] as const;
/** The doorway in its own photograph, and the opening on the threshold (px). */
const DOOR: readonly (readonly [number, number])[] = [
  [1144.1, 642],
  [1144.1, 117],
  [1501.8, 83],
  [1501.8, 655],
];
const OPENING = [306.5, 1362.5] as const;

/** The middle of the lamp over the table, in its photograph (px). */
const LAMP = [832, 248] as const;

type Vec2 = readonly [number, number];
type Vec4 = [number, number, number, number];
const linear = (hex: string) =>
  [1, 3, 5].map((i) => {
    const v = parseInt(hex.slice(i, i + 2), 16) / 255;
    return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
  });
const clamp01 = (v: number) => Math.min(1, Math.max(0, v));
const smooth = (a: number, b: number, v: number) => {
  const t = clamp01((v - a) / (b - a));
  return t * t * (3 - 2 * t);
};

/** How much each of the four places counts on the way between them: one curve through all, without a corner. */
function along(t: number): Vec4 {
  const w: Vec4 = [0, 0, 0, 0];
  if (t <= 0) return [1, 0, 0, 0];
  if (t >= 1) return [0, 0, 0, 1];
  const i = KEYS.findIndex((k) => k > t) - 1;
  const h = KEYS[i + 1] - KEYS[i];
  const s = (t - KEYS[i]) / h;
  const [s2, s3] = [s * s, s * s * s];
  w[i] += 2 * s3 - 3 * s2 + 1;
  w[i + 1] += 3 * s2 - 2 * s3;
  // The direction at a place: the mean of the way there and the way on, the nearer one counting more.
  const lean = (j: number, k: number) => {
    const step = (a: number, by: number) => {
      const d = KEYS[a + 1] - KEYS[a];
      w[a + 1] += (k * by) / d;
      w[a] -= (k * by) / d;
    };
    if (j === 0 || j === 3) return step(j === 0 ? 0 : 2, 1);
    const [before, after] = [KEYS[j] - KEYS[j - 1], KEYS[j + 1] - KEYS[j]];
    step(j - 1, after / (before + after));
    step(j, before / (before + after));
  };
  lean(i, h * (s3 - 2 * s2 + s));
  lean(i + 1, h * (s3 - s2));
  return w;
}

const FULL = `#version 300 es
in vec2 q; void main(){ gl_Position = vec4(q, 0., 1.); }`;

/* A photograph, dyed. */
const DYE = `#version 300 es
precision highp float;
precision highp int;
uniform sampler2D tFront, tWhat, tDye;
uniform vec2 uSize;
uniform vec4 uFrom[${MOST}], uTo[${MOST}];  // colour (linear); 0: as in the picture, 1: this colour
uniform vec3 uRef[${MOST}];
uniform vec4 uTake[${MOST}];         // variation kept, contrast, strength, reach
uniform vec4 uP[${MOST}];            // progress; where it starts; 1: leather
out vec4 o;
const vec3 LUM = vec3(.2126, .7152, .0722);
const vec3 DAY = vec3(1.05, .955, .81);   // the light in the house: whatever is put there stands in it
vec3 dec(vec3 c){ return mix(c / 12.92, pow((c + .055) / 1.055, vec3(2.4)), step(.04045, c)); }
vec3 enc(vec3 c){ c = clamp(c, 0., 1.); return mix(c * 12.92, 1.055 * pow(c, vec3(1. / 2.4)) - .055, step(.0031308, c)); }
float hash(vec2 p){ p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
float noise(vec2 p){ vec2 i = floor(p), f = fract(p); f = f * f * (3. - 2. * f);
  return mix(mix(hash(i), hash(i + vec2(1, 0)), f.x), mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), f.x), f.y); }
/* How much of the new colour is on, at a point of the thing: it spreads from the touch, along the grain. */
float laid(vec2 p, vec4 P, float reach){
  if (P.x >= 1.) return 1.;
  if (P.x <= 0.) return 0.;
  float d = distance(p, P.yz) / reach + (noise(p / 38.) - .5) * .12 + (noise(p / 9.) - .5) * .04;
  return smoothstep(0., .13, P.x * 1.28 - d - .02);
}
vec3 dressed(vec3 c, vec3 ref, vec3 to, vec4 take, bool hide){
  to *= DAY;
  if (hide) {
    // Leather, suede, oil paint: what it is dyed, and the light it throws back, taken apart and put together again.
    float k = ref.b / ref.r;
    float sheen = max(0., c.b - c.r * k) / (1. - k);
    float body = max(0., c.r - sheen) / ref.r;
    float pale = dot(to, LUM);
    return to * take.z * pow(body, mix(1.05, .62, smoothstep(.04, .6, pale))) + sheen * (.75 + .25 * pale) * vec3(1., .96, .9);
  }
  vec3 s = c / ref;
  float l = dot(s, vec3(.3, .55, .15));
  vec3 v = to * pow(l, take.y) * mix(vec3(1.), s / max(l, .001), take.x) * take.z;
  return v / (1. + max(vec3(0.), v - .62) * .75);
}
/* A thing's own colour, as it is now. */
vec3 now(int id, vec3 c, vec2 p){
  int by = id == ${CREAM} ? 1 : id;     // the cream strokes of the painting change with the painting
  vec4 k = mix(uFrom[by], uTo[by], laid(p, uP[by], uTake[by].w));
  if (k.a <= 0.) return c;
  if (id == ${CREAM}) return mix(c, dot(c, LUM) * vec3(1.2, 1., .62), .8 * k.a);
  return mix(c, dressed(c, uRef[by], k.rgb, uTake[by], uP[by].w > .5), k.a);
}
bool changed(int id){ int by = id == ${CREAM} ? 1 : id; return id > 0 && uFrom[by].a + uTo[by].a > .5; }
void main(){
  ivec2 at = ivec2(gl_FragCoord.xy);
  vec3 raw = texelFetch(tFront, at, 0).rgb;
  o = vec4(raw, 1.);
  vec3 w = texelFetch(tWhat, at, 0).rgb;   // how much of the pixel the first thing covers, and the second; which they are
  int ids = int(w.b * 255. + .5), a = ids >> 4, b = ids & 15;
  if (w.r <= 0. || !(changed(a) || changed(b))) return;
  vec2 p = gl_FragCoord.xy * ${PW}. / uSize.x;
  vec3 c = dec(raw);
  // Where a thing covers only part of a pixel, its own colour comes from just inside it, in the pixel's own shade.
  vec3 A = mix(dec(texture(tDye, gl_FragCoord.xy / uSize).rgb), c, smoothstep(.9, 1., w.r));
  A *= clamp(dot(c, LUM) / max(dot(A, LUM) * w.r, 1e-5), 0., 1.);
  vec3 B = max(c - A * w.r, 0.) / max(1. - w.r, .04);
  vec3 rest = max(c - A * w.r - B * w.g, 0.);   // what is neither stays as it was
  o.rgb = enc(rest + (changed(a) ? now(a, A, p) : A) * w.r + (w.g > 0. && changed(b) ? now(b, B, p) : B) * w.g);
}`;

/* The house. A knot is kept as a ray and how far it goes, at each of the four places: the camera can go straight past it. */
const WALK_V = `#version 300 es
precision highp float;
in vec3 aA, aB, aC, aD, aMap;
uniform vec4 uW;                  // how much each place counts now
uniform vec4 uView;               // picture point at the top left; clip units per picture px
uniform float uIn;                // the two nearest chairs come in, by less than a pixel
out vec3 vMap, vTurn, vEnd;
void main(){
  vec3 p = aA * uW.x + aB * uW.y + aC * uW.z + aD * uW.w;
  vec2 m = aMap.xy / aMap.z;
  if (uIn > 0. && m.y > .6 && m.y < .93) p.x += p.z * uIn * (smoothstep(.34, .37, m.x) * (1. - smoothstep(.45, .48, m.x)) - smoothstep(.52, .55, m.x) * (1. - smoothstep(.64, .67, m.x)));
  gl_Position = vec4((p.x - uView.x * p.z) * uView.z - p.z, p.z - (p.y - uView.y * p.z) * uView.w, 0., p.z);
  vMap = aMap; vTurn = aB; vEnd = aD;
}`;
const WALK_F = `#version 300 es
precision highp float;
uniform sampler2D tSheet, tCut;
uniform vec2 uSize;
uniform float uK, uKeep, uAside, uSharp;
uniform vec4 uRim;                // a soft border: left, top, right, bottom (share of the picture)
uniform vec4 uPiece;              // which piece of furniture
uniform int uCut;                 // 1: a piece of furniture ; 3: round the doorway ; 4: round the opening on the threshold ; 5: inside it
uniform vec3 uLine[3];
uniform vec2 uFold;               // its sides go on, mirrored
uniform vec4 uFire;               // the flames: left, top, right, foot (share of the picture); how alive they are, and when
uniform vec3 uAlive;
in vec3 vMap, vTurn, vEnd;
out vec4 o;
float hash(vec2 p){ p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
float noise(vec2 p){ vec2 i = floor(p), f = fract(p); f = f * f * (3. - 2. * f);
  return mix(mix(hash(i), hash(i + vec2(1, 0)), f.x), mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), f.x), f.y); }
/* Larger than it was taken (a big screen): a curve through the pixels, not a straight line between them. */
vec3 fine(vec2 uv){
  vec2 p = uv * uSize - .5, i = floor(p), f = p - i;
  vec2 w0 = f * (-.5 + f * (1. - .5 * f)), w1 = 1. + f * f * (-2.5 + 1.5 * f), w2 = f * (.5 + f * (2. - 1.5 * f)), w3 = f * f * (-.5 + .5 * f);
  vec2 g = w1 + w2, a = (i - .5) / uSize, b = (i + .5 + w2 / g) / uSize, c = (i + 2.5) / uSize;
  vec4 s = textureLod(tSheet, vec2(b.x, a.y), 0.) * g.x * w0.y + textureLod(tSheet, vec2(a.x, b.y), 0.) * w0.x * g.y + textureLod(tSheet, b, 0.) * g.x * g.y
         + textureLod(tSheet, vec2(c.x, b.y), 0.) * w3.x * g.y + textureLod(tSheet, vec2(b.x, c.y), 0.) * g.x * w3.y;
  return clamp(s.rgb / s.a, 0., 1.);
}
void main(){
  vec2 uv = vMap.xy / vMap.z, px = uv * uSize;
  float a = uK;
  if (uKeep > 0.) a = max(a, smoothstep(${PH}. - uKeep, ${PH}., vEnd.y / vEnd.z));
  if (uAside > 0.) a = max(a, 1. - smoothstep(-70., 0., vTurn.x / vTurn.z));   // what the next photograph no longer shows
  vec4 rim = smoothstep(vec4(0.), max(uRim, 1e-5), vec4(uv, 1. - uv));
  a *= mix(1., rim.x, step(1e-5, uRim.x)) * mix(1., rim.y, step(1e-5, uRim.y)) * mix(1., rim.z, step(1e-5, uRim.z)) * mix(1., rim.w, step(1e-5, uRim.w));
  if (uCut == 1) {
    a *= dot(texture(tCut, uv), uPiece) * step(0., min(min(uv.x, uv.y), min(1. - uv.x, 1. - uv.y)));
  } else if (uCut == 3) {
    float in_ = smoothstep(-.8, .8, min(dot(uLine[0], vec3(px, 1.)), min(dot(uLine[1], vec3(px, 1.)), dot(uLine[2], vec3(px, 1.)))));
    a *= 1. - in_ * (1. - smoothstep(-46., -2., px.y - mix(642., 655., (px.x - 1144.1) / 357.7)));
  } else if (uCut == 4) {
    a *= smoothstep(-.8, .8, max(uFold.x - px.x, px.x - uFold.y));
  } else if (uCut == 5) {
    a *= smoothstep(2., 34., min(px.x - uFold.x, uFold.y - px.x));
  } else if (uFold.y > 0.) {
    uv.x = (px.x < uFold.x ? 2. * uFold.x - px.x : px.x > uFold.y ? 2. * uFold.y - px.x : px.x) / uSize.x;
  }
  float glow = 1.;
  if (uAlive.x > 0. && uv.x > uFire.x && uv.x < uFire.z && uv.y > uFire.y && uv.y < uFire.w) {
    // Every tongue grows and shrinks from its own foot, and sways towards its tip.
    float up = (uFire.w - uv.y) / (uFire.w - uFire.y), t = uAlive.y;
    vec2 m = px * uAlive.z;
    float on = uAlive.x * smoothstep(0., .02, uv.x - uFire.x) * smoothstep(0., .02, uFire.z - uv.x) * (1. - smoothstep(.55, 1., up));
    float n = noise(vec2(m.x / 6.5, t * 2.6)) * .62 + noise(vec2(m.x / 17. + 40., t * 1.3)) * .38;
    float grow = mix(.62, 1.5, n);
    uv.y = mix(uv.y, uFire.w - (uFire.w - uv.y) / grow, on);
    uv.x += on * smoothstep(0., .4, up) * (noise(vec2(m.y / 8. + t * 4.2, m.x / 21.)) - .5) * 7. / uAlive.z / uSize.x;
    glow = 1. + on * .22 * (noise(vec2(t * 5.3, m.x / 60.)) - .5);
  }
  vec3 c = uSharp > 0. ? fine(uv) : texture(tSheet, uv, -.5).rgb;
  o = vec4(c * glow, 1.) * a;
}`;

const LIST = Object.keys(courtyard.pics) as PictureId[];
const pic = (id: PictureId) => courtyard.pics[id];
/** Whose photograph a sheet shows. */
const OF: Record<SheetId, PictureId> = { m1: "m1", m2: "m2p", "m2-left": "m2", "m2-table": "m2", "m2-chair": "m2", "m2-sofa": "m2", m2i: "m2p", mbi: "mb", mbo: "mb", m3b: "m3p", m3t: "m3", m3: "m3", st: "st", tx: "tx" };
/** The furniture, from the back to the front, and where each piece's outline is kept. */
const PIECES: readonly (readonly [SheetId, Vec4])[] = [
  ["m2-left", [0, 0, 1, 0]],
  ["m2-table", [0, 1, 0, 0]],
  ["m2-chair", [1, 0, 0, 0]],
  ["m2-sofa", [0, 0, 0, 1]],
];
/** The flames in each photograph (share of it), and how large one of its pixels is in the room's. */
const FIRE: Partial<Record<PictureId, { at: Vec4; px: number }>> = {
  m1: { at: [884 / PW, 531 / PH, 1169 / PW, 585.5 / PH], px: 1 },
  st: { at: [1374 / PW, 58 / PH, 1.02, 181 / PH], px: 0.3445 },
  m2p: { at: [556 / PW, 521 / PH, 921 / PW, 577.5 / PH], px: 0.8 },
};

interface Target {
  tex: WebGLTexture;
  fb: WebGLFramebuffer;
  w: number;
  h: number;
}
interface Loaded {
  front: WebGLTexture;
  what: WebGLTexture;
  dye: WebGLTexture | null;
  /** Dyed: what the walk is drawn from. */
  out: Target;
  stale: boolean;
}
interface Change {
  from: Shade;
  to: Shade;
  t: number;
  at: Vec2;
  /** The picture it was touched in. */
  in: PictureId | null;
}
interface Look {
  /** How much of it is seen. */
  k?: number;
  rim?: Vec4;
  keep?: number;
  aside?: boolean;
  cut?: 1 | 3 | 4 | 5;
  piece?: Vec4;
  fold?: boolean;
}
/** The photograph a place is seen in, where things can be touched. */
const SEEN: Record<Station["id"], PictureId> = { stone: "tx", living: "m1", dining: "m3", paper: "m3" };

export class CourtyardStage {
  private gl: WebGL2RenderingContext;
  private programs: Record<"dye" | "walk", WebGLProgram>;
  private u: Record<"dye" | "walk", Record<string, WebGLUniformLocation | null>> = { dye: {}, walk: {} };
  private full: WebGLVertexArrayObject | null = null;
  private mesh: WebGLVertexArrayObject | null = null;
  private pics: Partial<Record<PictureId, Loaded>> = {};
  /** The outlines of what stands in the living room, and round the table. */
  private shapes: Partial<Record<"m2" | "m3", WebGLTexture>> = {};
  private grain = 0;
  private hits: Partial<Record<PictureId, Uint8ClampedArray>> = {};
  private changes: Record<ThingId, Change>;
  private css: Vec2 = [1, 1];
  private dpr = 1;
  private k = 1; // picture px per CSS px
  private slack = 0;
  private wide = true;
  private raf = 0;
  private last = 0;
  private drawn = 0;
  private dead = false;
  private pan = 0;
  /** The paper drawn aside at the end: how far the camera has turned to the part of the screen it leaves, and which part. */
  private turned = 0;
  private part = 1;
  private seen = false;
  /** The two nearest chairs: when they began to come in. */
  private chairs = 0;
  /** Where the camera is on the walk, where it is going, and how fast. */
  private q: number;
  private goal: number;
  private v = 0;
  private creep = 0;
  ready = false;
  onReady: (() => void) | null = null;
  /** The house could not be drawn, or stopped being drawn: the photographs themselves take over. */
  onFail: (() => void) | null = null;
  /** Called when the view has moved (the legends follow). */
  onMove: (() => void) | null = null;

  constructor(
    private canvas: HTMLCanvasElement,
    start: Palette,
    station: Station,
  ) {
    const gl = canvas.getContext("webgl2", { alpha: false, antialias: false, powerPreference: "high-performance" });
    if (!gl) throw new Error("no webgl2");
    this.gl = gl;
    const program = (v: string, f: string) => {
      const p = gl.createProgram()!;
      for (const [type, src] of [
        [gl.VERTEX_SHADER, v],
        [gl.FRAGMENT_SHADER, f],
      ] as const) {
        const s = gl.createShader(type)!;
        gl.shaderSource(s, src);
        gl.compileShader(s);
        gl.attachShader(p, s);
      }
      gl.linkProgram(p);
      return p;
    };
    this.programs = { dye: program(FULL, DYE), walk: program(WALK_V, WALK_F) };
    this.q = this.goal = station.way;
    this.changes = {} as Record<ThingId, Change>;
    this.reset(start);
    canvas.addEventListener("webglcontextlost", this.fail);
    void this.load();
  }

  /** Everything at once, without a word: the house as given. */
  reset(p: Palette) {
    for (const id of Object.keys(asFound()) as ThingId[]) this.changes[id] = { from: p[id], to: p[id], t: 1, at: [0, 0], in: null };
    for (const x of Object.values(this.pics)) x.stale = true;
    this.wake();
  }

  private fail = () => {
    if (!this.dead) this.onFail?.();
  };

  // ---- Loading: unpacked away from the page's own thread, and handed over one a frame ------------------
  private async load() {
    const { gl } = this;
    const frame = () => new Promise((r) => requestAnimationFrame(r));
    try {
      const parallel = gl.getExtension("KHR_parallel_shader_compile") as { COMPLETION_STATUS_KHR: number } | null;
      for (const p of Object.values(this.programs)) {
        if (parallel) while (!this.dead && !gl.getProgramParameter(p, parallel.COMPLETION_STATUS_KHR)) await new Promise((r) => setTimeout(r, 30));
        if (this.dead) return;
        if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(p) ?? "courtyard shader");
      }
      this.prepare();
      const blob = await courtyardPicture("walk");
      const raw = await new Response(blob.stream().pipeThrough(new DecompressionStream("gzip"))).arrayBuffer();
      if (this.dead) return;
      this.build(raw);
      const texture = async (name: CourtyardFile, exact: boolean) => {
        const bmp = await createImageBitmap(await courtyardPicture(name), { colorSpaceConversion: "none", premultiplyAlpha: "none" });
        await frame();
        if (this.dead) throw new Error("gone");
        const t = gl.createTexture()!;
        gl.activeTexture(gl.TEXTURE0);
        gl.bindTexture(gl.TEXTURE_2D, t);
        gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
        if (name === "m2-c") gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE, bmp);
        else gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGB8, gl.RGB, gl.UNSIGNED_BYTE, bmp);
        for (const k of [gl.TEXTURE_WRAP_S, gl.TEXTURE_WRAP_T]) gl.texParameteri(gl.TEXTURE_2D, k, gl.CLAMP_TO_EDGE);
        for (const k of [gl.TEXTURE_MAG_FILTER, gl.TEXTURE_MIN_FILTER]) gl.texParameteri(gl.TEXTURE_2D, k, exact ? gl.NEAREST : gl.LINEAR);
        bmp.close();
        return t;
      };
      // From where the visitor stands, outwards.
      const order: PictureId[] = this.q > ROOM ? ["m3", "m3p", "mb", "m2p", "m2", "m1", "st", "tx"] : this.q === ROOM ? ["m1", "st", "tx", "m2", "m2p", "mb", "m3p", "m3"] : ["tx", "st", "m1", "m2", "m2p", "mb", "m3p", "m3"];
      for (const id of order) {
        if (id === "m2p") this.shapes.m2 = await texture("m2-c", false);
        if (id === "m3p") this.shapes.m3 = await texture("m3-c", false);
        const [front, what, dye] = await Promise.all([texture(id, true), texture(`${id}-m`, true), `${id}-d` in courtyard.kb ? texture(`${id}-d`, false) : null]);
        this.pics[id] = { front, what, dye, out: this.target(...pic(id).size, this.grain), stale: true };
        if (`${id}-h` in courtyard.kb) this.hits[id] = await this.readable(id);
        await frame();
        if (this.dead) return;
        if (!this.ready && this.reachable(this.q)) {
          this.ready = true;
          this.onReady?.();
        }
        this.wake();
      }
    } catch (e) {
      if (process.env.NODE_ENV !== "production" && !this.dead) console.warn("The house could not be drawn:", e);
      this.fail();
    }
  }

  /** What is where, small, for the pointer. */
  private async readable(id: PictureId) {
    const bmp = await createImageBitmap(await courtyardPicture(`${id}-h`), { colorSpaceConversion: "none", premultiplyAlpha: "none" });
    const x = Object.assign(document.createElement("canvas"), { width: 418, height: 235 }).getContext("2d", { willReadFrequently: true })!;
    x.drawImage(bmp, 0, 0);
    bmp.close();
    return x.getImageData(0, 0, 418, 235).data;
  }

  private prepare() {
    const { gl } = this;
    for (const name of ["dye", "walk"] as const) {
      const p = this.programs[name];
      const n = gl.getProgramParameter(p, gl.ACTIVE_UNIFORMS) as number;
      for (let i = 0; i < n; i++) {
        const key = gl.getActiveUniform(p, i)!.name.replace("[0]", "");
        this.u[name][key] = gl.getUniformLocation(p, key);
      }
    }
    gl.useProgram(this.programs.dye);
    ["tFront", "tWhat", "tDye"].forEach((n, i) => gl.uniform1i(this.u.dye[n], i));
    gl.useProgram(this.programs.walk);
    ["tSheet", "tCut"].forEach((n, i) => gl.uniform1i(this.u.walk[n], i));
    // The doorway's two sides and its head: the inside is where all three are above nothing.
    const line = (a: Vec2, b: Vec2) => {
      const [dx, dy] = [b[0] - a[0], b[1] - a[1]];
      const l = Math.hypot(dx, dy);
      return [-dy / l, dx / l, (dy * a[0] - dx * a[1]) / l];
    };
    gl.uniform3fv(this.u.walk.uLine, [...line(DOOR[0], DOOR[1]), ...line(DOOR[1], DOOR[2]), ...line(DOOR[2], DOOR[3])]);
    this.full = gl.createVertexArray();
    gl.bindVertexArray(this.full);
    gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);
    const q = gl.getAttribLocation(this.programs.dye, "q");
    gl.enableVertexAttribArray(q);
    gl.vertexAttribPointer(q, 2, gl.FLOAT, false, 0, 0);
    gl.bindVertexArray(null);
    gl.disable(gl.DEPTH_TEST);
    gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    const fine = gl.getExtension("EXT_texture_filter_anisotropic");
    this.grain = fine ? Math.min(8, gl.getParameter(fine.MAX_TEXTURE_MAX_ANISOTROPY_EXT) as number) : 0;
  }

  private target(w: number, h: number, grain = 0): Target {
    const { gl } = this;
    const tex = gl.createTexture()!;
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, tex);
    gl.texStorage2D(gl.TEXTURE_2D, Math.min(6, Math.floor(Math.log2(Math.max(w, h))) + 1), gl.RGBA8, w, h);
    for (const k of [gl.TEXTURE_WRAP_S, gl.TEXTURE_WRAP_T]) gl.texParameteri(gl.TEXTURE_2D, k, gl.MIRRORED_REPEAT);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
    if (grain) gl.texParameterf(gl.TEXTURE_2D, gl.getExtension("EXT_texture_filter_anisotropic")!.TEXTURE_MAX_ANISOTROPY_EXT, grain);
    const fb = gl.createFramebuffer()!;
    gl.bindFramebuffer(gl.FRAMEBUFFER, fb);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, tex, 0);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    return { tex, fb, w, h };
  }
  private drop(t: Target) {
    this.gl.deleteTexture(t.tex);
    this.gl.deleteFramebuffer(t.fb);
  }

  /** The nets: every knot's four places, and its place in its photograph. */
  private build(raw: ArrayBuffer) {
    const { gl } = this;
    const { n, t } = courtyard.walk;
    this.mesh = gl.createVertexArray();
    gl.bindVertexArray(this.mesh);
    gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
    gl.bufferData(gl.ARRAY_BUFFER, new Uint8Array(raw, 0, n * 60), gl.STATIC_DRAW);
    ["aA", "aB", "aC", "aD", "aMap"].forEach((name, i) => {
      const l = gl.getAttribLocation(this.programs.walk, name);
      gl.enableVertexAttribArray(l);
      gl.vertexAttribPointer(l, 3, gl.FLOAT, false, 60, i * 12);
    });
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, gl.createBuffer());
    gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, new Uint8Array(raw, n * 60, t * 2), gl.STATIC_DRAW);
    gl.bindVertexArray(null);
  }

  // ---- The view ----------------------------------------------------------------------------------------
  get narrow() {
    return !this.wide;
  }
  /** Its size (CSS px), and whether the picture fills the screen (else it stands above the words). */
  layout(w: number, h: number, wide: boolean) {
    this.css = [w, h];
    this.dpr = Math.min(window.devicePixelRatio || 1, Math.max(1, 2200 / w), 2);
    const [cw, ch] = [Math.round(w * this.dpr), Math.round(h * this.dpr)];
    if (this.canvas.width !== cw || this.canvas.height !== ch) {
      this.canvas.width = cw;
      this.canvas.height = ch;
    }
    this.k = 1 / Math.max(w / PW, h / PH);
    this.slack = PW - w * this.k;
    this.wide = wide;
    this.wake();
  }

  /** What the camera sees: the picture point at the screen's top left, and how much closer than the photographs it is. */
  private view(turned = this.turned): { x: number; y: number; z: number } {
    const v = this.walked();
    if (!turned || !this.wide) return v;
    // A step back, and the lamp comes to the middle of what the paper leaves free: all of the photograph's height.
    const { scale } = stations[2];
    const [w, h] = [this.css[0] * this.part, this.css[1]];
    const [lx, ly] = [PW / 2 + (LAMP[0] - PW / 2) * scale, PH / 2 + (LAMP[1] - PH / 2) * scale];
    const s = Math.max(h / PH, w / 2 / Math.min(LAMP[0], PW - LAMP[0]));
    const mix = (a: number, b: number) => a + (b - a) * turned;
    const z = Math.exp(mix(Math.log(v.z), Math.log((s * this.k) / scale)));
    const at = [mix(((lx - v.x) * v.z) / this.k, w / 2), mix(((ly - v.y) * v.z) / this.k, h / 2 + (LAMP[1] - PH / 2) * s)];
    return { x: lx - (at[0] * this.k) / z, y: ly - (at[1] * this.k) / z, z };
  }
  private walked(): { x: number; y: number; z: number } {
    const [w, h] = [this.css[0] * this.k, this.css[1] * this.k];
    const x = (gaze: number) => Math.min(this.slack, Math.max(0, (this.wide ? PW / 2 : gaze) - w / 2));
    const y = (rise: number) => (PH - h) * rise;
    const [, room, table] = stations;
    if (this.q <= ROOM) {
      // Straight back from the seam: as much smaller in every moment, the marble's middle coming to the room's.
      const z = CLOSE ** (1 - clamp01(this.q));
      const t = (1 - 1 / z) / (1 - 1 / CLOSE);
      const [cx, cy] = [x(room.gaze) + w / 2 + this.pan * (1 - t), y(room.rise) + h / 2];
      return { x: cx + (SEAM[0] - cx) * t - w / 2 / z, y: cy + (SEAM[1] - cy) * t - h / 2 / z, z };
    }
    const t = clamp01((this.q - ROOM) / (TABLE - ROOM));
    const p = along(t);
    // On a narrow screen the eyes stay on the doorway as it comes.
    const gaze = [x(room.gaze), x(1310), x(834), x(table.gaze)].reduce((sum, v, i) => sum + v * p[i], 0);
    const s = smooth(0, 1, t);
    const rest = 1 - Math.min(1, Math.min(t, 1 - t) * 8);
    return { x: Math.min(this.slack, Math.max(0, gaze + this.pan * rest)), y: y(room.rise) + (y(table.rise) - y(room.rise)) * s, z: 1 };
  }
  /** Where a station's photograph lies on the screen when the camera rests there: its point at the top left, and its px per CSS px. */
  frame(s: Station) {
    const [w, h] = [this.css[0] * this.k, this.css[1] * this.k];
    const x = Math.min(this.slack, Math.max(0, (this.wide ? PW / 2 : s.gaze) - w / 2 + (s.way === this.goal || (s.way === END && this.goal === TABLE) || (s.way === TABLE && this.goal === END) ? this.pan : 0)));
    const y = (PH - h) * s.rise;
    return { x: PW / 2 + (x - PW / 2) / s.scale, y: PH / 2 + (y - PH / 2) / s.scale, k: this.k / s.scale };
  }

  /** The same for what is seen now by the table: where its photograph's corner lies on the screen, and its scale. */
  lies(turned = this.turned) {
    const { scale } = stations[2];
    const { x, y, z } = this.view(turned);
    const s = z / this.k;
    return { x: ((PW / 2) * (1 - scale) - x) * s, y: ((PH / 2) * (1 - scale) - y) * s, s: scale * s };
  }
  /** The paper is drawn aside: `turned` 0 … 1, for `part` of the screen's width. Drawn at once, in step with the paper. */
  aside(turned: number, part: number) {
    if (turned === this.turned && part === this.part) return;
    this.turned = turned;
    this.part = part;
    if (this.ready && this.q >= TABLE) this.draw(performance.now());
    else this.wake();
  }

  /** Where the camera is on the walk. */
  get far() {
    return this.q;
  }
  /** How far the camera still has to go before it rests at a station: 1, it is there. */
  arrived(way: number) {
    return clamp01(1 - Math.abs(this.q - way));
  }

  go(way: number, now = false) {
    if (way !== this.goal && !(way >= TABLE && this.goal >= TABLE)) this.pan = 0;
    this.goal = way;
    if (now) {
      this.q = way;
      this.v = 0;
    }
    this.wake();
  }
  /** The scroll between two stations moves the camera a little, before it goes. */
  nudge(d: number) {
    if (d === this.creep) return;
    this.creep = d;
    this.wake();
  }
  /** Look along a room (CSS px), on a screen too narrow for all of it. */
  panBy(dx: number) {
    if (this.slack < 40) return; // all of it is in view
    const s = stations.find((r) => r.way === this.goal)!;
    const base = Math.min(this.slack, Math.max(0, s.gaze - (this.css[0] * this.k) / 2));
    this.pan = Math.min(this.slack - base, Math.max(-base, this.pan - dx * this.k));
    this.onMove?.();
    this.wake();
  }
  /** In view: the fire burns. */
  visible(on: boolean) {
    if (on === this.seen) return;
    this.seen = on;
    if (on) this.wake();
  }

  // ---- Colour ------------------------------------------------------------------------------------------
  colour(id: ThingId, to: Shade, station: Station, at?: Vec2) {
    const chip = station.chips.find((c) => c.id === id);
    this.changes[id] = { from: this.changes[id].to, to, t: 0, at: at ?? chip?.at ?? [PW / 2, PH / 2], in: SEEN[station.id] };
    this.touch(id);
    this.wake();
  }
  private touch(id: ThingId) {
    for (const p of LIST) if (this.pics[p] && pic(p).tints[id]) this.pics[p]!.stale = true;
  }

  /** Several things in other colours: each takes its own from its own place, all at the same time. */
  wear(p: Partial<Palette>, station: Station) {
    for (const [id, to] of Object.entries(p) as [ThingId, Shade][]) if (to !== this.changes[id].to) this.colour(id, to, station);
  }
  /**
   * A small picture of a room (a quarter of its photograph's size) as it will be when these colours have dried.
   * Null: not loaded yet. The walk's own pictures are only borrowed for it, and take their own colours again.
   * The page never waits for it: it is fetched once the graphics card has it ready.
   */
  async picture(id: "living" | "dining", p: Palette): Promise<string | null> {
    const { gl } = this;
    const of = SEEN[id];
    const room = this.pics[of];
    if (!room || this.dead) return null;
    const dry = !room.stale && (Object.keys(p) as ThingId[]).every((t) => this.changes[t].t >= 1 && this.changes[t].to === p[t]);
    if (!dry) {
      const own = this.changes;
      this.changes = Object.fromEntries((Object.keys(own) as ThingId[]).map((t) => [t, { from: p[t], to: p[t], t: 1, at: [0, 0], in: null }])) as unknown as Record<ThingId, Change>;
      this.dyePicture(of);
      this.changes = own;
      room.stale = true;
      this.wake();
    }
    const [w, h] = [room.out.w >> 2, room.out.h >> 2];
    const px = new Uint8Array(w * h * 4);
    const fb = gl.createFramebuffer();
    gl.bindFramebuffer(gl.FRAMEBUFFER, fb);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, room.out.tex, 2);
    const whole = gl.checkFramebufferStatus(gl.FRAMEBUFFER) === gl.FRAMEBUFFER_COMPLETE;
    const store = gl.createBuffer();
    if (whole) {
      gl.bindBuffer(gl.PIXEL_PACK_BUFFER, store);
      gl.bufferData(gl.PIXEL_PACK_BUFFER, px.length, gl.STREAM_READ);
      gl.readPixels(0, 0, w, h, gl.RGBA, gl.UNSIGNED_BYTE, 0);
      gl.bindBuffer(gl.PIXEL_PACK_BUFFER, null);
    }
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.deleteFramebuffer(fb);
    const done = whole && gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
    gl.flush();
    let there = false;
    for (let i = 0; done && !there && i < 200 && !this.dead && !gl.isContextLost(); i++) {
      await new Promise((r) => setTimeout(r, 12));
      const state = gl.clientWaitSync(done, 0, 0);
      there = state === gl.ALREADY_SIGNALED || state === gl.CONDITION_SATISFIED;
    }
    if (there) {
      gl.bindBuffer(gl.PIXEL_PACK_BUFFER, store);
      gl.getBufferSubData(gl.PIXEL_PACK_BUFFER, 0, px);
      gl.bindBuffer(gl.PIXEL_PACK_BUFFER, null);
    }
    if (done) gl.deleteSync(done);
    gl.deleteBuffer(store);
    if (!there) return null;
    const small = Object.assign(document.createElement("canvas"), { width: w, height: h });
    small.getContext("2d", { willReadFrequently: true })!.putImageData(new ImageData(new Uint8ClampedArray(px.buffer), w, h), 0, 0);
    const file = await new Promise<Blob | null>((r) => small.toBlob(r, "image/jpeg", 0.84));
    if (!file) return null;
    return new Promise((r) => {
      const reader = new FileReader();
      reader.onload = () => r(reader.result as string);
      reader.onerror = () => r(null);
      reader.readAsDataURL(file);
    });
  }

  toPicture(s: Station, x: number, y: number): Vec2 {
    const f = this.frame(s);
    return [f.x + x * f.k, f.y + y * f.k];
  }
  /** What is at a point of the screen (CSS px within the canvas). */
  at(s: Station, x: number, y: number): ThingId | null {
    const hit = this.hits[SEEN[s.id]];
    if (!hit) return null;
    const [px, py] = this.toPicture(s, x, y);
    const i = Math.min(417, Math.max(0, Math.floor((px / PW) * 418)));
    const j = Math.min(234, Math.max(0, Math.floor((py / PH) * 235)));
    const id = Math.round(hit[(j * 418 + i) * 4] / 16);
    const tints = pic(SEEN[s.id]).tints;
    return (Object.keys(tints) as ThingId[]).find((n) => tints[n].id === id) ?? null;
  }

  private dyePicture(id: PictureId) {
    const { gl } = this;
    const ud = this.u.dye;
    const p = this.pics[id]!;
    const h = pic(id);
    const from = new Float32Array(MOST * 4);
    const to = new Float32Array(MOST * 4);
    const ref = new Float32Array(MOST * 3).fill(1);
    const take = new Float32Array(MOST * 4).fill(1);
    const at = new Float32Array(MOST * 4);
    let moving = false;
    for (const [name, t] of Object.entries(h.tints) as [ThingId, { id: number; ref: number[]; box: number[] }][]) {
      const thing = thingOf(name);
      const c = this.changes[name];
      const lin = (s: Shade) => (s === thing.native || s === "found" ? null : linear(colourOf(s)[thing.matter]));
      const [a, b] = [lin(c.from), lin(c.to)];
      from.set([...(a ?? b ?? [0, 0, 0]), a ? 1 : 0], t.id * 4);
      to.set([...(b ?? a ?? [0, 0, 0]), b ? 1 : 0], t.id * 4);
      ref.set(t.ref, t.id * 3);
      take.set(thing.take, t.id * 4);
      // Seen from elsewhere in the house, it starts from the thing's own middle.
      const x = c.in === id ? c.at : [((t.box[0] + t.box[2]) / 2) * PW, ((t.box[1] + t.box[3]) / 2) * PH];
      if (c.t < 1) moving = true;
      at.set([c.t >= 1 ? 1 : 1 - (1 - c.t) ** 1.5, x[0], x[1], thing.matter === "hide" ? 1 : 0], t.id * 4);
    }
    gl.useProgram(this.programs.dye);
    gl.disable(gl.BLEND);
    gl.bindVertexArray(this.full);
    gl.uniform4fv(ud.uFrom, from);
    gl.uniform4fv(ud.uTo, to);
    gl.uniform3fv(ud.uRef, ref);
    gl.uniform4fv(ud.uTake, take);
    gl.uniform4fv(ud.uP, at);
    this.bind(0, p.front);
    this.bind(1, p.what);
    this.bind(2, p.dye ?? p.front);
    gl.bindFramebuffer(gl.FRAMEBUFFER, p.out.fb);
    gl.viewport(0, 0, p.out.w, p.out.h);
    gl.uniform2f(ud.uSize, p.out.w, p.out.h);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    this.bind(0, p.out.tex);
    gl.generateMipmap(gl.TEXTURE_2D);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    p.stale = moving;
  }

  // ---- The walk ----------------------------------------------------------------------------------------
  /** The photographs needed at a point of the walk are there. */
  private reachable(q: number) {
    if (!this.mesh) return false;
    const need: PictureId[] = q < ROOM ? ["tx", "st", "m1"] : q <= ROOM ? ["m1"] : q < TABLE ? ["m1", "m2", "m2p", "mb", "m3p", "m3"] : ["m3"];
    return need.every((id) => this.pics[id]);
  }

  private wake() {
    if (this.raf || this.dead) return;
    this.last = 0;
    this.raf = requestAnimationFrame(this.tick);
  }

  private tick = (now: number) => {
    this.raf = 0;
    if (this.dead || !this.ready) return;
    const dt = this.last ? Math.min(0.05, (now - this.last) / 1000) : 0.016;
    this.last = now;
    let busy = false;
    for (const [id, c] of Object.entries(this.changes) as [ThingId, Change][])
      if (c.t < 1) {
        c.t = Math.min(1, c.t + dt / CHANGE);
        this.touch(id);
        busy = true;
      }
    // The camera: it gathers speed, keeps to a walking pace, and comes to rest without a stop.
    const goal = Math.min(END, Math.max(0, this.goal + this.creep));
    const d = goal - this.q;
    if (Math.abs(d) > 0.0004 || Math.abs(this.v) > 0.0008) {
      const brisk = this.q >= TABLE && goal >= TABLE ? BRISK : 1;
      const [w, top, gather] = [PACE.rest * brisk, PACE.top * brisk, PACE.gather * brisk * brisk];
      let a = w * w * d - 2 * w * this.v;
      a = Math.min(gather, Math.max(-gather * (d * this.v > 0 ? 3 : 1), a * Math.sign(d || 1))) * Math.sign(d || 1);
      this.v = Math.min(top, Math.max(-top, this.v + a * dt));
      const next = this.q + this.v * dt;
      if (this.reachable(next)) this.q = Math.min(END, Math.max(0, next));
      else this.v = 0;
      busy = true;
    } else if (this.q !== goal && this.reachable(goal)) {
      this.q = goal;
      this.v = 0;
      busy = true;
    }
    if (!this.chairs && this.q > TABLE - 0.02) this.chairs = now + 190;
    if (this.chairs && now < this.chairs + 700) busy = true;
    // Only the fire: thirty times a second is enough for it.
    const burns = !busy && this.seen && this.q > 0.35 && this.q < 1.6;
    if (!burns || now - this.drawn > 30) {
      this.drawn = now;
      this.draw(now);
    }
    if (!busy) busy = this.catchUp() || burns;
    if (busy) this.raf = requestAnimationFrame(this.tick);
    else this.last = 0;
  };

  /** With nothing else to do, the other pictures take the new colours, one a frame. */
  private catchUp() {
    const id = LIST.find((p) => this.pics[p]?.stale);
    if (!id) return false;
    this.dyePicture(id);
    return true;
  }

  private bind(unit: number, t: WebGLTexture) {
    this.gl.activeTexture(this.gl.TEXTURE0 + unit);
    this.gl.bindTexture(this.gl.TEXTURE_2D, t);
  }

  /** What is laid over what, from the back to the front. */
  private layers(): [SheetId, Look][] {
    const { q } = this;
    if (q <= ROOM) {
      const t = clamp01(q);
      const close: [SheetId, Look][] = [["m1", {}]];
      const [st, tx] = [1 - smooth(0.586, 0.836, t), 1 - smooth(0.103, 0.322, t)];
      if (st > 0) close.push(["st", { k: st, rim: [0.08, 0.1, 0.08, 0.1] }]);
      if (tx > 0) close.push(["tx", { k: tx, rim: [0.08, 0.1, 0.08, 0.1] }]);
      return close;
    }
    if (q >= TABLE) return [["m3", {}]];
    const t = (q - ROOM) / (TABLE - ROOM);
    const [, turned, door] = KEYS;
    const over = smooth(door - 0.05, door + 0.05, t); // on the threshold the table's own photograph takes over
    if (t >= door) {
      // From the threshold to the table: the walls of the doorway pass by on both sides.
      const u = (t - door) / (1 - door);
      return [["m3b", {}], ["m3t", { cut: 1, piece: [1, 0, 0, 0] }], ["mbi", { k: 1 - over, keep: 60 * (1 - u), cut: 5 }], ["mbo", { cut: 4 }]];
    }
    const u = t < turned ? 0 : (t - turned) / (door - turned);
    const walk: [SheetId, Look][] = [];
    if (over > 0) walk.push(["m3b", {}], ["m3t", { cut: 1, piece: [1, 0, 0, 0] }]);
    if (u > 0.16) walk.push(["mbi", { fold: true, k: 1 - over, keep: over > 0 ? 60 : 0 }]);
    if (u < 0.48) walk.push(["m2i", { k: 1 - smooth(0.16, 0.48, u) }]);
    walk.push(["m2", { cut: 3 }]);
    for (const [id, piece] of PIECES) walk.push([id, { cut: 1, piece }]);
    const walls = smooth(0.42, 0.9, u);
    if (walls > 0) walk.push(["mbo", { cut: 4, k: walls, rim: [0.12 * (1 - u), 0.36 * (1 - u), 0.12 * (1 - u), 0.12 * (1 - u)] }]);
    if (u <= 0) {
      const s = t / turned;
      const k = 1 - smooth(0.2, 0.82, s);
      walk.push(["m1", { k, aside: true, rim: [0, 0, 0.05 * Math.min(1, s * 8), 0] }]);
    }
    return walk;
  }

  private draw(now: number) {
    const { gl } = this;
    const uw = this.u.walk;
    const layers = this.layers();
    if (layers.some(([id]) => !this.pics[OF[id]])) return;
    for (const [id] of layers) if (this.pics[OF[id]]!.stale) this.dyePicture(OF[id]);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.viewport(0, 0, this.canvas.width, this.canvas.height);
    gl.clearColor(0.1, 0.06, 0.04, 1);
    gl.clear(gl.COLOR_BUFFER_BIT);
    gl.useProgram(this.programs.walk);
    gl.bindVertexArray(this.mesh);
    gl.enable(gl.BLEND);
    const { x, y, z } = this.view();
    const sx = (2 * z) / (this.css[0] * this.k);
    gl.uniform4f(uw.uView, x, y, sx, (2 * z) / (this.css[1] * this.k));
    gl.uniform4f(uw.uW, ...along(clamp01((this.q - ROOM) / (TABLE - ROOM))));
    const inward = this.chairs ? 1 - (1 - clamp01((now - this.chairs) / 680)) ** 3 : 0;
    const big = (sx * this.canvas.width) / 2; // screen px per picture px
    for (const [id, look] of layers) {
      const p = this.pics[OF[id]]!;
      const fire = FIRE[OF[id]];
      gl.uniform2f(uw.uSize, p.out.w, p.out.h);
      gl.uniform1f(uw.uK, look.k ?? 1);
      gl.uniform1f(uw.uKeep, look.keep ?? 0);
      gl.uniform1f(uw.uAside, look.aside ? 1 : 0);
      gl.uniform4f(uw.uRim, ...(look.rim ?? ([0, 0, 0, 0] as Vec4)));
      gl.uniform1i(uw.uCut, look.cut ?? 0);
      if (look.piece) gl.uniform4f(uw.uPiece, ...look.piece);
      const [from, to] = look.fold || (look.cut ?? 0) > 3 ? OPENING : [0, 0];
      gl.uniform2f(uw.uFold, from, to);
      gl.uniform1f(uw.uIn, id === "m3" || id === "m3t" ? 0.8 * inward : 0);
      gl.uniform1f(uw.uSharp, big * (id === "st" ? 0.3445 : id === "tx" ? 0.0626 : 1) > 1.02 && look.cut !== 1 ? 1 : 0);
      gl.uniform4f(uw.uFire, ...(fire?.at ?? ([0, 0, 0, 0] as Vec4)));
      gl.uniform3f(uw.uAlive, fire ? 1 : 0, (now / 1000) % 1000, fire?.px ?? 1);
      const shape = look.cut === 1 && this.shapes[OF[id] === "m3" ? "m3" : "m2"];
      if (shape) this.bind(1, shape);
      this.bind(0, p.out.tex);
      const [start, count] = courtyard.walk.draw[id];
      gl.drawElements(gl.TRIANGLES, count, gl.UNSIGNED_SHORT, start * 2);
    }
    gl.bindVertexArray(null);
    this.onMove?.();
  }

  destroy() {
    this.dead = true;
    this.canvas.removeEventListener("webglcontextlost", this.fail);
    cancelAnimationFrame(this.raf);
    const { gl } = this;
    for (const p of Object.values(this.pics)) {
      for (const t of [p.front, p.what, p.dye]) if (t) gl.deleteTexture(t);
      this.drop(p.out);
    }
    for (const t of Object.values(this.shapes)) gl.deleteTexture(t);
    for (const p of Object.values(this.programs)) gl.deleteProgram(p);
  }
}
