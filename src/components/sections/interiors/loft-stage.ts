/*
 * The walk through the house, drawn live. Five pictures, each cut beforehand into what stands before what
 * (scripts/loft), and for every leg of the walk a mesh per thing that says where each part of it goes.
 *
 * - Colour: a picture is dyed once, into a texture of its own, when a colour changes. Every pixel of an edge
 *   is stored in the pure colour of the thing it belongs to, with how much of it that thing covers, so a new
 *   colour leaves no rim of the old one.
 * - Camera: a leg moves every thing at its own pace (near ones sooner), and passes from one picture to the
 *   next thing by thing while both show the same thing in the same place. The two close-ups are laid over the
 *   very spot they show, and the lens finds its focus as it goes.
 *
 * Nothing is drawn while nothing changes.
 */
import { asFound, colourOf, PICTURE, stations, thingOf } from "@/content/loft";
import type { ColourId, Palette, Shade, Station, ThingId } from "@/content/loft";

import { loftPicture, loftSet } from "./loft-pictures";
import type { LoftFile, PictureId } from "./loft-pictures";
import heads from "./loft-heads.json";

const [PW, PH] = PICTURE;
const MOST = 8; // things a picture can hold, counted from 1
/** A picture is shown a little larger than the screen, so the camera has room to lean. */
const ZOOM = 1.028;
const CHANGE = 1.5;
/** The camera's pace: how fast it goes at most (legs a second), how quickly it gathers speed, how it comes to rest. */
const PACE = { top: 0.62, gather: 1.25, rest: 3.1 };
/** How much larger things get over each leg: it is walked evenly for the eye, not for the feet. */
const GROWS = [7.5, 1.72, 1.66, 8.3];

type Vec2 = readonly [number, number];
const linear = (hex: string) =>
  [1, 3, 5].map((i) => {
    const v = parseInt(hex.slice(i, i + 2), 16) / 255;
    return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
  });
const clamp01 = (v: number) => Math.min(1, Math.max(0, v));
const mix = (a: number, b: number, t: number) => a + (b - a) * t;
const smooth = (a: number, b: number, v: number) => {
  const t = clamp01((v - a) / (b - a));
  return t * t * (3 - 2 * t);
};

interface Mesh {
  n: number;
  t: number;
  at: number;
  bx: number;
  by: number;
  s: number;
  da: number;
  db: number;
  fa: number;
  fb: number;
  i: number;
  vao?: WebGLVertexArrayObject;
}
interface Leg {
  a: PictureId;
  b: PictureId;
  layers: (Mesh & { id: string })[];
  close?: Mesh;
  zoom?: number;
}
interface Walk {
  step: number;
  margin: number;
  grid: [number, number];
  legs: Leg[];
}
type Head = {
  size: number[];
  layers: [string, number][];
  tints: Partial<Record<ThingId, { id: number; ref: number[]; box: number[] }>>;
  /** Its files, and what they weigh (KB). */
  kb: Record<string, number>;
};

const FULL = `#version 300 es
in vec2 q; void main(){ gl_Position = vec4(q, 0., 1.); }`;

/* A picture, dyed. */
const DYE = `#version 300 es
precision highp float;
precision highp int;
uniform sampler2D tFront, tDye, tWhat;
uniform vec2 uSize;               // of what is drawn here
uniform bool uBehind;             // the ground behind things: no separate dye there
uniform vec4 uFrom[${MOST}], uTo[${MOST}];  // colour (linear); 0: as in the picture, 1: this colour
uniform vec3 uRef[${MOST}];
uniform vec4 uTake[${MOST}];         // variation kept, contrast, strength, reach
uniform vec4 uP[${MOST}];            // progress; where it starts; 1: leather
out vec4 o;
const vec3 LUM = vec3(.2126, .7152, .0722);
const vec3 DAY = vec3(1.04, .975, .87);   // the light in the house: whatever is put there stands in it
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
    // Leather: what it is dyed, and the light it throws back, taken apart and put together again.
    float k = ref.b / ref.r;
    float sheen = max(0., c.b - c.r * k) / (1. - k);
    float body = max(0., c.r - sheen) / ref.r;
    float pale = dot(to, LUM);
    return to * pow(body, mix(1.05, .62, smoothstep(.04, .6, pale))) + sheen * (.75 + .25 * pale) * vec3(1., .96, .9);
  }
  vec3 s = c / ref;
  float l = dot(s, vec3(.3, .55, .15));
  vec3 v = to * pow(l, take.y) * mix(vec3(1.), s / max(l, .001), take.x) * take.z;
  return v / (1. + max(vec3(0.), v - .62) * .75);
}
void main(){
  vec2 uv = gl_FragCoord.xy / uSize;
  vec3 raw = texture(tFront, uv).rgb;
  ivec2 at = ivec2(uv * vec2(textureSize(tWhat, 0)));
  vec3 w = texelFetch(tWhat, at, 0).rgb;
  int id = int(w.g * 255. / 16. + .5);
  // Behind things, the last channel says how far the ground there can be trusted: fully beside what is really seen.
  o = vec4(raw, uBehind ? w.b : 1.);
  if (id < 1 || w.r < .004 || uFrom[id].a + uTo[id].a < .5) return;
  float on = laid(uv * vec2(${PW}., ${PH}.), uP[id], uTake[id].w);
  vec4 k = mix(uFrom[id], uTo[id], on);
  vec3 c = dec(raw);
  float m = w.r;
  // At an edge the thing's own colour comes from just inside it: what is left over stays as it was.
  vec3 pure = uBehind ? c : mix(dec(texture(tDye, uv).rgb), c, smoothstep(.9, 1., m));
  vec3 next = max(c - pure * m, 0.) + dressed(pure, uRef[id], k.rgb, uTake[id], uP[id].w > .5) * m;
  if (uBehind) next = mix(c, dressed(c, uRef[id], k.rgb, uTake[id], uP[id].w > .5), m);
  o.rgb = enc(mix(c, next, k.a));
}`;

/* A thing on its way from one picture to the next. */
const WALK_V = `#version 300 es
precision highp float;
in uint aAt;
in float aX, aY, aS, aDa, aDb, aFa, aFb;
uniform float uT;                 // how far along the leg (0 … 1, in steps, not in size)
uniform vec4 uGrid;               // step, margin, squares across
uniform vec4 uView;               // picture point at the top left; clip units per picture px
uniform vec3 uLean;               // a step aside (px, at the nearest thing), and the distance that stands still
uniform bool uClose;
out vec2 vA, vB, vF;
const vec2 SIZE = vec2(${PW}., ${PH}.);
void main(){
  float n = float(aAt), across = uGrid.z;
  vec2 a = vec2(mod(n, across), floor(n / across)) * uGrid.x - uGrid.y;
  vec2 r = vec2(aX, aY) * .5;
  float s = exp2(aS / 12288.);
  // Walking towards it: what gets larger by s has come this far of its way.
  float g = uT / (s - uT * (s - 1.));
  vec2 p = uClose ? a + r * (1. - g) : a + r * g;
  float d = mix(aDa, aDb, uT) / 200.;
  p += uLean.xy * (d - uLean.z);
  vA = a / SIZE; vB = (a + r) / SIZE; vF = vec2(aFa, aFb);
  gl_Position = vec4((p.x - uView.x) * uView.z - 1., 1. - (p.y - uView.y) * uView.w, 0., 1.);
}`;
const WALK_F = `#version 300 es
precision highp float;
uniform sampler2D aFront, aBack, aSheet, aWhat, bFront, bBack, bSheet, bWhat, aEdge, bEdge;
uniform vec2 uRest;               // standing still in the one picture, or in the other
uniform ivec2 uSheet;             // the channel of its sheet in each picture; -1: not there, 3: the room itself
uniform vec2 uRank;
uniform float uK, uT, uSoft, uSoftK, uFill, uStay;
uniform bool uClose, uPlain;
in vec2 vA, vB, vF;
out vec4 o;
vec4 see(sampler2D front, sampler2D back, sampler2D sheet, sampler2D what, vec2 uv, int ch, float rank, float there, out float known){
  vec2 q = clamp(uv, vec2(.0004), vec2(.9996));
  // Where this thing passes behind a nearer one, the four pixels round the point are each asked, and mixed:
  // no step along the edge, at any size.
  ivec2 size = textureSize(what, 0);
  vec2 p = q * vec2(size) - .5, f = fract(p);
  ivec2 i = ivec2(floor(p)), top = size - 1;
  ivec2 p0 = clamp(i, ivec2(0), top), p1 = clamp(i + ivec2(1, 0), ivec2(0), top), p2 = clamp(i + ivec2(0, 1), ivec2(0), top), p3 = clamp(i + 1, ivec2(0), top);
  vec4 w = vec4((1. - f.x) * (1. - f.y), f.x * (1. - f.y), (1. - f.x) * f.y, f.x * f.y);
  vec4 h = step(vec4(rank * 8. + 4.), vec4(texelFetch(what, p0, 0).b, texelFetch(what, p1, 0).b, texelFetch(what, p2, 0).b, texelFetch(what, p3, 0).b) * 255.);
  float hid = dot(h, w);
  known = 1.;
  // Out of focus, an outline is as soft as what it holds.
  float a = ch == 3 ? 1. : ch < 0 ? 0. : (uSoft > .3 ? textureLod(sheet, q, min(3., log2(1. + uSoft * float(textureSize(sheet, 0).x) / ${PW}.)))[ch] : texture(sheet, q)[ch]) * step(.5, there);
  if (a < .003) return vec4(0.);
  if (hid < .002) return vec4(texture(front, q).rgb, 1.) * a;
  vec4 b = texture(back, q);
  known = mix(1., max(.02, b.a), hid);
  vec3 c = b.rgb * hid;
  if (hid < .998) {
    vec4 s = w * (1. - h);
    c += texelFetch(front, p0, 0).rgb * s.x + texelFetch(front, p1, 0).rgb * s.y + texelFetch(front, p2, 0).rgb * s.z + texelFetch(front, p3, 0).rgb * s.w;
  }
  return vec4(c, 1.) * a;
}
/* Standing still, every thing brings the photograph's own ground round its outline: what is seen is the photograph. */
vec4 ground(sampler2D edge, sampler2D what, vec2 uv, float rank){
  vec2 q = clamp(uv, vec2(.0004), vec2(.9996));
  vec4 g = texture(edge, q);
  if (g.a < .002) return vec4(0.);
  ivec2 size = textureSize(what, 0);
  vec2 p = q * vec2(size) - .5, f = fract(p);
  ivec2 i = ivec2(floor(p)), top = size - 1;
  vec4 r = vec4(texelFetch(what, clamp(i, ivec2(0), top), 0).b, texelFetch(what, clamp(i + ivec2(1, 0), ivec2(0), top), 0).b, texelFetch(what, clamp(i + ivec2(0, 1), ivec2(0), top), 0).b, texelFetch(what, clamp(i + 1, ivec2(0), top), 0).b) * 255. - rank * 8.;
  float own = dot(step(abs(r), vec4(4.)), vec4((1. - f.x) * (1. - f.y), f.x * (1. - f.y), (1. - f.x) * f.y, f.x * f.y));
  return vec4(g.rgb, 1.) * g.a * own;
}
/* Out of focus: a small round spread. */
vec3 soft(sampler2D t, vec2 uv, float px){
  vec2 s = vec2(px) / vec2(${PW}., ${PH}.);
  float lod = max(0., log2(px * float(textureSize(t, 0).x) / ${PW}. * .45));
  vec3 c = textureLod(t, uv, lod).rgb * 1.2; float w = 1.2;
  for (int i = 0; i < 14; i++) {
    float a = float(i) * 2.39996, r = sqrt((float(i) + .7) / 14.);
    c += textureLod(t, clamp(uv + vec2(cos(a), sin(a)) * r * s, vec2(.0004), vec2(.9996)), lod).rgb; w += 1.;
  }
  return c / w;
}
void main(){
  if (uClose) {
    // The close-up, over the place it shows. Its border melts into the wider picture round it.
    vec2 e = min(vA, 1. - vA);
    // It is sharp in the middle and lets go towards its edge, as a lens does, until it fills the screen.
    float rim = clamp((1. - uFill) * 1.05, .0005, .3);
    vec2 s = smoothstep(vec2(0.), vec2(rim, rim * 1.25), e);
    float in_ = s.x * s.y;
    vec2 q = clamp(vA, vec2(.0004), vec2(.9996));
    o = vec4(uSoftK > .3 ? soft(bFront, q, uSoftK) : texture(bFront, q).rgb, 1.) * in_ * uK;
    return;
  }
  float ka, kb = 0.;
  vec4 A = see(aFront, aBack, aSheet, aWhat, vA, uSheet.x, uRank.x, vF.x, ka), B = vec4(0.);
  if (uSoft > .02 && A.a > 0.) {
    vec2 q = clamp(vA, vec2(.0004), vec2(.9996));
    vec3 s = uSheet.x == 3 ? soft(aBack, q, max(uSoft, 1.)) : soft(aFront, q, max(uSoft, .6));
    A.rgb = mix(A.rgb, s * A.a, smoothstep(.02, uSheet.x == 3 ? 1.4 : .8, uSoft));
  }
  if (uRest.x > 0. && uSheet.x < 3) A = min(A + ground(aEdge, aWhat, vA, uRank.x) * uRest.x, 1.);
  if (uPlain) { o = A * uStay; return; }
  B = see(bFront, bBack, bSheet, bWhat, vB, uSheet.y, uRank.y, vF.y, kb);
  if (uRest.y > 0. && uSheet.y >= 0 && uSheet.y < 3) B = min(B + ground(bEdge, bWhat, vB, uRank.y) * uRest.y, 1.);
  // The next picture ends somewhere in this one: it comes in from its own middle.
  vec2 e = min(vB, 1. - vB);
  // Its border stays soft until it has left the screen.
  float rim = clamp((1. - uT) * 1.3, .0005, .12);
  float in_ = smoothstep(0., rim, e.x) * smoothstep(0., rim * 1.6, e.y);
  in_ = mix(in_, step(0., min(e.x, e.y)), smoothstep(.992, 1., uT));
  float k = uK * in_;
  if (uSheet.y < 0) k *= smoothstep(.86, 1., uT);
  float wa = (1. - k) * ka, wb = k * kb;
  o = (A * wa + B * wb) / max(wa + wb, .0001);
}`;

const PICTURES = ["01", "02", "03", "04", "05"] as const;
const head = (id: PictureId) => (heads as unknown as Record<string, Record<PictureId, Head>>)[loftSet()][id];

interface Loaded {
  front: WebGLTexture;
  dye: WebGLTexture;
  what: WebGLTexture;
  back: WebGLTexture | null;
  under: WebGLTexture | null;
  /** The room with nothing in it, and what is what there. */
  room: WebGLTexture | null;
  floor: WebGLTexture | null;
  sheets: WebGLTexture[];
  /** Where the visitor stops: the photograph's own ground round every outline. */
  edge: WebGLTexture | null;
  /** Dyed: what the walk is drawn from. */
  out: { front: Target; back: Target | null; room: Target | null };
  stale: boolean;
}
interface Target {
  tex: WebGLTexture;
  fb: WebGLFramebuffer;
  w: number;
  h: number;
}
interface Change {
  from: Shade;
  to: Shade;
  t: number;
  at: Vec2;
  /** The picture it was touched in. */
  in: PictureId | null;
}

export class LoftStage {
  private gl: WebGL2RenderingContext;
  private dyeing: WebGLProgram;
  private walking: WebGLProgram;
  private ud: Record<string, WebGLUniformLocation | null> = {};
  private uw: Record<string, WebGLUniformLocation | null> = {};
  private full: WebGLVertexArrayObject | null = null;
  private pics: Partial<Record<PictureId, Loaded>> = {};
  private walk: Walk | null = null;
  private hits: Partial<Record<PictureId, Uint8ClampedArray>> = {};
  private changes: Record<ThingId, Change>;
  private css: Vec2 = [1, 1];
  private dpr = 1;
  private k = 1; // picture px per CSS px
  private slack = 0;
  private wide = true;
  private raf = 0;
  private last = 0;
  private dead = false;
  private pan = 0;
  private lean_ = { x: 0, y: 0, toX: 0, toY: 0 };
  /** Where the camera is on the walk (0 … 4), where it is going, and how fast. */
  private q: number;
  private goal: number;
  private v = 0;
  private creep = 0;
  ready = false;
  onReady: (() => void) | null = null;
  /** The house could not be drawn, or stopped being drawn: the picture itself takes over. */
  onFail: (() => void) | null = null;
  /** Called when the view has moved (the chips follow). */
  onMove: (() => void) | null = null;

  constructor(
    private canvas: HTMLCanvasElement,
    start: Palette,
    private still: boolean,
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
    this.dyeing = program(FULL, DYE);
    this.walking = program(WALK_V, WALK_F);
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
    const open = async (name: LoftFile, options: ImageBitmapOptions = {}) =>
      createImageBitmap(await loftPicture(name), { colorSpaceConversion: "none", premultiplyAlpha: "none", ...options });
    try {
      const parallel = gl.getExtension("KHR_parallel_shader_compile") as { COMPLETION_STATUS_KHR: number } | null;
      for (const p of [this.dyeing, this.walking]) {
        if (parallel) while (!this.dead && !gl.getProgramParameter(p, parallel.COMPLETION_STATUS_KHR)) await new Promise((r) => setTimeout(r, 30));
        if (this.dead) return;
        if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(p) ?? "loft shader");
      }
      this.prepare();
      const [walk] = await Promise.all([this.readWalk()]);
      if (this.dead) return;
      this.meshes(walk);
      const texture = async (name: LoftFile, kind: "plain" | "mips" | "exact" = "plain", clear = false) => {
        const bmp = await open(name);
        await frame();
        if (this.dead) throw new Error("gone");
        const t = gl.createTexture()!;
        gl.activeTexture(gl.TEXTURE0);
        gl.bindTexture(gl.TEXTURE_2D, t);
        gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
        gl.texImage2D(gl.TEXTURE_2D, 0, clear ? gl.RGBA8 : gl.RGB8, clear ? gl.RGBA : gl.RGB, gl.UNSIGNED_BYTE, bmp);
        this.filter(kind);
        bmp.close();
        return t;
      };
      // From where the visitor stands, outwards.
      const here = this.q;
      const order = PICTURES.map((id, i) => ({ id, far: Math.abs(i - here) + (i > here ? 0 : 0.5) })).sort((a, b) => a.far - b.far);
      for (const { id } of order) {
        const h = head(id);
        const rooms = h.layers.length > 0;
        const need = rooms ? Math.ceil(Math.max(...h.layers.map((l) => l[1] + 1)) / 3) : 0;
        const [front, dye, what] = await Promise.all([texture(id), texture(`${id}-d`), texture(`${id}-t`, "exact")]);
        const back = rooms ? await texture(`${id}-k`) : null;
        const under = rooms ? await texture(`${id}-u`, "exact") : null;
        const room = rooms ? await texture(`${id}-r`) : null;
        const floor = rooms ? await texture(`${id}-v`, "exact") : null;
        const sheets: WebGLTexture[] = [];
        for (let i = 0; i < need; i++) sheets.push(await texture(`${id}-${(["m", "n", "o"] as const)[i]}`, "mips"));
        const edge = `${id}-e` in h.kb ? await texture(`${id}-e`, "plain", true) : null;
        const [w, hh] = h.size;
        const small = () => (rooms ? this.target(w >> 1, hh >> 1) : null);
        this.pics[id] = { front, dye, what, back, under, room, floor, sheets, edge, out: { front: this.target(w, hh), back: small(), room: small() }, stale: true };
        if (stations.some((s) => s.picture === id && s.chips.length)) this.hits[id] = await this.readable(id);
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

  private async readWalk() {
    const blob = await loftPicture("walk");
    const raw = await new Response(blob.stream().pipeThrough(new DecompressionStream("gzip"))).arrayBuffer();
    return raw;
  }

  /** What is where, small, for the pointer. */
  private async readable(id: PictureId) {
    const bmp = await createImageBitmap(await loftPicture(`${id}-t`), { colorSpaceConversion: "none", premultiplyAlpha: "none", resizeWidth: 418, resizeHeight: 235, resizeQuality: "pixelated" });
    const x = Object.assign(document.createElement("canvas"), { width: 418, height: 235 }).getContext("2d", { willReadFrequently: true })!;
    x.drawImage(bmp, 0, 0);
    bmp.close();
    return x.getImageData(0, 0, 418, 235).data;
  }

  private prepare() {
    const { gl } = this;
    const all = (p: WebGLProgram) => {
      const o: Record<string, WebGLUniformLocation | null> = {};
      const n = gl.getProgramParameter(p, gl.ACTIVE_UNIFORMS) as number;
      for (let i = 0; i < n; i++) {
        const name = gl.getActiveUniform(p, i)!.name.replace("[0]", "");
        o[name] = gl.getUniformLocation(p, name);
      }
      return o;
    };
    this.ud = all(this.dyeing);
    this.uw = all(this.walking);
    gl.useProgram(this.dyeing);
    ["tFront", "tDye", "tWhat"].forEach((n, i) => gl.uniform1i(this.ud[n], i));
    gl.useProgram(this.walking);
    ["aFront", "aBack", "aSheet", "aWhat", "bFront", "bBack", "bSheet", "bWhat", "aEdge", "bEdge"].forEach((n, i) => gl.uniform1i(this.uw[n], i));
    this.full = gl.createVertexArray();
    gl.bindVertexArray(this.full);
    gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
    const q = gl.getAttribLocation(this.dyeing, "q");
    gl.enableVertexAttribArray(q);
    gl.vertexAttribPointer(q, 2, gl.FLOAT, false, 0, 0);
    gl.bindVertexArray(null);
    gl.disable(gl.DEPTH_TEST);
    gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
  }

  private filter(kind: "plain" | "mips" | "exact") {
    const { gl } = this;
    for (const k of [gl.TEXTURE_WRAP_S, gl.TEXTURE_WRAP_T]) gl.texParameteri(gl.TEXTURE_2D, k, gl.CLAMP_TO_EDGE);
    if (kind === "mips") gl.generateMipmap(gl.TEXTURE_2D);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, kind === "exact" ? gl.NEAREST : gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, kind === "exact" ? gl.NEAREST : kind === "mips" ? gl.LINEAR_MIPMAP_LINEAR : gl.LINEAR);
  }

  private target(w: number, h: number): Target {
    const { gl } = this;
    const tex = gl.createTexture()!;
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, tex);
    gl.texStorage2D(gl.TEXTURE_2D, Math.floor(Math.log2(Math.max(w, h))) + 1, gl.RGBA8, w, h);
    for (const k of [gl.TEXTURE_WRAP_S, gl.TEXTURE_WRAP_T]) gl.texParameteri(gl.TEXTURE_2D, k, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
    const fb = gl.createFramebuffer()!;
    gl.bindFramebuffer(gl.FRAMEBUFFER, fb);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, tex, 0);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    return { tex, fb, w, h };
  }

  private meshes(raw: ArrayBuffer) {
    const { gl } = this;
    const size = new DataView(raw).getUint32(0, true);
    const walk = JSON.parse(new TextDecoder().decode(new Uint8Array(raw, 4, size))) as Walk;
    const body = new Uint8Array(raw, 4 + size);
    // Every list is kept as the difference from one to the next: added up again here.
    const add = (list: Uint8Array | Uint16Array) => {
      for (let i = 1; i < list.length; i++) list[i] += list[i - 1];
    };
    for (const leg of walk.legs)
      for (const m of [...leg.layers, ...(leg.close ? [leg.close] : [])]) {
        for (const o of [m.at, m.bx, m.by, m.s]) add(new Uint16Array(raw, 4 + size + o, m.n));
        for (const o of [m.da, m.db, m.fa, m.fb]) add(new Uint8Array(raw, 4 + size + o, m.n));
        add(new Uint16Array(raw, 4 + size + m.i, m.t));
      }
    const verts = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, verts);
    gl.bufferData(gl.ARRAY_BUFFER, body, gl.STATIC_DRAW);
    const index = gl.createBuffer();
    const make = (m: Mesh) => {
      m.vao = gl.createVertexArray()!;
      gl.bindVertexArray(m.vao);
      gl.bindBuffer(gl.ARRAY_BUFFER, verts);
      const put = (name: string, offset: number, type: number) => {
        const l = gl.getAttribLocation(this.walking, name);
        if (l < 0) return;
        gl.enableVertexAttribArray(l);
        if (name === "aAt") gl.vertexAttribIPointer(l, 1, type, 0, offset);
        else gl.vertexAttribPointer(l, 1, type, false, 0, offset);
      };
      put("aAt", m.at, gl.UNSIGNED_SHORT);
      put("aX", m.bx, gl.SHORT);
      put("aY", m.by, gl.SHORT);
      put("aS", m.s, gl.UNSIGNED_SHORT);
      put("aDa", m.da, gl.UNSIGNED_BYTE);
      put("aDb", m.db, gl.UNSIGNED_BYTE);
      put("aFa", m.fa, gl.UNSIGNED_BYTE);
      put("aFb", m.fb, gl.UNSIGNED_BYTE);
      gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, index);
    };
    for (const leg of walk.legs) {
      leg.layers.forEach(make);
      if (leg.close) make(leg.close);
    }
    gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, body, gl.STATIC_DRAW);
    gl.bindVertexArray(null);
    this.walk = walk;
  }

  // ---- The view ----------------------------------------------------------------------------------------
  layout(w: number, h: number) {
    this.css = [w, h];
    const most = loftSet() === "l" ? 2560 : 2000;
    this.dpr = Math.min(window.devicePixelRatio || 1, Math.max(1, most / w), 2);
    const [cw, ch] = [Math.round(w * this.dpr), Math.round(h * this.dpr)];
    if (this.canvas.width !== cw || this.canvas.height !== ch) {
      this.canvas.width = cw;
      this.canvas.height = ch;
    }
    this.k = 1 / (Math.max(w / PW, h / PH) * ZOOM);
    this.slack = PW - w * this.k;
    this.wide = w / h > 1.35;
    this.wake();
  }

  /** The picture px at the screen's top left, anywhere on the walk. */
  private origin(q: number): Vec2 {
    const i = Math.max(1, stations.findIndex((s) => s.way >= q - 1e-6));
    const [a, b] = [stations[i - 1], stations[i]];
    const t = smooth(a.way, b.way, q);
    const x = (s: Station) => {
      const at = (this.wide ? PW / 2 : s.gaze) - (this.css[0] * this.k) / 2;
      return Math.min(this.slack - 12, Math.max(12, at));
    };
    const y = (s: Station) => (PH - this.css[1] * this.k) * (0.02 + 0.96 * s.rise);
    const px = mix(x(a), x(b), t) + this.pan * (1 - Math.min(1, Math.abs(q - Math.round(q)) * 5));
    return [px, mix(y(a), y(b), t)];
  }
  /** Where a station's picture lies on the screen when the camera rests there. */
  frame(s: Station) {
    const [x, y] = this.origin(s.way);
    return { x, y, k: this.k };
  }

  /** How far the camera still has to go before it rests at a station: 1, it is there. */
  arrived(way: number) {
    return clamp01(1 - Math.abs(this.q - way));
  }

  go(way: number, now = false) {
    if (way !== this.goal) this.pan = 0;
    this.goal = way;
    if (now || this.still) {
      this.q = this.reachable(way) ? way : this.q;
      this.v = 0;
    }
    this.wake();
  }
  /** The scroll between two stations moves the camera a little, before it goes. */
  nudge(d: number) {
    if (this.still || d === this.creep) return;
    this.creep = d;
    this.wake();
  }
  lean(x: number, y: number) {
    if (this.still) return;
    this.lean_.toX = x;
    this.lean_.toY = y;
    this.wake();
  }
  /** How far the nearest things stand aside for the pointer (CSS px): the chips go with them. */
  leaning(): Vec2 {
    return [this.lean_.x / this.k, this.lean_.y / this.k];
  }
  /** Look along a room (CSS px), on a screen too narrow for all of it. */
  panBy(dx: number) {
    const [x] = this.origin(this.goal);
    const base = x - this.pan;
    this.pan = Math.min(this.slack - 12 - base, Math.max(12 - base, this.pan - dx * this.k));
    this.onMove?.();
    this.wake();
  }

  // ---- Colour ------------------------------------------------------------------------------------------
  colour(id: ThingId, to: ColourId, station: Station, at?: Vec2) {
    const chip = station.chips.find((c) => c.id === id);
    this.changes[id] = { from: this.changes[id].to, to, t: this.still ? 1 : 0, at: at ?? chip?.at ?? [PW / 2, PH / 2], in: station.picture };
    this.touch(id);
    this.wake();
  }
  private touch(id: ThingId) {
    for (const p of PICTURES) if (this.pics[p] && head(p).tints[id]) this.pics[p]!.stale = true;
  }

  toPicture(s: Station, x: number, y: number): Vec2 {
    const f = this.frame(s);
    return [f.x + x * f.k, f.y + y * f.k];
  }
  /** What is at a point of the screen (CSS px within the canvas). */
  at(s: Station, x: number, y: number): ThingId | null {
    const hit = this.hits[s.picture];
    if (!hit) return null;
    const [px, py] = this.toPicture(s, x, y);
    const i = Math.min(417, Math.max(0, Math.floor((px / PW) * 418)));
    const j = Math.min(234, Math.max(0, Math.floor((py / PH) * 235)));
    const o = (j * 418 + i) * 4;
    if (hit[o] < 110) return null;
    const id = Math.round(hit[o + 1] / 16);
    const tints = head(s.picture).tints;
    return (Object.keys(tints) as ThingId[]).find((n) => tints[n]!.id === id) ?? null;
  }

  private dyePicture(id: PictureId) {
    const { gl, ud } = this;
    const p = this.pics[id]!;
    const h = head(id);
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
    gl.useProgram(this.dyeing);
    gl.disable(gl.BLEND);
    gl.bindVertexArray(this.full);
    gl.uniform4fv(ud.uFrom, from);
    gl.uniform4fv(ud.uTo, to);
    gl.uniform3fv(ud.uRef, ref);
    gl.uniform4fv(ud.uTake, take);
    gl.uniform4fv(ud.uP, at);
    const draw = (t: Target, front: WebGLTexture, what: WebGLTexture, behind: boolean) => {
      [front, p.dye, what].forEach((x, i) => {
        gl.activeTexture(gl.TEXTURE0 + i);
        gl.bindTexture(gl.TEXTURE_2D, x);
      });
      gl.bindFramebuffer(gl.FRAMEBUFFER, t.fb);
      gl.viewport(0, 0, t.w, t.h);
      gl.uniform2f(ud.uSize, t.w, t.h);
      gl.uniform1i(ud.uBehind, behind ? 1 : 0);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, t.tex);
      gl.generateMipmap(gl.TEXTURE_2D);
    };
    draw(p.out.front, p.front, p.what, false);
    if (p.out.back) draw(p.out.back, p.back!, p.under!, true);
    if (p.out.room) draw(p.out.room, p.room!, p.floor!, true);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    p.stale = moving;
  }

  // ---- The walk ----------------------------------------------------------------------------------------
  /** The pictures needed at a point of the walk are there. */
  private reachable(q: number) {
    if (!this.walk) return false;
    const i = Math.min(4, Math.max(0, q));
    return !!this.pics[PICTURES[Math.floor(i)]] && !!this.pics[PICTURES[Math.ceil(i)]];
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
    const goal = Math.min(4, Math.max(0, this.goal + this.creep));
    const d = goal - this.q;
    if (Math.abs(d) > 0.0004 || Math.abs(this.v) > 0.0008) {
      const w = PACE.rest;
      let a = w * w * d - 2 * w * this.v;
      a = Math.min(PACE.gather, Math.max(-PACE.gather * (d * this.v > 0 ? 3 : 1), a * Math.sign(d || 1))) * Math.sign(d || 1);
      this.v = Math.min(PACE.top, Math.max(-PACE.top, this.v + a * dt));
      const next = this.q + this.v * dt;
      if (this.reachable(next)) this.q = Math.min(4, Math.max(0, next));
      else this.v = 0;
      busy = true;
    } else if (this.q !== goal) {
      this.q = goal;
      this.v = 0;
      busy = true;
    }
    const s = this.lean_;
    if (Math.abs(s.toX - s.x) + Math.abs(s.toY - s.y) > 0.02) {
      const f = 1 - Math.exp(-dt * 3);
      s.x += (s.toX - s.x) * f;
      s.y += (s.toY - s.y) * f;
      busy = true;
    }
    this.draw();
    if (!busy) busy = this.catchUp();
    if (busy) this.raf = requestAnimationFrame(this.tick);
    else this.last = 0;
  };

  /** With nothing else to do, the other pictures take the new colours, one a frame. */
  private catchUp() {
    const id = PICTURES.find((p) => this.pics[p]?.stale);
    if (!id) return false;
    this.dyePicture(id);
    return true;
  }

  private bind(unit: number, t: WebGLTexture) {
    this.gl.activeTexture(this.gl.TEXTURE0 + unit);
    this.gl.bindTexture(this.gl.TEXTURE_2D, t);
  }

  private draw() {
    const { gl, uw, walk } = this;
    if (!walk) return;
    const i = Math.min(3, Math.floor(this.q));
    const leg = walk.legs[i];
    const x = this.q - i;
    const inwards = i === 0 ? 1 - x : x; // every leg is kept as a way in; the first is walked out of
    const S = leg.zoom ?? GROWS[i];
    const t = clamp01((1 - S ** -inwards) / (1 - 1 / S));
    const closeup = !!leg.close;
    // When the next picture takes over: while the two are most alike, and before the first is stretched.
    const k = closeup ? smooth(0.2, 0.44, inwards) : smooth(0.24, 0.52, inwards);
    const only = closeup ? inwards >= 0.9995 : false;
    const A = this.pics[leg.a];
    const B = this.pics[leg.b];
    if ((!only && !A) || (k > 0 && !B)) return;
    if (!only && A!.stale) this.dyePicture(leg.a);
    if (k > 0 && B!.stale) this.dyePicture(leg.b);

    gl.useProgram(this.walking);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.viewport(0, 0, this.canvas.width, this.canvas.height);
    const [ox, oy] = this.origin(this.q);
    const [vw, vh] = [this.css[0] * this.k, this.css[1] * this.k];
    gl.uniform4f(uw.uView, ox, oy, 2 / vw, 2 / vh);
    gl.uniform4f(uw.uGrid, walk.step, walk.margin, walk.grid[0], 0);
    gl.uniform3f(uw.uLean, this.lean_.x, this.lean_.y, 0.3);
    gl.uniform1f(uw.uT, t);
    gl.uniform1f(uw.uK, k);
    gl.uniform1i(uw.uPlain, closeup || k <= 0 ? 1 : 0);
    gl.uniform1i(uw.uClose, 0);
    // The lens: it lets go of the room as it nears the thing itself, and finds the thing.
    const away = closeup ? smooth(0.12, 0.8, inwards) : 0;
    gl.uniform1f(uw.uSoft, closeup ? 5.2 * away * S ** -inwards * 1.6 + 1.1 * smooth(0.05, 0.35, inwards) : 0);
    gl.uniform1f(uw.uSoftK, closeup ? 26 * (1 - smooth(0.24, 0.74, inwards)) : 0);
    // The photograph's own outlines, for as long as nothing moves.
    gl.uniform2f(uw.uRest, A?.edge ? 1 - smooth(0.004, 0.06, inwards) : 0, B?.edge && !closeup ? smooth(0.94, 0.996, inwards) : 0);
    gl.uniform1f(uw.uFill, S ** (inwards - 1)); // how much of the screen's width the close-up fills
    if (!only) {
      this.bind(0, A!.out.front.tex);
      this.bind(3, A!.what);
      const mixing = !closeup && k > 0;
      if (A!.edge) this.bind(8, A!.edge);
      if (mixing && B!.edge) this.bind(9, B!.edge);
      if (mixing) {
        this.bind(4, B!.out.front.tex);
        this.bind(7, B!.what);
      }
      const la = head(leg.a).layers;
      const lb = head(leg.b).layers;
      for (const m of leg.layers) {
        const room = m.id === "bg";
        const ia = la.findIndex((l) => l[0] === m.id);
        const ib = lb.findIndex((l) => l[0] === m.id);
        const sa = room ? 0 : la[ia][1];
        this.bind(1, (room ? A!.out.room! : A!.out.back!).tex);
        if (mixing) this.bind(5, (room ? B!.out.room! : B!.out.back!).tex);
        this.bind(2, A!.sheets[Math.floor(sa / 3)]);
        if (mixing) this.bind(6, B!.sheets[ib < 0 ? 0 : Math.floor(lb[ib][1] / 3)]);
        gl.uniform2i(uw.uSheet, room ? 3 : sa % 3, room ? 3 : ib < 0 ? -1 : lb[ib][1] % 3);
        gl.uniform2f(uw.uRank, room ? 0 : ia + 1, room ? 0 : ib + 1);
        // Where the last view has its pot, the dining view had books and a pillow: they are put away on the walk over.
        gl.uniform1f(uw.uStay, i === 3 && (m.id === "books" || m.id === "pillow") ? 1 - smooth(0.1, 0.3, inwards) : 1);
        if (room) gl.disable(gl.BLEND);
        else gl.enable(gl.BLEND);
        gl.bindVertexArray(m.vao!);
        gl.drawElements(gl.TRIANGLES, m.t, gl.UNSIGNED_SHORT, m.i);
      }
    }
    if (closeup && k > 0) {
      gl.uniform1i(uw.uClose, 1);
      this.bind(4, B!.out.front.tex);
      gl.enable(gl.BLEND);
      gl.bindVertexArray(leg.close!.vao!);
      gl.drawElements(gl.TRIANGLES, leg.close!.t, gl.UNSIGNED_SHORT, leg.close!.i);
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
      for (const t of [p.front, p.dye, p.what, p.back, p.under, p.room, p.floor, p.edge, ...p.sheets]) if (t) gl.deleteTexture(t);
      for (const o of [p.out.front, p.out.back, p.out.room])
        if (o) {
          gl.deleteTexture(o.tex);
          gl.deleteFramebuffer(o.fb);
        }
    }
    gl.deleteProgram(this.dyeing);
    gl.deleteProgram(this.walking);
  }
}
