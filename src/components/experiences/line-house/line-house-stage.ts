/*
 * Line House, drawn live (WebGL 2, no library).
 *
 * One stage, four kinds of picture that lie exactly over each other:
 * - the drawing: the word on the sheet, the line that runs out of it, the plan, and the white model that stands
 *   up out of the plan (scripts/line-house/model.py);
 * - the first view of the finished house, which takes the model's place from the ground up;
 * - the way down to it, a camera that travels freely (line-house-walk.ts);
 * - the photograph it ends on. What stands before its sky is known to the leaf (scripts/line-house/word.py), and
 *   there is more of the same sky above it: so a word can rise behind the roof, and another take its place.
 *
 * Everything reads `state`, which the story (LineHouse.tsx) moves. Nothing is drawn while nothing changes.
 * Coordinates: metres, x east, y up, z south. The line lies on z = 0.
 */
import { Walk } from "./line-house-walk";
import { between, clamp, ending, FILM_ASPECT, FILM_LAST, filmWindow, mix, toPhoto } from "./line-house-window";
import type { Ending, Tangents, Window } from "./line-house-window";
import { printWord } from "./line-house-word";

/** The share of its width that a photograph holds: the phone's is cut to what a phone shows (scripts/line-house/lights.py). */
const WHOLE = [0, 1] as const;
const PHONE = [0.385, 0.765] as const;
/** At most this many letters stand in the last sky: those of the word it began with, then those of the word it ends on. */
const LETTERS = 9;

export interface LineHouseState {
  /** Where the camera is on its way: 0 the word, 1 the plan, 2 the sheet laid down, 3 the building site, 4 the first view. */
  shot: number;
  /** The line: metres east its pen has come, and its swell to a wall's thickness (0–1). */
  pen: number;
  swell: number;
  /** The plan's strokes (0–1): the line's outline, floors and path, the house, the garden's walls. */
  outline: number;
  floorPlan: number;
  housePlan: number;
  gardenPlan: number;
  /** The word's ink (1 written, 0 gone), once it is out of sight. */
  word: number;
  /** Standing up: the wave along the line (metres east), the garden's walls, the floors, the two storeys (0–1). */
  wall: number;
  garden: number;
  floor: number;
  storey1: number;
  storey2: number;
  /** The light's front (metres east): behind it the drawing is the white model. */
  light: number;
  /** The materials' front (0–1), from the ground up. */
  matter: number;
  /** The way down: 0 the first view, 120 the place of the photograph. */
  way: number;
  /** The camera steps back and looks up, from there to the ending (0–1). */
  back: number;
  /** The evening turns warmer (0–1). */
  evening: number;
  /** Each letter of the two words in the sky: how far it has risen from behind the house (0–1), how far it stands off
   * its place to the right (in capitals' heights), and its ink (0–1). */
  rise: number[];
  run: number[];
  ink: number[];
}

export const atRest = (): LineHouseState => ({
  shot: 0, pen: 13, swell: 0, outline: 0, floorPlan: 0, housePlan: 0, gardenPlan: 0, word: 1,
  wall: -WAVE, garden: 0, floor: 0, storey1: 0, storey2: 0, light: LIGHT_FROM, matter: 0,
  way: 0, back: 0, evening: 0, rise: Array(LETTERS).fill(0), run: Array(LETTERS).fill(0), ink: Array(LETTERS).fill(0),
});

/** The wave in which the line stands up (metres), and the light's way across the site. */
export const WAVE = 12;
export const LIGHT_FROM = -14;
export const LIGHT_TO = 60;
/** Down to here (share of its height) there is sky in the photograph; as in scripts/line-house/word.py. */
const SKY_END = "0.5596";
/** The sky picture's foot and head (tangents), as in scripts/line-house/sky.py. */
const SKY = [-0.15, 1.0844] as const;
/** The first view's order (scripts/line-house/first.py): where heights begin in it, and how far they reach. */
const STAND = 0.26;
const RISE = 0.72;
const TOP = 9.76;
/** The materials' front at the end: past everything, its soft edge too. */
const MATTER_TO = 1.09;

/** The word: its size (metres an em), the gap to the line, its texels, and how far its pen goes while it draws one letter. */
const WORD_EM = 6.4;
const WORD_GAP = 0.35;
const WORD_PX = 640;
export const WORD_SOFT = 3.2;
const LINE_WIDTH = 0.6;

interface Meta {
  q: number;
  glass: { pos: number; n: number; idx: number; ni: number };
  solid: { pos: number; uv: number; n: number; idx: number; ni: number };
  edges: { pos: number; draw: number; n: number };
  datums: Record<"floor" | "slab1" | "slab1Top" | "wallTop" | "gardenWall", number>;
  line: { x0: number; x1: number; spine: [number, number] };
  lightmap: { scale: number; paperLit: [number, number, number]; paper: [number, number, number, number] };
  first: { location: [number, number, number]; bearing: number; tilt: number; fov: number };
  photo: { location: [number, number, number]; bearing: number; tilt: number; window: [number, number, number, number] };
  last: [number, number, number, number];
}

type Vec3 = [number, number, number];
type Mat4 = Float32Array;

const DEG = Math.PI / 180;
const PAGE = [0.9473, 0.9131, 0.8632] as const; // #f9f5ef, linear

/* ---- Shaders ------------------------------------------------------------------------------------------- */
const HEAD = `#version 300 es
precision highp float;
vec3 toSRGB(vec3 c){ return mix(c*12.92, 1.055*pow(max(c,0.),vec3(1./2.4))-0.055, step(0.0031308,c)); }
vec3 toLinear(vec3 c){ return mix(c/12.92, pow((c+0.055)/1.055,vec3(2.4)), step(0.04045,c)); }
const vec3 PAGE = vec3(${PAGE.join(",")});
`;
/** How the parts stand up, shared by surfaces and edges. x: group; the heights of floors come from the model's data. */
const LIFT = `
uniform mat4 uVP; uniform vec4 uRise; uniform vec2 uWave; uniform vec3 uLevels; uniform float uGarden; uniform float uQ;
vec3 lift(vec3 p, float g){
  if (g < 0.5) { float r = clamp((uWave.x - p.x)/uWave.y, 0., 1.); return vec3(p.x, p.y*r*r*(3.-2.*r), p.z); }
  if (g > 3.5 && g < 4.5) return vec3(p.x, p.y*uGarden, p.z);
  if (g < 1.5) return vec3(p.x, p.y*uRise.x, p.z);
  float y = min(p.y, uLevels.x)*uRise.x + max(min(p.y, uLevels.y) - uLevels.x, 0.)*uRise.y + max(p.y - uLevels.y, 0.)*uRise.z;
  return vec3(p.x, y, p.z);
}
`;
const LIT = `
uniform float uLight;
float litAt(float x){ return 1. - smoothstep(uLight-6., uLight+6., x); }
`;

const SOLID_V = `${HEAD}${LIFT}
in vec4 aPos; in vec2 aUv; out vec3 vP; out vec2 vUv; flat out float vG; out float vY;
void main(){ vec3 p = aPos.xyz/uQ; vG = aPos.w; vY = p.y; p = lift(p, vG); vP = p; vUv = aUv; gl_Position = uVP*vec4(p,1.); }`;
const SOLID_F = `${HEAD}${LIT}
uniform vec4 uRise; uniform float uGarden; uniform vec3 uLevels; uniform sampler2D uMap; uniform float uScale; uniform float uLine;
in vec3 vP; in vec2 vUv; flat in float vG; in float vY; out vec4 o;
float bayer2(vec2 a){ a = floor(a); return fract(dot(a, vec2(.5, a.y*.75))); }
float bayer4(vec2 a){ return bayer2(.5*a)*.25 + bayer2(a); }
void main(){
  if (uLine > -1.) {
    // The level line the materials climb by.
    float d = abs(vP.y - uLine), w = fwidth(vP.y);
    float a = 1. - smoothstep(.7, 1.7, d/max(w, 1e-4));
    if (a < .01 || w > .2) discard;
    o = vec4(vec3(.757,.604,.357)*a, a); return;
  }
  float lit = litAt(vP.x);
  float upper = vY > uLevels.y + .01 ? smoothstep(0.,.08,uRise.z) : 1.;
  float show = vG < .5 ? 1. : vG < 1.5 ? smoothstep(0.,.25,uRise.x) : vG < 2.5 ? smoothstep(0.,.12,uRise.y)*upper : vG < 3.5 ? lit : smoothstep(0.,.15,uGarden);
  if (vG < .5 && vP.y < .004 && vY > .01) discard;
  if (show < .999 && bayer4(gl_FragCoord.xy) >= show) discard;
  vec3 c = vec3(.8,.79,.775)*toLinear(texture(uMap, vUv).rgb)*uScale;
  o = vec4(toSRGB(mix(PAGE, c, lit)), 1.);
}`;

const GLASS_V = `${HEAD}${LIFT}
in vec3 aPos; out vec3 vP;
void main(){ vec3 p = lift(aPos/uQ, 2.); vP = p; gl_Position = uVP*vec4(p,1.); }`;
const GLASS_F = `${HEAD}${LIT}
in vec3 vP; out vec4 o;
void main(){ o = vec4(mix(vec3(1.), pow(vec3(.93,.95,.95), vec3(1./2.2)), litAt(vP.x)), 1.); }`;

const EDGE_V = `${HEAD}${LIFT}
in vec4 aPos; in vec4 aDraw; out vec3 vP; flat out float vG; out float vAlong; flat out vec3 vDraw;
void main(){ vec3 p = lift(aPos.xyz/uQ, aPos.w > 4.5 ? 2. : aPos.w); vG = aPos.w; vP = p; vAlong = aDraw.x; vDraw = aDraw.yzw; gl_Position = uVP*vec4(p,1.); }`;
const EDGE_F = `${HEAD}${LIT}
uniform vec4 uRise; uniform vec4 uPlan; uniform float uGarden;
in vec3 vP; flat in float vG; in float vAlong; flat in vec3 vDraw; out vec4 o;
void main(){
  float lit = litAt(vP.x);
  float drawn = vG < .5 ? uPlan.x : vG < 1.5 ? uPlan.y : vG > 3.5 && vG < 4.5 ? uPlan.w : uPlan.z;
  float a = 1.;
  if (vG > 2.5 && vG < 3.5) a = lit*.8;
  else if (vG > 5.5) a = .1*smoothstep(.6,1.,uRise.z);
  else if (vG > 4.5) a = .42*smoothstep(.35,1.,uRise.y);
  else if (vG < .5) a = drawn;
  else {
    float k = (drawn - vDraw.x)/max(vDraw.y, .01);
    if (vAlong > k) discard;
    // The storeys above the plan are drawn as they rise.
    if (vG > 1.5 && vG < 2.5) a = max(vDraw.z, smoothstep(.0,.12,uRise.y));
  }
  a *= mix(1., .16, lit);
  if (a < .004) discard;
  o = vec4(vec3(.49,.38,.224)*a, a);
}`;

const STROKE_V = `${HEAD}${LIFT}
uniform vec2 uStroke; in vec4 aPos; out float vX; flat out float vLead;
void main(){
  // x, side, top, 1 on the line itself (0: what leads to it from the word, always a hairline)
  float w = mix(uStroke.y, ${LINE_WIDTH.toFixed(2)}, uStroke.x*aPos.w);
  vec3 p = lift(vec3(aPos.x, aPos.z, 0.), 0.); p.y += .004; p.z = aPos.y*.5*w; vX = aPos.x; vLead = 1.-aPos.w; gl_Position = uVP*vec4(p,1.);
}`;
const STROKE_F = `${HEAD}${LIT}
uniform vec2 uStroke; uniform float uPen; in float vX; flat in float vLead; out vec4 o;
void main(){
  if (vX > uPen) discard;
  float a = vLead > .5 ? 1.-smoothstep(0.,.6,uStroke.x) : 1.-litAt(vX);
  if (a < .004) discard;
  o = vec4(vec3(.161,.149,.133)*a, a);
}`;

const SHEET_V = `${HEAD}uniform mat4 uVP; in vec2 aPos; out vec2 vP; void main(){ vP = aPos; gl_Position = uVP*vec4(aPos.x,0.,aPos.y,1.); }`;
const SHEET_F = `${HEAD}${LIT}
uniform sampler2D uPaper; uniform vec3 uLitPage; uniform vec4 uPaperRect;
uniform sampler2D uType; uniform vec4 uTypeRect; uniform vec4 uInk; uniform vec3 uGuide;
in vec2 vP; out vec4 o;
// A printed word drawn by its pen: each letter in outline once the pen reaches it, its ink flooding inwards as the pen goes on.
float drawn(vec2 xz, float px){
  vec2 t = (xz - uTypeRect.xy)/(uTypeRect.zw - uTypeRect.xy);
  vec3 s = texture(uType, vec2(clamp(t.x,0.,1.), 1.-clamp(t.y,0.,1.))).rgb;
  float depth = s.g*uInk.z, aa = fwidth(depth);
  float inside = step(0.,t.x)*step(t.x,1.)*step(0.,t.y)*step(t.y,1.);
  float k = clamp((uInk.x - mix(uTypeRect.x, uTypeRect.z, s.b))/uInk.y, 0., 1.);
  float band = mix(1.2*px, uInk.z + px, k*k);
  return s.r*inside*smoothstep(0.,.04,k)*(1.-smoothstep(band-aa, band+aa, depth));
}
void main(){
  vec2 luv = (vP - uPaperRect.xy)/(uPaperRect.zw - uPaperRect.xy);
  vec3 lm = min(toLinear(texture(uPaper, clamp(luv,0.,1.)).rgb)/uLitPage, vec3(1.));
  vec2 e = min(luv, 1.-luv); lm = mix(vec3(1.), lm, smoothstep(0.,.02,min(e.x,e.y)));
  vec3 c = toSRGB(PAGE*mix(vec3(1.), lm, litAt(vP.x)));
  if (uGuide.y > 0.) {
    float aa = fwidth(vP.y), g = 1.-smoothstep(.5*uGuide.z, .5*uGuide.z+aa, abs(vP.y));
    c = mix(c, vec3(.647,.612,.561), g*(1.-smoothstep(uGuide.x-.4, uGuide.x, vP.x))*uGuide.y);
  }
  float a = uInk.w > 0. ? drawn(vP, length(fwidth(vP)))*uInk.w : 0.;
  o = vec4(mix(c, vec3(.161,.149,.133), a), 1.);
}`;

const FULL_V = `${HEAD}in vec2 aPos; out vec2 q; void main(){ q = aPos*.5; gl_Position = vec4(aPos,0.,1.); }`;
/* The first view. uv = q * size + centre, y up. */
const FILM_F = `${HEAD}
uniform sampler2D uPic; uniform sampler2D uOrder; uniform vec4 uMapping; uniform vec2 uRect; uniform float uFront; uniform float uSoft;
in vec2 q; out vec4 o;
void main(){
  vec2 uv = q*uMapping.zw + uMapping.xy;
  float a = step(0.,uv.y)*step(uv.y,1.)*step(0.,uv.x)*step(uv.x,1.);
  // Where the picture ends inside the screen (a phone, at first), it ends softly.
  if (uSoft > 0.) a *= smoothstep(0.,.09,uv.y)*smoothstep(0.,.05,1.-uv.y);
  if (uFront < 1.08) { float t = texture(uOrder, uv).r; a *= smoothstep(0.,.045,uFront - t); }
  if (a < .002) discard;
  vec3 c = texture(uPic, vec2((uv.x-uRect.x)/(uRect.y-uRect.x), uv.y)).rgb;
  o = vec4(c*a, a);
}`;
/* The photograph, the sky behind and above it, and the word that stands between the two. */
const PHOTO_F = `${HEAD}
uniform sampler2D uDusk, uMask, uSky, uType; uniform vec4 uMapping; uniform vec2 uRect; uniform vec4 uTall; uniform float uEvening; uniform float uShow;
uniform vec4 uAt[${LETTERS}]; uniform vec4 uCell[${LETTERS}]; uniform float uInks[${LETTERS}];
in vec2 q; out vec4 o;
float hash(vec2 p){ return fract(sin(dot(p, vec2(127.1,311.7)))*43758.5453); }
void main(){
  vec2 uv = q*uMapping.zw + uMapping.xy; vec2 t = vec2((uv.x-uRect.x)/(uRect.y-uRect.x), uv.y); float y = 1.-uv.y;
  float m = y < 0. ? 0. : y > ${SKY_END} ? 1. : texture(uMask, vec2(t.x, 1.-y/${SKY_END})).r;
  vec3 c = toLinear(texture(uDusk, t).rgb);
  if (m < .998) {
    // (uTall: the photograph's foot and head, the sky picture's foot and head, as tangents.)
    vec3 sky = toLinear(texture(uSky, vec2(uv.x, (mix(uTall.x, uTall.y, uv.y)-uTall.z)/(uTall.w-uTall.z))).rgb);
    c = mix(sky, c, y < 0. ? 0. : smoothstep(.004, .06, y));
    // The evening turns: a calmer blue above, the page's own warmth on the horizon.
    float g = pow(clamp((y+.2)/.72, 0., 1.), 1.5);
    vec3 warm = mix(sky, vec3(dot(sky, vec3(.2126,.7152,.0722))), .24)*mix(vec3(.90,.95,.92), vec3(1.2,1.04,.86), g);
    vec3 late = mix(sky, warm, uEvening);
    float w = 0.;
    for (int i = 0; i < ${LETTERS}; i++) {
      vec2 k = (vec2(uv.x, y) - uAt[i].xy)/uAt[i].zw;
      if (k.x > 0. && k.x < 1. && k.y > 0. && k.y < 1.) w = max(w, uInks[i]*texture(uType, uCell[i].xy + k*uCell[i].zw).r);
    }
    c = max(c + (1.-m)*(mix(late, PAGE, w) - sky), 0.);
  }
  o = vec4((toSRGB(c) + (hash(gl_FragCoord.xy)-.5)/255.)*uShow, uShow);
}`;

interface Program {
  p: WebGLProgram;
  u: Record<string, WebGLUniformLocation | null>;
}
/** A view: where from, which way, and its edges as tangents (left, right, foot, head). */
interface Eye {
  at: Vec3;
  az: number;
  el: number;
  l: number;
  r: number;
  b: number;
  t: number;
  /** How far the thing looked at is, and what a pixel measures there (metres). */
  d: number;
  px: number;
}
/** A resting place of the camera in the drawing: what stands in the middle, how much is seen there. */
interface Shot {
  t: Vec3;
  az: number;
  el: number;
  /** Half the view's height, as a tangent and in metres at the target (logarithms: they change in proportion). */
  tan: number;
  half: number;
  /** The lens moved off its middle (shares of the half height). */
  kx: number;
  ky: number;
}

const basis = (azDeg: number, elDeg: number) => {
  const az = azDeg * DEG;
  const el = elDeg * DEG;
  const f: Vec3 = [Math.sin(az) * Math.cos(el), -Math.sin(el), -Math.cos(az) * Math.cos(el)];
  const r: Vec3 = [Math.cos(az), 0, Math.sin(az)];
  const u: Vec3 = [r[1] * f[2] - r[2] * f[1], r[2] * f[0] - r[0] * f[2], r[0] * f[1] - r[1] * f[0]];
  return { f, r, u };
};
const dot = (a: Vec3, b: Vec3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];

export interface StageOptions {
  /** The folder of the house's files. */
  base: string;
  /** CSS font-family of the written word. */
  family: string;
  word: string;
  /** The word it ends on. */
  last: string;
  /** Which photographs: p for phones (cut to what they show), m, or l for large and dense screens. */
  size: "p" | "m" | "l";
  /** Slow or metered line: the way down is a slow change from the first view to the photograph. */
  light: boolean;
  /** Nothing moves: a good moment for heavy work. */
  quiet: () => boolean;
}

export class LineHouseStage {
  readonly state = atRest();
  /** The opening: the pen on the word and on the line (metres east), the pencil guide's front (0–1) and its ink. */
  readonly intro = { word: Infinity, pen: Infinity, guide: 1, guideInk: 0 };
  /** Where the word's ink lies and the line begins and ends (metres east). */
  type = { from: -10, to: 1 };
  lineStart = 1.4;
  lineEnd = 39.1;
  onDraw: () => void = () => {};
  /** The way down or a photograph has become ready. */
  onLoad: () => void = () => {};

  private gl: WebGL2RenderingContext;
  private programs = {} as Record<"solid" | "glass" | "edge" | "stroke" | "sheet" | "film" | "photo", Program>;
  private vaos = {} as Record<"solid" | "glass" | "edge" | "stroke" | "sheet" | "full", WebGLVertexArrayObject>;
  private textures = {} as Record<string, WebGLTexture>;
  private meta!: Meta;
  private walk: Walk | null = null;
  private noWalk = false;
  private asleep = 0;
  /** The screen, in its own points. */
  private full: [number, number] = [1, 1];
  private beat = { at: 0, n: 0, late: 0 };
  private strokeCount = 0;
  private typeRect: [number, number, number, number] = [0, 0, 1, 1];
  /** The letters of the two words in the sky: where each lies in its picture, its size, where it stands in its word, and that word's width (in capitals' heights). */
  private letters = { cells: new Float32Array(LETTERS * 4), size: [] as [number, number][], at: [] as number[], width: [] as number[], wide: 2.7, rise: 1 };
  private end: Ending = { win: { cx: 0.5, cy: 0.5, w: 1, h: 1 }, cap: 0.25, base: 0.23, x: 0.5, hold: 1 };
  private inkDepth = 1;
  private w = 1;
  private h = 1;
  private shots: Shot[] = [];
  private frame = 0;
  private dead = false;
  private abort = new AbortController();
  /** What the photograph in use holds of the whole one, and what is still on its way. */
  private duskCut: typeof WHOLE | typeof PHONE = WHOLE;
  private coming: Promise<void> | null = null;
  /** What has come. */
  private have = { first: false, photo: false };

  constructor(
    private canvas: HTMLCanvasElement,
    private o: StageOptions,
  ) {
    const gl = canvas.getContext("webgl2", { alpha: false, antialias: true, powerPreference: "high-performance" });
    if (!gl) throw new Error("no WebGL 2");
    this.gl = gl;
  }

  /** The drawing and the model: enough to begin. */
  async start() {
    const { base } = this.o;
    const signal = this.abort.signal;
    const [meta, bin, print] = await Promise.all([
      fetch(`${base}house.json`, { signal }).then((r) => r.json() as Promise<Meta>),
      fetch(`${base}house.bin`, { signal }).then((r) => (r.ok ? r.arrayBuffer() : Promise.reject(new Error(`house.bin ${r.status}`)))),
      printWord(this.o.word, this.o.family, WORD_PX),
      this.picture("map", "lightmap-house.webp"),
      this.picture("paper", "lightmap-paper.webp"),
    ]);
    if (this.dead) return;
    this.meta = meta;
    const gl = this.gl;
    const make = (v: string, f: string): Program => {
      const p = gl.createProgram()!;
      for (const [kind, src] of [[gl.VERTEX_SHADER, v], [gl.FRAGMENT_SHADER, f]] as const) {
        const s = gl.createShader(kind)!;
        gl.shaderSource(s, src);
        gl.compileShader(s);
        gl.attachShader(p, s);
        gl.deleteShader(s);
      }
      ["aPos", "aUv", "aDraw"].forEach((name, i) => gl.bindAttribLocation(p, i, name));
      gl.linkProgram(p);
      return { p, u: {} };
    };
    const P = {
      solid: make(SOLID_V, SOLID_F), glass: make(GLASS_V, GLASS_F), edge: make(EDGE_V, EDGE_F), stroke: make(STROKE_V, STROKE_F),
      sheet: make(SHEET_V, SHEET_F), film: make(FULL_V, FILM_F), photo: make(FULL_V, PHOTO_F),
    };
    for (const [name, x] of Object.entries(P)) {
      if (!gl.getProgramParameter(x.p, gl.LINK_STATUS)) {
        const why = [gl.getProgramInfoLog(x.p), ...(gl.getAttachedShaders(x.p) ?? []).map((s) => gl.getShaderInfoLog(s))].join("\n");
        throw new Error(`${name}: ${why}`);
      }
      const n = gl.getProgramParameter(x.p, gl.ACTIVE_UNIFORMS) as number;
      for (let i = 0; i < n; i++) {
        const key = gl.getActiveUniform(x.p, i)!.name.replace("[0]", "");
        x.u[key] = gl.getUniformLocation(x.p, key);
      }
    }
    this.programs = P;

    // The word: its last letter just short of the line, its foot on it.
    const m = WORD_EM / WORD_PX;
    this.lineStart = meta.line.x0 - 0.6;
    this.lineEnd = meta.line.x1;
    const x1 = this.lineStart - WORD_GAP + print.pad * m;
    const x0 = x1 - print.width * m;
    const z0 = -(print.pad + print.ascent) * m;
    this.typeRect = [x0, z0, x1, z0 + print.height * m];
    this.type = { from: x0 + print.pad * m, to: this.lineStart - WORD_GAP };
    this.inkDepth = print.depthMax * m;
    this.textures.type = this.texture(print.data, print.width, print.height);

    this.lastWord();
    this.geometry(bin);
    this.layout();
    this.invalidate();
  }

  /** What comes after: the first view, then the photograph and the way down to it. */
  more() {
    return (this.coming ??= this.others());
  }

  private async others() {
    const s = this.o.size;
    await Promise.allSettled([this.picture("first", "first.webp"), this.picture("order", "order.webp")]);
    this.have.first = !!this.textures.first && !!this.textures.order;
    this.onLoad();
    this.invalidate();
    if (this.dead) return;
    if (this.o.light) this.noWalk = true;
    else this.setOut();
    this.duskCut = s === "p" ? PHONE : WHOLE;
    await Promise.allSettled([this.picture("dusk", `dusk-${s}.webp`)]);
    await Promise.allSettled([this.picture("mask", `mask-${s}.webp`), this.picture("sky", "sky.webp")]);
    this.have.photo = !!(this.textures.dusk && this.textures.mask && this.textures.sky);
    this.onLoad();
    this.invalidate();
  }

  /** A phone turned on its side shows more than the pictures cut for it hold: the whole ones take their place. */
  private async widen() {
    this.o.size = "m";
    await this.coming;
    if (this.dead || this.duskCut === WHOLE) return;
    await Promise.allSettled([this.picture("dusk2", "dusk-m.webp"), this.picture("mask2", "mask-m.webp")]);
    const { gl, textures: T } = this;
    if (this.dead || !T.dusk2 || !T.mask2) return;
    for (const old of [T.dusk, T.mask]) if (old) gl.deleteTexture(old);
    T.dusk = T.dusk2;
    T.mask = T.mask2;
    delete T.dusk2;
    delete T.mask2;
    this.duskCut = WHOLE;
    this.have.photo = !!T.sky;
    if (!this.noWalk) {
      this.walk?.dispose();
      this.setOut();
    }
    this.onLoad();
    this.invalidate();
  }

  private setOut() {
    const { gl, meta, vaos } = this;
    const walk = new Walk({
      gl,
      base: this.o.base,
      size: this.o.size,
      basis,
      project: (eye) => this.project(eye),
      solid: () => ({ vao: vaos.solid, count: meta.solid.ni, q: meta.q }),
      full: () => vaos.full,
      ends: () => ({ first: this.textures.first, dusk: this.textures.dusk, photo: meta.photo.window as Tangents, last: meta.last as Tangents, duskCut: this.duskCut }),
      quiet: this.o.quiet,
      screen: () => this.full,
    });
    this.walk = walk;
    walk.onOpen = () => {
      this.onLoad();
      this.invalidate();
    };
    walk.load().catch((error) => {
      if (this.dead || this.walk !== walk) return;
      // Without it the first view changes into the photograph.
      this.noWalk = true;
      if (process.env.NODE_ENV !== "production") console.warn("[FAI] Line House: no way down.", error);
      this.onLoad();
    });
  }

  /** May the story go on to the materials, down to the house, back up from it, to its end? */
  get ready() {
    return { first: this.have.first, way: this.have.first && !!this.textures.dusk && (this.noWalk || !!this.walk?.loaded && (this.walk.open || this.state.way > 0)), back: this.noWalk || !!this.walk?.open, photo: this.have.photo };
  }

  private async picture(name: string, file: string) {
    const r = await fetch(this.o.base + file, { signal: this.abort.signal });
    if (!r.ok) throw new Error(`${file} ${r.status}`);
    // The light maps are read as the model gives them (their first row at the top); pictures stand upright.
    const upright = name !== "map" && name !== "paper";
    const image = await createImageBitmap(await r.blob(), { imageOrientation: upright ? "flipY" : "none", premultiplyAlpha: "none", colorSpaceConversion: "none" });
    if (this.dead) return image.close();
    this.textures[name] = this.texture(image, image.width, image.height, name !== "map");
    image.close();
  }

  private texture(source: TexImageSource | Uint8Array<ArrayBuffer>, w: number, h: number, mips = true) {
    const gl = this.gl;
    const t = gl.createTexture()!;
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, t);
    gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
    if (source instanceof Uint8Array) gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, w, h, 0, gl.RGBA, gl.UNSIGNED_BYTE, source);
    else gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGB8, gl.RGB, gl.UNSIGNED_BYTE, source);
    if (mips) gl.generateMipmap(gl.TEXTURE_2D);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, mips ? gl.LINEAR_MIPMAP_LINEAR : gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    return t;
  }

  /** The letters of the two words in the sky, side by side in one picture, and their places in their words. */
  private lastWord() {
    const px = 620;
    const pad = 12;
    const canvas = document.createElement("canvas");
    const g = canvas.getContext("2d", { willReadFrequently: true })!;
    const font = `300 ${px}px ${this.o.family}`;
    g.font = font;
    const cap = g.measureText("L").actualBoundingBoxAscent;
    const words = [this.o.word, this.o.last];
    const box = [...new Set(words.join(""))].map((l) => {
      const m = g.measureText(l);
      return { l, left: m.actualBoundingBoxLeft, w: m.actualBoundingBoxLeft + m.actualBoundingBoxRight, up: m.actualBoundingBoxAscent, down: m.actualBoundingBoxDescent, x: 0 };
    });
    const up = Math.ceil(Math.max(...box.map((b) => b.up))) + pad;
    const down = Math.ceil(Math.max(...box.map((b) => b.down))) + pad;
    canvas.width = Math.ceil(box.reduce((n, b) => n + b.w + 2 * pad, 0));
    canvas.height = up + down;
    g.font = font;
    g.fillStyle = "#fff";
    let x = 0;
    for (const b of box) {
      g.fillText(b.l, x + pad + b.left, up);
      b.x = x;
      x += b.w + 2 * pad;
    }
    const L = this.letters;
    L.rise = up / cap;
    let n = 0;
    for (const word of words) {
      const width = g.measureText(word).width / cap;
      [...word].forEach((l, i) => {
        const b = box.find((one) => one.l === l)!;
        const w = b.w + 2 * pad;
        L.cells.set([b.x / canvas.width, 0, w / canvas.width, 1], n * 4);
        L.size[n] = [w / cap, (up + down) / cap];
        // Where it begins, as the typeface spaces and kerns the whole word.
        L.at[n] = (g.measureText(word.slice(0, i + 1)).width - g.measureText(l).width - b.left - pad) / cap;
        L.width[n++] = width;
      });
    }
    L.wide = Math.max(...L.width);
    const { data } = g.getImageData(0, 0, canvas.width, canvas.height);
    const ink = new Uint8Array(new ArrayBuffer(data.length));
    for (let i = 0; i < data.length; i += 4) ink[i] = data[i + 3];
    this.textures.letters = this.texture(ink, canvas.width, canvas.height);
  }

  private geometry(bin: ArrayBuffer) {
    const gl = this.gl;
    const { solid, glass, edges, line, datums } = this.meta;
    const vao = (fill: () => void) => {
      const v = gl.createVertexArray()!;
      gl.bindVertexArray(v);
      fill();
      gl.bindVertexArray(null);
      return v;
    };
    const buffer = (data: ArrayBufferView<ArrayBuffer>, at: number, size: number, type: number, normal = false) => {
      gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
      gl.bufferData(gl.ARRAY_BUFFER, data, gl.STATIC_DRAW);
      gl.enableVertexAttribArray(at);
      gl.vertexAttribPointer(at, size, type, normal, 0, 0);
    };
    const index = (o: number, n: number) => {
      gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, gl.createBuffer());
      gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, new Uint16Array(bin, o, n), gl.STATIC_DRAW);
    };
    this.vaos.solid = vao(() => {
      buffer(new Int16Array(bin, solid.pos, solid.n * 4), 0, 4, gl.SHORT);
      buffer(new Uint16Array(bin, solid.uv, solid.n * 2), 1, 2, gl.UNSIGNED_SHORT, true);
      index(solid.idx, solid.ni);
    });
    // (Three shorts to a corner: spread to four, as graphics chips like them.)
    const from = new Int16Array(bin, glass.pos, glass.n * 3);
    const four = new Int16Array(glass.n * 4);
    for (let i = 0; i < glass.n; i++) four.set(from.subarray(i * 3, i * 3 + 3), i * 4);
    this.vaos.glass = vao(() => {
      gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
      gl.bufferData(gl.ARRAY_BUFFER, four, gl.STATIC_DRAW);
      gl.enableVertexAttribArray(0);
      gl.vertexAttribPointer(0, 3, gl.SHORT, false, 8, 0);
      index(glass.idx, glass.ni);
    });
    this.vaos.edge = vao(() => {
      buffer(new Int16Array(bin, edges.pos, edges.n * 4), 0, 4, gl.SHORT);
      buffer(new Uint8Array(bin, edges.draw, edges.n * 4), 2, 4, gl.UNSIGNED_BYTE, true);
    });
    // The line as drawn: from the word (a hairline), then along the wall, riding on its top once it stands.
    const strip: number[] = [];
    const run = (a: number, b: number, top: number, self: number) => {
      const n = Math.max(1, Math.ceil((b - a) / 0.6));
      for (let i = 0; i < n; i++) {
        const p = mix(a, b, i / n);
        const q = mix(a, b, (i + 1) / n);
        for (const [x, side] of [[p, -1], [q, -1], [p, 1], [p, 1], [q, -1], [q, 1]]) strip.push(x, side, top, self);
      }
    };
    run(this.lineStart, line.x0, 0, 0);
    run(line.x0, line.spine[0], datums.gardenWall, 1);
    run(line.spine[0], line.spine[1], datums.wallTop, 1);
    run(line.spine[1], line.x1, datums.gardenWall, 1);
    this.strokeCount = strip.length / 4;
    this.vaos.stroke = vao(() => buffer(new Float32Array(strip), 0, 4, gl.FLOAT));
    this.vaos.sheet = vao(() => buffer(new Float32Array([-420, -420, 480, -420, -420, 480, -420, 480, 480, -420, 480, 480]), 0, 2, gl.FLOAT));
    this.vaos.full = vao(() => buffer(new Float32Array([-1, -1, 3, -1, -1, 3]), 0, 2, gl.FLOAT));
  }

  /* ---- The camera ---- */
  /** The camera's resting places for this screen. */
  layout() {
    const { canvas } = this;
    const dpr = Math.min(window.devicePixelRatio || 1, 1.75);
    this.full = [Math.max(1, Math.round(canvas.clientWidth * dpr)), Math.max(1, Math.round(canvas.clientHeight * dpr))];
    this.grain(1);
    if (!this.meta) return;
    const a = this.w / this.h;
    const tall = a <= 0.9;
    if (this.o.size === "p" && a > 0.66) void this.widen();
    this.end = ending(a, this.meta.photo.window as Tangents, this.letters.wide);
    const seen = (width: number, height: number) => Math.log(Math.max(height / 2, width / 2 / a));
    const lens = (fov: number) => Math.log(Math.tan((fov * DEG) / 2));
    const plain = (t: Vec3, az: number, el: number, fov: number, width: number, height: number): Shot => ({ t, az, el, tan: lens(fov), half: seen(width, height), kx: 0, ky: 0 });
    // The first view: the film's own camera, through this screen's window.
    const { location: at, bearing, tilt, fov } = this.meta.first;
    const eye: Vec3 = [at[0], at[2], -at[1]];
    const { f, r, u } = basis(bearing, tilt);
    const tf = Math.tan((fov * DEG) / 2);
    const win = filmWindow(0, a);
    const tan = tf * win.h;
    const cx = (win.cx - 0.5) * 2 * tf * FILM_ASPECT;
    const cy = (0.5 - win.cy) * 2 * tf;
    const d = dot([25 - eye[0], 3 - eye[1], 13 - eye[2]], f);
    const t = [0, 1, 2].map((i) => eye[i] + d * (f[i] + cx * r[i] + cy * u[i])) as Vec3;
    // The house as a drawing, whole and in the middle; yet so near that the word on the sheet (it ends at 1.05) is left
    // behind. A long lens: it keeps the far word out without pushing the house aside.
    const near = Math.max(11.8, 19 / a);
    const site: Shot = { t: [Math.max(25.4, near * a * 1.136 - 0.4), 3.1, 14], az: 8, el: 24, tan: lens(16), half: Math.log(near), kx: 0, ky: 0 };
    this.shots = [
      tall ? plain([-3.6, 0, -1.2], 0, 90, 1, 13.6, 13) : plain([1.6, 0, -1.6], 0, 90, 1, 30, 15),
      tall ? plain([14.4, 0, 18], 0, 90, 1, 54, 62) : plain([14.8, 0, 11], 0, 90, 1, 55, 38),
      // Laid down flat, the word still on it.
      tall ? plain([14.4, 0, 16], 5, 36, 24, 62, 52) : plain([15.5, 0, 11], 5, 33, 24, 62, 31),
      tall ? plain([25.4, 4.2, 21], 8, 25, 25, 27, 40) : site,
      { t, az: bearing, el: tilt, tan: Math.log(tan), half: Math.log(d * tan), kx: cx / tan, ky: cy / tan },
    ];
    this.invalidate();
  }

  /** How fine the canvas is: a share of the screen's own points. */
  private grain(k: number) {
    const { canvas } = this;
    this.w = Math.max(1, Math.round(this.full[0] * k));
    this.h = Math.max(1, Math.round(this.full[1] * k));
    if (canvas.width === this.w && canvas.height === this.h) return;
    canvas.width = this.w;
    canvas.height = this.h;
  }

  /** On the way down the picture must be new at every refresh. Is it late too often, it becomes a little less fine. */
  private keepUp(moving: boolean) {
    const now = Number(document.timeline.currentTime ?? 0); // the refresh this picture is for
    const gap = now - this.beat.at;
    this.beat.at = now;
    if (!moving) this.walk?.settled();
    if (!moving || gap > 250) return void (this.beat.n = this.beat.late = 0);
    this.beat.n++;
    if (gap > 24) this.beat.late++;
    if (this.beat.n < 20) return;
    if (this.beat.late > 6) this.walk!.ease();
    this.beat.n = this.beat.late = 0;
  }

  private drawingEye(): Eye {
    const n = this.shots.length - 1;
    const s = clamp(this.state.shot, 0, n);
    const i = Math.min(n - 1, Math.floor(s));
    const k = s - i;
    const A = this.shots[i];
    const B = this.shots[i + 1];
    const to = (x: number, y: number) => mix(x, y, k);
    const az = to(A.az, B.az);
    const el = to(A.el, B.el);
    const tan = Math.exp(to(A.tan, B.tan));
    const half = Math.exp(to(A.half, B.half));
    const kx = to(A.kx, B.kx);
    const ky = to(A.ky, B.ky);
    const { f, r, u } = basis(az, el);
    const d = half / tan;
    const at = [0, 1, 2].map((j) => to(A.t[j], B.t[j]) - d * (f[j] + kx * tan * r[j] + ky * tan * u[j])) as Vec3;
    const wide = tan * (this.w / this.h);
    return { at, az, el, l: kx * tan - wide, r: kx * tan + wide, b: ky * tan - tan, t: ky * tan + tan, d, px: (2 * half) / this.h };
  }

  private project(e: Eye): Mat4 {
    const { f, r, u } = basis(e.az, e.el);
    const near = Math.max(0.4, e.d - 190);
    const far = e.d + 330;
    const X = 2 / (e.r - e.l);
    const Y = 2 / (e.t - e.b);
    const sx = (e.r + e.l) / (e.r - e.l);
    const sy = (e.t + e.b) / (e.t - e.b);
    const z = (far + near) / (far - near);
    const zz = (-2 * far * near) / (far - near);
    const row = (v: Vec3) => [v[0], v[1], v[2], -dot(v, e.at)];
    const [R, U, F] = [row(r), row(u), row(f)];
    const m = new Float32Array(16);
    for (let c = 0; c < 4; c++) {
      m[c * 4] = X * R[c] - sx * F[c];
      m[c * 4 + 1] = Y * U[c] - sy * F[c];
      m[c * 4 + 2] = z * F[c] + (c === 3 ? zz : 0);
      m[c * 4 + 3] = F[c];
    }
    return m;
  }

  /** The part of the photograph on screen now (it may reach above it, into the sky). */
  photoWindow(back = this.state.back): Window {
    const a = this.w / this.h;
    const photo = this.meta.photo.window as Tangents;
    return between(toPhoto(filmWindow(FILM_LAST, a), this.meta.last as Tangents, photo), this.end.win, clamp(back));
  }

  /** The stretch of the line that the frame shows as the story opens (metres east). */
  opening() {
    const s = this.shots[0];
    const half = Math.exp(s.half) * (this.w / this.h);
    return { from: s.t[0] - half, to: s.t[0] + half };
  }

  /* ---- Drawing ---- */
  invalidate() {
    if (!this.frame && !this.dead) this.frame = requestAnimationFrame(() => this.draw());
  }
  /** Draws at once what has changed. (Called when the story has moved, in the same refresh: left to the next one, the
   * picture would be new only every second time.) */
  paint() {
    if (!this.frame) return;
    cancelAnimationFrame(this.frame);
    this.draw();
  }

  private use(x: Program) {
    this.gl.useProgram(x.p);
    return x.u;
  }
  private bind(unit: number, t: WebGLTexture | undefined, at: WebGLUniformLocation | null) {
    if (!t || !at) return;
    const gl = this.gl;
    gl.activeTexture(gl.TEXTURE0 + unit);
    gl.bindTexture(gl.TEXTURE_2D, t);
    gl.uniform1i(at, unit);
  }

  private stand(u: Program["u"], vp: Mat4, whole: boolean) {
    const gl = this.gl;
    const s = this.state;
    const { q, datums } = this.meta;
    gl.uniformMatrix4fv(u.uVP, false, vp);
    gl.uniform1f(u.uQ, q);
    gl.uniform4f(u.uRise, whole ? 1 : s.floor, whole ? 1 : s.storey1, whole ? 1 : s.storey2, 0);
    gl.uniform2f(u.uWave, whole ? 1e4 : s.wall, WAVE);
    gl.uniform3f(u.uLevels, datums.floor, datums.slab1Top, 0);
    gl.uniform1f(u.uGarden, whole ? 1 : s.garden);
    gl.uniform1f(u.uLight, whole ? 1e4 : s.light);
  }

  private mapping(at: WebGLUniformLocation | null, w: Window) {
    this.gl.uniform4f(at, w.cx, 1 - w.cy, w.w, w.h); // y up, as the pictures stand
  }

  private draw() {
    this.frame = 0;
    const { gl, state: s, textures: T } = this;
    if (this.dead || !this.meta || !this.shots.length) return;
    // (Where the camera hardly moves yet, at both ends, it is as sharp as the pictures it leaves and comes to.)
    const moving = s.way > 1.2 && s.way < FILM_LAST - 1.2 && !!this.walk?.open;
    this.keepUp(moving);
    this.grain(moving ? this.walk!.fine(...this.full) : 1);
    gl.viewport(0, 0, this.w, this.h);
    gl.clearColor(249 / 255, 245 / 255, 239 / 255, 1);
    gl.colorMask(true, true, true, true);
    gl.depthMask(true);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    const aspect = this.w / this.h;
    if (s.way <= 0) {
      if (s.matter < 1 || !this.have.first) this.drawModel();
      if (s.matter > 0 && this.have.first) {
        const front = s.matter * MATTER_TO;
        this.drawPicture(T.first, filmWindow(0, aspect), [0, 1], front, false);
        const y = ((front - 0.03 - STAND) / RISE) * TOP;
        if (y > 0.05 && y < TOP - 0.05) this.drawLevel(y);
      }
    } else {
      if (s.way >= FILM_LAST && T.dusk) this.drawPhoto(1);
      else if (this.walk?.open) this.walk.draw(s.way, this.w, this.h);
      else {
        const win = filmWindow(0, aspect);
        this.drawPicture(T.first, win, [0, 1], 2, win.h > 1);
        if (T.dusk) this.drawPhoto(clamp(s.way / FILM_LAST));
      }
    }
    this.onDraw();
  }

  private drawModel() {
    const { gl, state: s, textures: T, meta } = this;
    const eye = this.drawingEye();
    const vp = this.project(eye);
    // The sheet, with the word on it.
    gl.disable(gl.BLEND);
    gl.disable(gl.CULL_FACE);
    gl.enable(gl.DEPTH_TEST);
    gl.depthFunc(gl.LEQUAL);
    gl.depthMask(false);
    let u = this.use(this.programs.sheet);
    gl.uniformMatrix4fv(u.uVP, false, vp);
    gl.uniform1f(u.uLight, s.light);
    gl.uniform3f(u.uLitPage, ...meta.lightmap.paperLit);
    const [px0, px1, py0, py1] = meta.lightmap.paper;
    gl.uniform4f(u.uPaperRect, px0, -py1, px1, -py0);
    gl.uniform4f(u.uTypeRect, ...this.typeRect);
    gl.uniform4f(u.uInk, Math.min(this.intro.word, 1e5), WORD_SOFT, this.inkDepth, s.word);
    const span = this.opening();
    gl.uniform3f(u.uGuide, span.from + Math.min(1, this.intro.guide) * (span.to - span.from + 0.4), this.intro.guideInk, eye.px);
    this.bind(0, T.paper, u.uPaper);
    this.bind(1, T.type, u.uType);
    gl.bindVertexArray(this.vaos.sheet);
    gl.drawArrays(gl.TRIANGLES, 0, 6);
    gl.depthMask(true);

    // The model: its surfaces are the page itself until the light has passed.
    const standing = s.wall > meta.line.x0 || s.floor > 0 || s.garden > 0;
    if (standing) {
      gl.enable(gl.POLYGON_OFFSET_FILL);
      gl.polygonOffset(1, 1);
      u = this.use(this.programs.solid);
      this.stand(u, vp, false);
      gl.uniform1f(u.uScale, meta.lightmap.scale);
      gl.uniform1f(u.uLine, -9);
      this.bind(0, T.map, u.uMap);
      gl.bindVertexArray(this.vaos.solid);
      gl.drawElements(gl.TRIANGLES, meta.solid.ni, gl.UNSIGNED_SHORT, 0);
      gl.disable(gl.POLYGON_OFFSET_FILL);
    }
    gl.enable(gl.BLEND);
    gl.depthMask(false);
    if (standing && s.light > meta.line.x0) {
      u = this.use(this.programs.glass);
      this.stand(u, vp, false);
      gl.enable(gl.CULL_FACE);
      gl.blendFunc(gl.ZERO, gl.SRC_COLOR);
      gl.bindVertexArray(this.vaos.glass);
      gl.drawElements(gl.TRIANGLES, meta.glass.ni, gl.UNSIGNED_SHORT, 0);
      gl.disable(gl.CULL_FACE);
      gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    }
    // The line, then the drawing's edges.
    if (s.light < LIGHT_TO) {
      u = this.use(this.programs.stroke);
      this.stand(u, vp, false);
      gl.uniform2f(u.uStroke, s.swell, 1.6 * eye.px);
      gl.uniform1f(u.uPen, Math.min(s.pen, this.intro.pen, 1e5));
      gl.bindVertexArray(this.vaos.stroke);
      gl.drawArrays(gl.TRIANGLES, 0, this.strokeCount);
    }
    if (s.outline > 0 || s.floorPlan > 0) {
      // (They step back as the model takes the first picture's place, which has none.)
      u = this.edges(vp, false);
      gl.uniform4f(u.uPlan, s.outline, s.floorPlan, s.housePlan, s.gardenPlan);
      gl.drawArrays(gl.LINES, 0, meta.edges.n);
    }
    gl.depthMask(true);
    gl.disable(gl.BLEND);
  }

  private edges(vp: Mat4, whole: boolean) {
    const u = this.use(this.programs.edge);
    this.stand(u, vp, whole);
    this.gl.bindVertexArray(this.vaos.edge);
    return u;
  }

  /** The line the materials climb by: a level ring of gold round the house. */
  private drawLevel(y: number) {
    const { gl, meta } = this;
    const vp = this.project(this.drawingEye());
    gl.clear(gl.DEPTH_BUFFER_BIT);
    gl.enable(gl.DEPTH_TEST);
    gl.enable(gl.BLEND);
    const u = this.use(this.programs.solid);
    this.stand(u, vp, true);
    gl.uniform1f(u.uScale, 1);
    gl.bindVertexArray(this.vaos.solid);
    gl.colorMask(false, false, false, false);
    gl.uniform1f(u.uLine, -9);
    gl.drawElements(gl.TRIANGLES, meta.solid.ni, gl.UNSIGNED_SHORT, 0);
    gl.colorMask(true, true, true, true);
    gl.depthMask(false);
    gl.uniform1f(u.uLine, y);
    gl.drawElements(gl.TRIANGLES, meta.solid.ni, gl.UNSIGNED_SHORT, 0);
    gl.depthMask(true);
    gl.disable(gl.BLEND);
  }

  private drawPicture(t: WebGLTexture | undefined, win: Window, rect: number[], front: number, soft: boolean) {
    if (!t) return;
    const { gl, textures: T } = this;
    gl.disable(gl.DEPTH_TEST);
    gl.enable(gl.BLEND);
    const u = this.use(this.programs.film);
    this.mapping(u.uMapping, win);
    gl.uniform2f(u.uRect, rect[0], rect[1]);
    gl.uniform1f(u.uFront, front);
    gl.uniform1f(u.uSoft, soft ? 1 : 0);
    this.bind(0, t, u.uPic);
    this.bind(1, T.order ?? t, u.uOrder);
    gl.bindVertexArray(this.vaos.full);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    gl.disable(gl.BLEND);
  }

  private drawPhoto(show: number) {
    const { gl, state: s, textures: T, letters: L, end } = this;
    gl.disable(gl.DEPTH_TEST);
    gl.enable(gl.BLEND);
    const ready = this.have.photo;
    const u = this.use(this.programs.photo);
    this.mapping(u.uMapping, this.photoWindow(ready ? s.back : 0));
    const [x0, x1] = this.duskCut;
    gl.uniform2f(u.uRect, x0, x1);
    const [left, right, foot, head] = this.meta.photo.window;
    gl.uniform4f(u.uTall, foot, head, SKY[0], SKY[1]);
    gl.uniform1f(u.uEvening, s.evening);
    gl.uniform1f(u.uShow, show);
    // Each letter's place on the photograph: from behind the house (or, the first, from behind the trees) up to its word's line.
    const pa = (right - left) / (head - foot);
    const at = new Float32Array(LETTERS * 4);
    L.at.forEach((x, i) => {
      if (s.ink[i] <= 0 || s.rise[i] <= 0) return void at.set([9, 9, 1, 1], i * 4);
      const sunk = (1 - s.rise[i]) * (i === 0 ? 0.5 : 0.3);
      at.set([end.x + ((x + s.run[i] - end.hold * L.width[i]) * end.cap) / pa, end.base - L.rise * end.cap + sunk, (L.size[i][0] * end.cap) / pa, L.size[i][1] * end.cap], i * 4);
    });
    gl.uniform1fv(u.uInks, s.ink);
    gl.uniform4fv(u.uAt, at);
    gl.uniform4fv(u.uCell, L.cells);
    this.bind(0, T.dusk, u.uDusk);
    this.bind(1, T.mask ?? T.dusk, u.uMask);
    this.bind(2, T.sky ?? T.dusk, u.uSky);
    this.bind(3, T.letters, u.uType);
    gl.bindVertexArray(this.vaos.full);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    gl.disable(gl.BLEND);
  }

  /** Far away: after a while the way down leaves the graphics chip's memory. Near again: it comes back. */
  rest() {
    window.clearTimeout(this.asleep);
    this.asleep = window.setTimeout(() => this.walk?.let(), 45_000);
  }
  wake() {
    window.clearTimeout(this.asleep);
    void this.walk?.prepare();
  }

  destroy() {
    this.dead = true;
    cancelAnimationFrame(this.frame);
    this.abort.abort();
    window.clearTimeout(this.asleep);
    this.walk?.dispose();
    this.gl.getExtension("WEBGL_lose_context")?.loseContext();
  }
}
