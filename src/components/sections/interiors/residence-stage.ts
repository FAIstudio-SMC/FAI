/*
 * The walk through the residence, drawn live. Four pictures of one house, each laid back onto the walls,
 * floors and furniture it shows (scripts/house): so one real camera can go from the vase, through the living
 * room and the doorway, to the table, and turn to the wall with the ring.
 *
 * - Colour: a picture is dyed once, into a texture of its own, when a colour changes. Every pixel of an edge
 *   is stored in the pure colour of the thing it belongs to, with how much of it that thing covers, so a new
 *   colour leaves no rim of the old one.
 * - Camera: where two pictures show the same part of the house, one gives way to the other while they lie
 *   over each other: the vase finds its focus over the table it stands on; the dining room already stands
 *   behind the doorway when the camera sets off; the ring's wall is the wall the camera turns to.
 *
 * Nothing is drawn while nothing changes.
 */
import { asFound, colourOf, PICTURE, stations, thingOf } from "@/content/residence";
import type { ColourId, Palette, Shade, Station, ThingId } from "@/content/residence";

import { residenceHeads, residencePicture, residenceSet } from "./residence-pictures";
import type { PictureId, ResidenceFile } from "./residence-pictures";

const [PW, PH] = PICTURE;
const MOST = 9; // things a picture can hold, counted from 1
/** A picture is shown a little larger than the screen, so the camera has room to lean. */
const ZOOM = 1.028;
const CHANGE = 1.5;
/** The camera's pace: how fast it goes at most (steps of the walk a second), how quickly it gathers speed, how it comes to rest. */
const PACE = { top: 0.62, gather: 1.25, rest: 3.1 };
const WAYS = stations.map((s) => s.way);
const END = WAYS[WAYS.length - 1];

type Vec2 = readonly [number, number];
type Vec3 = readonly [number, number, number];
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

/** Where a camera stands (unit: the eye's height; x right, y down, z through the doorway), where it looks, and its lens (picture px). */
interface Camera {
  at: Vec3;
  yaw: number;
  f: number;
  c: Vec2;
}
interface House {
  n: number;
  t: number;
  draw: Record<PictureId, [string, number, number][]>;
  cams: Record<PictureId, Camera & { k: number }>;
}

/** The point of the vase the first leg turns about. */
const VASE: Vec3 = [-2.55, 0.56, 3.53];
/** The middle of the ring, where the last leg's eyes are. */
const RING: Vec3 = [4.15, -0.33, 14.6];
/** The way round the table to the ring, seen from where the dining room was looked at: bends of the path. */
const ROUND: readonly Vec2[] = [
  [0, 0],
  [1.05, 0.35],
  [2.4, 2.3],
  [1.95, 3.9],
];

const FULL = `#version 300 es
in vec2 q; void main(){ gl_Position = vec4(q, 0., 1.); }`;

/* A picture, dyed. */
const DYE_V = `#version 300 es
in vec2 q;
uniform vec2 uSize;
uniform vec4 uPart;               // the part of the sheet drawn now
void main(){ gl_Position = vec4((uPart.xy + (q * .5 + .5) * uPart.zw) / uSize * 2. - 1., 0., 1.); }`;
const DYE = `#version 300 es
precision highp float;
precision highp int;
uniform sampler2D tFront, tWhat, tDye;
uniform vec2 uSize;
uniform vec3 uOrigin;             // where the picture's own origin lies on the sheet, and its scale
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
void main(){
  ivec2 at = ivec2(gl_FragCoord.xy);
  vec3 raw = texelFetch(tFront, at, 0).rgb;
  vec3 w = texelFetch(tWhat, at, 0).rgb;   // how much of the pixel it covers, how much of that takes a colour, and as what
  o = vec4(raw * w.r, w.r);
  int id = int(w.b * 255. / 16. + .5);
  if (id < 1 || w.g < .004 || uFrom[id].a + uTo[id].a < .5) return;
  vec4 k = mix(uFrom[id], uTo[id], laid((gl_FragCoord.xy - uOrigin.xy) / uOrigin.z, uP[id], uTake[id].w));
  vec3 c = dec(raw);
  float m = w.g;
  // Where only part of a pixel takes the colour, the thing's own colour comes from just inside it: what is left over stays as it was.
  vec3 pure = mix(dec(texture(tDye, gl_FragCoord.xy / uSize).rgb), c, smoothstep(.9, 1., m));
  vec3 next = max(c - pure * m, 0.) + dressed(pure, uRef[id], k.rgb, uTake[id], uP[id].w > .5) * m;
  o.rgb = enc(mix(c, next, k.a)) * w.r;
}`;

/* The house. A point is kept as a ray from the origin and how near it is: the camera can go straight past it. */
const WALK_V = `#version 300 es
precision highp float;
in vec4 aP;
in float aW, aWhen;
in vec4 aMap;
uniform mat3 uTurn;
uniform vec3 uAt;
uniform vec4 uLens;               // lens, middle of the picture, 1: the first leg
uniform vec4 uView;               // picture point at the top left; clip units per picture px
uniform vec3 uLean;               // a step aside (px, at the nearest thing), and the nearness that stands still
uniform float uTall;
out vec2 vMap, vIn;
out float vWhen, vFar;
void main(){
  float w = mix(aP.w, aW, uLens.w);
  vec3 p = aP.xyz;
  p.y -= uTall * max(0., w - p.y - .75 * w);
  vec3 c = uTurn * (p - uAt * w);
  vec2 m = (uLens.yz - uView.xy) * c.z + uLens.x * c.xy + uLean.xy * (min(w * 3., c.z) - uLean.z * c.z);
  gl_Position = vec4(m.x * uView.z - c.z, c.z - m.y * uView.w, 0., c.z);
  vMap = aMap.xy; vIn = aMap.zw; vWhen = aWhen; vFar = c.z / w;
}`;
const WALK_F = `#version 300 es
precision highp float;
uniform sampler2D tSheet;
uniform float uGone, uNear, uRim, uTwin;
in vec2 vMap, vIn;
in float vWhen, vFar;
out vec4 o;
void main(){
  // 4: gone before the eye walks through it (5: and while the close-up shows its own) ; 2–3: comes when close ; under 0: a soft end ; 0–1: goes
  float a = vWhen > 3.5 ? smoothstep(.9, 1.5, vFar) * (vWhen > 4.5 ? 1. - uTwin : 1.) : vWhen > 1.5 ? uNear * (vWhen - 2.) : vWhen < 0. ? 1. + vWhen : 1. - vWhen * uGone;
  if (uRim > 0.) {
    // Its border melts into the wider picture round it.
    vec2 e = min(vIn, 1. - vIn), s = smoothstep(vec2(0.), vec2(uRim, uRim * .5), e);
    a *= s.x * s.y;
  }
  o = texture(tSheet, vMap, -.45) * a;
}`;
/* One view over the other, each with its own focus. */
const LAY = `#version 300 es
precision highp float;
uniform sampler2D tView;
uniform float uSoft, uK;
out vec4 o;
void main(){
  ivec2 size = textureSize(tView, 0);
  if (uSoft < .35) { o = texelFetch(tView, ivec2(gl_FragCoord.xy), 0) * uK; return; }
  vec2 uv = gl_FragCoord.xy / vec2(size), s = uSoft / vec2(size);
  float lod = max(0., log2(uSoft * .5));
  vec4 c = textureLod(tView, uv, lod) * 1.2; float w = 1.2;
  for (int i = 0; i < 16; i++) {
    float a = float(i) * 2.39996, r = sqrt((float(i) + .7) / 16.);
    c += textureLod(tView, clamp(uv + vec2(cos(a), sin(a)) * r * s, vec2(.0005), vec2(.9995)), lod); w += 1.;
  }
  vec4 sharp = texelFetch(tView, ivec2(gl_FragCoord.xy), 0);
  o = mix(sharp, c / w, smoothstep(.35, 1.6, uSoft)) * uK;
}`;

const PICTURES = ["01", "02", "03", "04"] as const;
const head = (id: PictureId) => residenceHeads().pics[id];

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
  /** Dyed, with its outlines: what the walk is drawn from. */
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
  soft?: number;
  k?: number;
  rim?: number;
  gone?: number;
  near?: number;
  /** How much of the vase and the books the close-up shows itself: this picture leaves them out. */
  twin?: number;
  tall?: number;
  first?: boolean;
}

export class ResidenceStage {
  private gl: WebGL2RenderingContext;
  private programs: Record<"dye" | "walk" | "lay", WebGLProgram>;
  private u: Record<"dye" | "walk" | "lay", Record<string, WebGLUniformLocation | null>> = { dye: {}, walk: {}, lay: {} };
  private full: WebGLVertexArrayObject | null = null;
  private mesh: WebGLVertexArrayObject | null = null;
  private pics: Partial<Record<PictureId, Loaded>> = {};
  private views: Target[] = [];
  private house: House | null = null;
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
  private dead = false;
  private pan = 0;
  private lean_ = { x: 0, y: 0, toX: 0, toY: 0 };
  /** Where the camera is on the walk, where it is going, and how fast. */
  private q: number;
  private goal: number;
  private v = 0;
  private creep = 0;
  ready = false;
  onReady: (() => void) | null = null;
  /** The house could not be drawn, or stopped being drawn: the picture itself takes over. */
  onFail: (() => void) | null = null;
  /** Called when the view has moved (the tags follow). */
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
    this.programs = { dye: program(DYE_V, DYE), walk: program(WALK_V, WALK_F), lay: program(FULL, LAY) };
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
        if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(p) ?? "residence shader");
      }
      this.prepare();
      const blob = await residencePicture("house");
      const raw = await new Response(blob.stream().pipeThrough(new DecompressionStream("gzip"))).arrayBuffer();
      if (this.dead) return;
      this.build(raw);
      const texture = async (name: ResidenceFile, exact: boolean) => {
        const bmp = await createImageBitmap(await residencePicture(name), { colorSpaceConversion: "none", premultiplyAlpha: "none" });
        await frame();
        if (this.dead) throw new Error("gone");
        const t = gl.createTexture()!;
        gl.activeTexture(gl.TEXTURE0);
        gl.bindTexture(gl.TEXTURE_2D, t);
        gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
        gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGB8, gl.RGB, gl.UNSIGNED_BYTE, bmp);
        for (const k of [gl.TEXTURE_WRAP_S, gl.TEXTURE_WRAP_T]) gl.texParameteri(gl.TEXTURE_2D, k, gl.CLAMP_TO_EDGE);
        for (const k of [gl.TEXTURE_MAG_FILTER, gl.TEXTURE_MIN_FILTER]) gl.texParameteri(gl.TEXTURE_2D, k, exact ? gl.NEAREST : gl.LINEAR);
        bmp.close();
        return t;
      };
      // From where the visitor stands, outwards.
      const here = WAYS.indexOf(this.q);
      const order = PICTURES.map((id, i) => ({ id, far: Math.abs(i - here) + (i > here ? 0 : 0.5) })).sort((a, b) => a.far - b.far);
      for (const { id } of order) {
        const h = head(id);
        const [front, what, dye] = await Promise.all([texture(id, true), texture(`${id}-m`, true), `${id}-d` in h.kb ? texture(`${id}-d`, false) : null]);
        this.pics[id] = { front, what, dye, out: this.target(...h.size, this.grain), stale: true };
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

  /** What is where, small, for the pointer. */
  private async readable(id: PictureId) {
    const bmp = await createImageBitmap(await residencePicture(`${id}-h`), { colorSpaceConversion: "none", premultiplyAlpha: "none" });
    const x = Object.assign(document.createElement("canvas"), { width: 418, height: 235 }).getContext("2d", { willReadFrequently: true })!;
    x.drawImage(bmp, 0, 0);
    bmp.close();
    return x.getImageData(0, 0, 418, 235).data;
  }

  private prepare() {
    const { gl } = this;
    for (const name of ["dye", "walk", "lay"] as const) {
      const p = this.programs[name];
      const n = gl.getProgramParameter(p, gl.ACTIVE_UNIFORMS) as number;
      for (let i = 0; i < n; i++) {
        const key = gl.getActiveUniform(p, i)!.name.replace("[0]", "");
        this.u[name][key] = gl.getUniformLocation(p, key);
      }
    }
    gl.useProgram(this.programs.dye);
    ["tFront", "tWhat", "tDye"].forEach((n, i) => gl.uniform1i(this.u.dye[n], i));
    this.full = gl.createVertexArray();
    gl.bindVertexArray(this.full);
    gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);
    for (const p of [this.programs.dye, this.programs.lay]) {
      const q = gl.getAttribLocation(p, "q");
      gl.enableVertexAttribArray(q);
      gl.vertexAttribPointer(q, 2, gl.FLOAT, false, 0, 0);
    }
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
    for (const k of [gl.TEXTURE_WRAP_S, gl.TEXTURE_WRAP_T]) gl.texParameteri(gl.TEXTURE_2D, k, gl.CLAMP_TO_EDGE);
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

  /** The house itself: every point's ray and nearness, its place on its sheet and in its picture. */
  private build(raw: ArrayBuffer) {
    const { gl } = this;
    const size = new DataView(raw).getUint32(0, true);
    const house = JSON.parse(new TextDecoder().decode(new Uint8Array(raw, 4, size))) as House;
    const { n, t } = house;
    const start = 4 + size;
    this.mesh = gl.createVertexArray();
    gl.bindVertexArray(this.mesh);
    gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
    gl.bufferData(gl.ARRAY_BUFFER, new Uint8Array(raw, start, n * 32), gl.STATIC_DRAW);
    const put = (name: string, count: number, type: number, normal: boolean, stride: number, offset: number) => {
      const l = gl.getAttribLocation(this.programs.walk, name);
      gl.enableVertexAttribArray(l);
      gl.vertexAttribPointer(l, count, type, normal, stride, offset);
    };
    put("aP", 4, gl.FLOAT, false, 20, 0);
    put("aW", 1, gl.FLOAT, false, 20, 16);
    put("aWhen", 1, gl.FLOAT, false, 4, n * 20);
    put("aMap", 4, gl.UNSIGNED_SHORT, true, 8, n * 24);
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, gl.createBuffer());
    gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, new Uint8Array(raw, start + n * 32, t * 2), gl.STATIC_DRAW);
    gl.bindVertexArray(null);
    this.house = house;
  }

  // ---- The view ----------------------------------------------------------------------------------------
  layout(w: number, h: number) {
    this.css = [w, h];
    const most = residenceSet() === "l" ? 2560 : 2000;
    this.dpr = Math.min(window.devicePixelRatio || 1, Math.max(1, most / w), 2);
    const [cw, ch] = [Math.round(w * this.dpr), Math.round(h * this.dpr)];
    if (this.canvas.width !== cw || this.canvas.height !== ch) {
      this.canvas.width = cw;
      this.canvas.height = ch;
      this.views.forEach((v) => this.drop(v));
      this.views = [];
    }
    this.k = 1 / (Math.max(w / PW, h / PH) * ZOOM);
    this.slack = PW - w * this.k;
    this.wide = w / h > 1.35;
    this.wake();
  }

  /** The leg of the walk at a point of it, and how far along that. */
  private leg(q: number): [number, number] {
    const i = Math.min(WAYS.length - 2, Math.max(0, WAYS.findIndex((w) => w > q) - 1));
    const j = q >= END ? WAYS.length - 2 : i;
    return [j, clamp01((q - WAYS[j]) / (WAYS[j + 1] - WAYS[j]))];
  }

  /** The picture px at the screen's top left, anywhere on the walk. */
  private origin(q: number): Vec2 {
    const [i, t0] = this.leg(q);
    const [a, b] = [stations[i], stations[i + 1]];
    const t = smooth(0, 1, t0);
    const x = (s: Station) => {
      const at = (this.wide ? PW / 2 : s.gaze) - (this.css[0] * this.k) / 2;
      return Math.min(this.slack - 12, Math.max(12, at));
    };
    const y = (s: Station) => (PH - this.css[1] * this.k) * (0.02 + 0.96 * s.rise);
    const px = mix(x(a), x(b), t) + this.pan * (1 - Math.min(1, Math.min(...WAYS.map((w) => Math.abs(q - w))) * 5));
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
  /** How far the nearest things stand aside for the pointer (CSS px): the tags go with them. */
  leaning(): Vec2 {
    return [this.lean_.x / this.k, this.lean_.y / this.k];
  }
  /** Look along a room (CSS px), on a screen too narrow for all of it. */
  panBy(dx: number) {
    if (this.slack < 40) return; // all of it is in view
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
    const id = Math.round(hit[(j * 418 + i) * 4] / 16);
    const tints = head(s.picture).tints;
    return (Object.keys(tints) as ThingId[]).find((n) => tints[n].id === id) ?? null;
  }

  private dyePicture(id: PictureId) {
    const { gl } = this;
    const ud = this.u.dye;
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
    for (const [x, y, w, hh, ox, oy] of h.parts) {
      gl.uniform4f(ud.uPart, x, y, w, hh);
      gl.uniform3f(ud.uOrigin, ox, oy, h.scale);
      gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    }
    this.bind(0, p.out.tex);
    gl.generateMipmap(gl.TEXTURE_2D);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    p.stale = moving;
  }

  // ---- The walk ----------------------------------------------------------------------------------------
  /** The pictures needed at a point of the walk are there. */
  private reachable(q: number) {
    if (!this.house) return false;
    const [i, t] = this.leg(q);
    return (t >= 1 || !!this.pics[PICTURES[i]]) && (t <= 0 || !!this.pics[PICTURES[i + 1]]);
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
      const w = PACE.rest;
      let a = w * w * d - 2 * w * this.v;
      a = Math.min(PACE.gather, Math.max(-PACE.gather * (d * this.v > 0 ? 3 : 1), a * Math.sign(d || 1))) * Math.sign(d || 1);
      this.v = Math.min(PACE.top, Math.max(-PACE.top, this.v + a * dt));
      const next = this.q + this.v * dt;
      if (this.reachable(next)) this.q = Math.min(END, Math.max(0, next));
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

  /** Where the camera stands, and through which lens it looks, a share of the way along a leg. */
  private camera(i: number, t: number): Camera {
    const cams = this.house!.cams;
    const [a, b] = [cams[PICTURES[i]], cams[PICTURES[i + 1]]];
    if (t <= 0) return a;
    if (t >= 1) return b;
    const across = (c: Camera, p: Vec3): Vec3 => {
      const [x, y, z] = [p[0] - c.at[0], p[1] - c.at[1], p[2] - c.at[2]];
      const [s, o] = [Math.sin(c.yaw), Math.cos(c.yaw)];
      const far = x * s + z * o;
      return [c.c[0] + (c.f * (x * o - z * s)) / far, c.c[1] + (c.f * y) / far, far];
    };
    if (i === 0) {
      // Away from the vase: it gets smaller evenly for the eye, while the long lens gives way to a wide one.
      const [pa, pb] = [across(a, VASE), across(b, VASE)];
      const f = a.f * (b.f / a.f) ** t;
      const size = (a.f / pa[2]) * (b.f / pb[2] / (a.f / pa[2])) ** t;
      const far = f / size;
      const [u, v] = [mix(pa[0], pb[0], t), mix(pa[1], pb[1], t)];
      const cx = mix(a.c[0], b.c[0], t);
      let yaw = mix(a.yaw, b.yaw, t);
      let at: Vec3 = a.at;
      for (let n = 0; n < 6; n++) {
        const [s, o] = [Math.sin(yaw), Math.cos(yaw)];
        const along = (p: Vec3) => p[0] * s + p[2] * o;
        const step = (along(VASE) - along(a.at) - far) / (along(b.at) - along(a.at));
        at = [mix(a.at[0], b.at[0], step), mix(a.at[1], b.at[1], step), mix(a.at[2], b.at[2], step)];
        yaw = Math.atan2(VASE[0] - at[0], VASE[2] - at[2]) - Math.atan((u - cx) / f);
      }
      return { at, yaw, f, c: [cx, v - (f * (VASE[1] - at[1])) / far] };
    }
    const c: Vec2 = [mix(a.c[0], b.c[0], t), mix(a.c[1], b.c[1], t)];
    if (i === 1) {
      // Through the doorway: over the armchair, a little higher, the eyes turning to the door as it comes.
      const at: Vec3 = [mix(a.at[0], b.at[0], t) + 0.16 * Math.sin(Math.PI * t), mix(a.at[1], b.at[1], smooth(0, 0.4, t)) - 0.12 * Math.sin(Math.PI * Math.min(1, t / 0.7)), mix(a.at[2], b.at[2], t)];
      return { at, yaw: a.yaw + (b.yaw - a.yaw) * smooth(0.01, 0.72, t), f: mix(a.f, b.f, t), c };
    }
    // Round the end of the table, and face to face with the wall.
    const s = 1 - t;
    const on = (k: 0 | 1) => 3 * s * s * t * ROUND[1][k] + 3 * s * t * t * ROUND[2][k] + t * t * t * ROUND[3][k];
    const at: Vec3 = [a.at[0] + a.k * on(0), a.at[1], a.at[2] + a.k * on(1)];
    const f = a.f * (b.f / a.f) ** smooth(0, 1, t);
    const u = mix(across(a, RING)[0], across(b, RING)[0], smooth(0, 1, t));
    return { at, yaw: Math.atan2(RING[0] - at[0], RING[2] - at[2]) - Math.atan((u - c[0]) / f), f, c };
  }

  /** One picture's part of the house, from where the camera stands: onto the screen, or on a sheet of its own first. */
  private scene(id: PictureId, cam: Camera, look: Look = {}) {
    const { gl } = this;
    const uw = this.u.walk;
    const own = (look.k ?? 1) < 1 || (look.soft ?? 0) >= 0.35;
    const [w, h] = [this.canvas.width, this.canvas.height];
    if (own && !this.views.length) this.views = [this.target(w, h)];
    gl.bindFramebuffer(gl.FRAMEBUFFER, own ? this.views[0].fb : null);
    gl.viewport(0, 0, w, h);
    if (own) {
      gl.clearColor(0, 0, 0, 0);
      gl.clear(gl.COLOR_BUFFER_BIT);
    }
    gl.useProgram(this.programs.walk);
    const [s, o] = [Math.sin(cam.yaw), Math.cos(cam.yaw)];
    gl.uniformMatrix3fv(uw.uTurn, false, [o, 0, s, 0, 1, 0, -s, 0, o]);
    gl.uniform3f(uw.uAt, ...cam.at);
    gl.uniform4f(uw.uLens, cam.f, cam.c[0], cam.c[1], look.first ? 1 : 0);
    const [ox, oy] = this.origin(this.q);
    gl.uniform4f(uw.uView, ox, oy, 2 / (this.css[0] * this.k), 2 / (this.css[1] * this.k));
    gl.uniform3f(uw.uLean, this.lean_.x, this.lean_.y, 0.3);
    gl.uniform1f(uw.uTall, look.tall ?? 0);
    gl.uniform1f(uw.uGone, look.gone ?? 0);
    gl.uniform1f(uw.uNear, look.near ?? 0);
    gl.uniform1f(uw.uRim, look.rim ?? 0);
    gl.uniform1f(uw.uTwin, look.twin ?? 0);
    this.bind(0, this.pics[id]!.out.tex);
    gl.enable(gl.BLEND);
    gl.bindVertexArray(this.mesh);
    const list = this.house!.draw[id];
    const last = list[list.length - 1];
    gl.drawElements(gl.TRIANGLES, last[1] + last[2] - list[0][1], gl.UNSIGNED_SHORT, list[0][1] * 2);
    if (!own) return;
    const view = this.views[0];
    this.bind(0, view.tex);
    if ((look.soft ?? 0) >= 0.35) gl.generateMipmap(gl.TEXTURE_2D);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.useProgram(this.programs.lay);
    gl.uniform1f(this.u.lay.uSoft, look.soft ?? 0);
    gl.uniform1f(this.u.lay.uK, look.k ?? 1);
    gl.bindVertexArray(this.full);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
  }

  private draw() {
    const { gl } = this;
    if (!this.house) return;
    const [i, t] = this.leg(this.q);
    const px = this.canvas.width / (this.css[0] * this.k); // screen px per picture px
    // What each leg shows of its two pictures.
    const looks: [PictureId, Look][] = [];
    if (i === 0) {
      const near = 1 - t;
      const k = smooth(0.26, 0.56, near);
      if (near < 0.9995) looks.push(["02", { first: true, twin: smooth(0.6, 1, k), soft: 17 * smooth(0.06, 0.8, near) * px }]);
      if (k > 0) looks.push(["01", { k, soft: 22 * (1 - smooth(0.3, 0.8, near)) * px, rim: near < 0.9995 ? 0.002 + 0.3 * smooth(0, 0.16, t) : 0 }]);
    } else if (i === 1) {
      const gone = smooth(0.03, 0.17, t);
      if (t > 0) looks.push(["03", { tall: 0.29 * (1 - smooth(0.1, 0.8, t)), near: 1 - smooth(0.94, 1, t) }]);
      if (t < 1) looks.push(["02", { gone, near: smooth(0.3, 0.46, t) }]);
    } else {
      const k = smooth(0.42, 0.74, t);
      if (t < 0.9995) looks.push(["03", { near: smooth(0, 0.06, t) }]);
      if (k > 0) looks.push(["04", { k, rim: t < 0.9995 ? Math.max(0.002, 0.34 * (1 - t)) : 0 }]);
    }
    if (looks.some(([id]) => !this.pics[id])) return;
    for (const [id] of looks) if (this.pics[id]!.stale) this.dyePicture(id);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.viewport(0, 0, this.canvas.width, this.canvas.height);
    gl.clearColor(0.1, 0.06, 0.04, 1);
    gl.clear(gl.COLOR_BUFFER_BIT);
    const cam = this.camera(i, t);
    for (const [id, look] of looks) this.scene(id, cam, look);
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
    this.views.forEach((v) => this.drop(v));
    for (const p of Object.values(this.programs)) gl.deleteProgram(p);
  }
}
