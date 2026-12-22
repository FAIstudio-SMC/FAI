/*
 * The room, drawn live. One photograph, cut into surfaces beforehand (scripts/interiors/bake-room.mjs);
 * a single fragment shader lays new colour on each surface under the light the photograph already has.
 *
 * Every surface changes the way it is really made: paint goes on in roller widths and dries, leather
 * takes dye from the point it is touched, a rug is rewoven row by row, and lamplight comes up slowly
 * while the day goes out of the room. Nothing is drawn while nothing changes.
 */
import type { Colour, Light, Part } from "./room-content";

type Vec3 = [number, number, number];
export type Surface = Part | "light" | null;

const DIR = "/lab/interiors/as-you-say";
/** Photograph pixels: the crops' rectangles (x, y, width, height). */
const PLATES = {
  wide: { rect: [-2104, 400, 3896, 1600] },
  tall: { rect: [0, 400, 1792, 2000] },
} as const;
type PlateName = keyof typeof PLATES;

const DURATION: Record<Part | "light", number> = { wall: 1.75, sofa: 1.25, rug: 1.5, table: 1.3, light: 1.7 };

const linear = (hex: string): Vec3 =>
  [1, 3, 5].map((i) => {
    const v = parseInt(hex.slice(i, i + 2), 16) / 255;
    return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
  }) as Vec3;

const VERT = `attribute vec2 p; void main(){ gl_Position = vec4(p, 0., 1.); }`;
const FRAG = `
precision highp float;
uniform sampler2D tRoom, tMask, tRug, tWall;
uniform vec2 uRes;
uniform vec3 uView;            // photograph point at the canvas's top left; photograph px per canvas px
uniform vec4 uRect;
uniform vec3 uWallA, uWallB, uSofaA, uSofaB, uRugA[3], uRugB[3];
uniform vec3 uTableA, uTableB;
uniform vec3 uWallP, uSofaP, uRugP, uTableP;  // progress; where it starts (photograph px)
uniform float uNight, uShow;

const vec3 PAINT = vec3(.560, .486, .398);   // the wall as photographed, in the light that falls where the words stand
const vec3 LEATHER = vec3(.50, .135, .022);
const vec3 RUST = vec3(.21, .058, .027), OCHRE = vec3(.36, .17, .035), CREAM = vec3(.5, .39, .25);
const vec3 STONE = vec3(.630, .501, .391);
const vec3 LUM = vec3(.2126, .7152, .0722);

vec3 dec(vec3 c){ return mix(c / 12.92, pow((c + .055) / 1.055, vec3(2.4)), step(.04045, c)); }
vec3 enc(vec3 c){ c = clamp(c, 0., 1.); return mix(c * 12.92, 1.055 * pow(c, vec3(1. / 2.4)) - .055, step(.0031308, c)); }
float hash(vec2 p){ p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
float noise(vec2 p){ vec2 i = floor(p), f = fract(p); f = f * f * (3. - 2. * f);
  return mix(mix(hash(i), hash(i + vec2(1, 0)), f.x), mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), f.x), f.y); }

/* Paint: x = laid (0…1), y = still wet (1…0). Strokes one roller wide, up and down by turns, outwards
   from where the wall was touched. */
vec2 rolled(vec2 p){
  if (uWallP.x >= 1.) return vec2(1., 0.);
  if (uWallP.x <= 0.) return vec2(0.);
  const float W = 168.;
  float lane = (p.x - uWallP.y) / W + .5;
  lane += (noise(vec2(p.y / 260., floor(lane))) - .5) * .07;
  float i = floor(lane), n = abs(i);
  float last = max(abs((uView.x - uWallP.y) / W), abs((uView.x + uRes.x * uView.z - uWallP.y) / W)) + 1.;
  float t = uWallP.x * (last * .5 + 3.4) - n * .5;       // this stroke's own clock
  float top = max(uView.y, 300.), foot = 1558.;
  float y = (p.y - top) / (foot - top);
  if (mod(i, 2.) < .5) y = 1. - y;
  float rag = (noise(vec2(p.x / 7., i * 9.)) - .5) * .05 + (noise(p / vec2(4., 26.)) - .5) * .06;
  float d = t - (y + rag) * 1.05;
  float laid = smoothstep(0., .035, d);
  return vec2(laid, laid * exp(-max(d, 0.) * 1.15));
}
float dyed(vec2 p){
  if (uSofaP.x >= 1.) return 1.;
  if (uSofaP.x <= 0.) return 0.;
  float d = distance(p, uSofaP.yz) / 1500.;
  d += (noise(p / 70.) - .5) * .085 + (noise(p / 19.) - .5) * .035;
  return smoothstep(0., .12, uSofaP.x * 1.25 - d - .02);
}
float woven(vec2 p){
  if (uRugP.x >= 1.) return 1.;
  if (uRugP.x <= 0.) return 0.;
  float z = (1. / (p.y - 818.) - 1. / 2400.) / (1. / 891. - 1. / 2400.);   // 1 at the far edge, 0 near
  float X = (p.x - 950.) / (p.y - 818.);
  float weft = noise(vec2(X * 60., floor(z * 90.))) * .1;
  return smoothstep(0., .012, uRugP.x * 1.14 - (1. - z) - weft);
}

float veined(vec2 p){
  if (uTableP.x >= 1.) return 1.;
  if (uTableP.x <= 0.) return 0.;
  // Stone: along its own beds, outwards from the touch.
  float bed = noise(vec2(p.x / 520. + 3., p.y / 7.)) * .5 + noise(vec2(p.x / 130., p.y / 3.)) * .12;
  return smoothstep(0., .07, uTableP.x * 1.75 - abs(p.x - uTableP.y) / 900. - bed);
}

/* The two lamps: how much of their light reaches a point of the picture. */
float dome(vec2 p){
  vec2 v = p - vec2(699., 800.);
  float r = length(v);
  float down = smoothstep(.06, .62, v.y / max(r, 1.));
  return down / (1. + pow(r / 560., 2.)) * smoothstep(822., 850., p.y) ;
}
float table(vec2 p){
  vec2 v = p - vec2(1159., 965.);
  float r = length(v);
  float up = abs(v.y) / max(r, 1.);
  return (.3 + .9 * smoothstep(.25, .85, up)) / (1. + pow(r / 235., 2.));
}

void main(){
  vec2 q = vec2(gl_FragCoord.x, uRes.y - gl_FragCoord.y);
  vec2 p = uView.xy + q * uView.z;
  vec2 uv = (p - uRect.xy) / uRect.zw;
  vec2 cuv = clamp(uv, vec2(.0004), vec2(.9996));
  vec3 photo = dec(texture2D(tRoom, cuv).rgb);
  vec3 mask = texture2D(tMask, cuv).rgb;
  float stone = mask.b * step(1300., p.y);
  mask.b *= step(p.y, 1300.);
  vec3 rug = texture2D(tRug, cuv).rgb;
  vec3 bare = dec(texture2D(tWall, cuv).rgb);
  vec3 lit = bare / PAINT;                                // the day's light on the wall, and roughly on all in front of it
  vec3 col = photo;

  vec2 roll = rolled(p);
  vec3 paint = mix(uWallA, uWallB, roll.x);
  float dye = dyed(p);
  float weave = woven(p);

  // Leather: what it is dyed, and the light it throws back, taken apart and put together again.
  float sheen = max(0., (photo.b - photo.r * .045) / .955);
  float body = max(0., photo.r - sheen) / LEATHER.r;
  vec3 dyeC = mix(uSofaA, uSofaB, dye);
  float pale = dot(dyeC, LUM);
  vec3 leather = dyeC * pow(body, mix(1.05, .74, smoothstep(.05, .7, pale))) * 1.02 + sheen * mix(.62, .9, pale);

  // Rug: each woven field keeps its pile and its shadows.
  vec3 w1 = vec3(.46, .42, .12);
  vec3 pile = vec3(dot(photo / RUST, w1) * .66, dot(photo / OCHRE, w1) * .72, dot(photo / CREAM, w1) * .76);
  pile = pile / (1. + max(vec3(0.), pile - .8) * .55);
  vec3 wool = mix(uRugA[0], uRugB[0], weave) * pile.r * rug.r
            + mix(uRugA[1], uRugB[1], weave) * pile.g * rug.g
            + mix(uRugA[2], uRugB[2], weave) * pile.b * rug.b;
  float onRug = clamp(rug.r + rug.g + rug.b, 0., 1.);

  // Stone: its beds and pores stay; a dark stone shows its polish.
  vec3 stoneC = mix(uTableA, uTableB, veined(p));
  vec3 bed = photo / STONE;
  float bedL = dot(bed, LUM);
  float deep = 1. - smoothstep(.08, .5, dot(stoneC, LUM));
  // Veins, laid on the table's own plane: pale threads in a dark stone, hardly there in a light one.
  vec2 on = vec2((p.x - 950.) / (p.y - 818.) * 2.1, 1900. / (p.y - 818.));
  float drift = noise(on * vec2(1.6, 2.4)) * 1.5 + noise(on * vec2(5., 7.)) * .4;
  float a = abs(noise(vec2(on.x * 1.3 + on.y * 1.9 + drift, on.y * .9 - on.x * .5) * 1.7) - .5);
  float b = abs(noise(vec2(on.x * 3.1 - on.y * 1.2 + drift * 1.4, on.y * 2.2) * 1.9 + 7.) - .5);
  float vein = smoothstep(.035, 0., a) * (.45 + .55 * noise(on * 6.)) + smoothstep(.022, 0., b) * .4 * noise(on * 4. + 3.);
  float hue = max(max(stoneC.r, stoneC.g), stoneC.b) - min(min(stoneC.r, stoneC.g), stoneC.b);
  float veins = smoothstep(.02, .14, hue + deep * .1) * mix(.10, .20, deep);
  vec3 slab = stoneC * mix(vec3(bedL), bed, .35) * mix(1., .86, deep) * (1. + deep * .6 * (bedL - 1.)) + deep * .012 * bedL;
  slab = mix(slab, mix(stoneC, vec3(.78, .72, .62), .6) * bedL, vein * veins * 1.9);

  // The wall's light and shade, with most of the colour the old paint gave its shadows taken out.
  vec3 shadeP = photo / PAINT, shadeB = bare / PAINT;
  shadeP = mix(vec3(dot(shadeP, LUM)), shadeP, .16);
  shadeB = mix(vec3(dot(shadeB, LUM)), shadeB, .16);

  float under = step(1488., p.y) * step(1535., p.x);   // the strip of wall in the cabinet's shadow

  // Day.
  vec3 tone = mix(vec3(1.), clamp(paint / PAINT, 0., 1.3), .13);   // the walls colour everything a little
  vec3 day = photo * (1. - onRug) + wool;
  day = mix(day, leather, mask.g);
  day = mix(day, slab, stone) * tone;
  float words = max(smoothstep(620., -400., p.x), smoothstep(560., 380., p.y));   // the wall behind the words
  float light_ = smoothstep(.18, .62, dot(paint, LUM));
  vec3 wallDay = shadeP * paint;
  wallDay *= 1. + .34 * words * smoothstep(.24, .4, dot(paint, LUM)) * smoothstep(.52, .3, dot(bare, LUM));   // pale paint lifts its own shadow
  wallDay = wallDay / (1. + max(vec3(0.), wallDay - .62) * .42);
  // Along an edge the photograph is part wall, part thing: take the old wall out and put the new one in,
  // never darker than either would be.
  vec3 least = day * min(vec3(1.), paint / PAINT) * .9;
  float solid = smoothstep(.86, 1., mask.r);
  day = mix(max(day + mask.r * mix(shadeB * paint - bare, photo * (paint / PAINT - 1.), under), mix(day, least, mask.r)), wallDay, solid);

  // Night: the day's light sinks to a glow, the lamps take over.
  float e1 = dome(p), e2 = table(p);
  float pool = exp(-pow((p.x - 730.) / 760., 2.) - pow((p.y - 1890.) / 330., 2.)) * smoothstep(1700., 1800., p.y);
  float front = smoothstep(1240., 1300., p.y) * (1. - mask.r);  // what stands nearer to us, under the dome
  float lamp = e1 * mix(1.15, 1.75, front) + e2 * 1.25 + pool * .75;
  vec3 warm = vec3(1.13, .81, .50);
  float flat_ = max(dot(lit, LUM), .3);
  vec3 skin = day / mix(flat_, 1., .25);
  vec3 dusk = day * vec3(.205, .19, .195) + skin * vec3(.022, .021, .026);
  // The lamps do not carry as far as the words: the wall behind them stays dim, whatever its colour.
  float held = 1. - mask.r * words * mix(.12, .58, light_);
  vec3 night = (dusk + skin * warm * lamp) * held;
  float glow = mask.b;
  night = mix(night, vec3(1.25, .92, .56) * (.62 + .55 * dot(photo, LUM)), glow);
  night += vec3(1., .66, .32) * (exp(-length((p - vec2(1159., 965.)) / vec2(1., .9)) / 150.) * .13 + exp(-length((p - vec2(699., 830.)) / vec2(1.6, 1.)) / 90.) * .10);
  night = night / (1. + max(vec3(0.), night - .55) * .55);
  col = mix(day, night, uNight);

  // Wet paint is a shade deeper, and shines a little at the roller.
  col *= 1. - mask.r * roll.y * .16;
  col += mask.r * roll.y * roll.y * .02;

  col = enc(col) + (hash(q + fract(uNight)) - .5) / 255.;
  gl_FragColor = vec4(col * uShow, uShow);
}`;

interface Change {
  t: number;
  from: Colour;
  to: Colour;
  at: [number, number];
}

export class RoomStage {
  private gl: WebGLRenderingContext;
  private prog: WebGLProgram;
  private parallel: { COMPLETION_STATUS_KHR: number } | null;
  private u: Record<string, WebGLUniformLocation | null> = {};
  private tex: WebGLTexture[] = [];
  private plate: PlateName | null = null;
  private wanted: PlateName = "wide";
  private view: Vec3 = [0, 0, 1];
  private dpr = 1;
  private raf = 0;
  private last = 0;
  private parts: Record<Part, Change>;
  private night = { v: 0, from: 0, to: 0, t: 1 };
  private show = 0;
  private hit: { w: number; h: number; mask: Uint8ClampedArray; rug: Uint8ClampedArray } | null = null;
  private dead = false;
  private built = false;
  ready = false;
  onReady: (() => void) | null = null;

  constructor(
    private canvas: HTMLCanvasElement,
    start: Record<Part, Colour> & { light: Light },
    private still: boolean,
  ) {
    const gl = canvas.getContext("webgl", { alpha: true, antialias: false, powerPreference: "high-performance" });
    if (!gl) throw new Error("no webgl");
    this.gl = gl;
    const compile = (type: number, src: string) => {
      const s = gl.createShader(type)!;
      gl.shaderSource(s, src);
      gl.compileShader(s);
      return s;
    };
    const prog = gl.createProgram()!;
    gl.attachShader(prog, compile(gl.VERTEX_SHADER, VERT));
    gl.attachShader(prog, compile(gl.FRAGMENT_SHADER, FRAG));
    gl.linkProgram(prog);
    this.prog = prog;
    this.parallel = gl.getExtension("KHR_parallel_shader_compile") as { COMPLETION_STATUS_KHR: number } | null;
    const part = (c: Colour): Change => ({ t: 1, from: c, to: c, at: [0, 0] });
    this.parts = { wall: part(start.wall), sofa: part(start.sofa), rug: part(start.rug), table: part(start.table) };
    this.night.v = this.night.from = this.night.to = start.light === "lamplight" ? 1 : 0;
  }

  /** The shader is compiled off the page's own thread; asked for too early, it would hold the scroll up. */
  private async build() {
    const { gl, prog, parallel } = this;
    if (parallel) while (!this.dead && !gl.getProgramParameter(prog, parallel.COMPLETION_STATUS_KHR)) await new Promise((r) => setTimeout(r, 30));
    if (this.built || this.dead) return;
    if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) throw new Error("room shader");
    this.built = true;
    gl.useProgram(prog);
    gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
    const loc = gl.getAttribLocation(prog, "p");
    gl.enableVertexAttribArray(loc);
    gl.vertexAttribPointer(loc, 2, gl.FLOAT, false, 0, 0);
    for (const n of ["tRoom", "tMask", "tRug", "tWall", "uRes", "uView", "uRect", "uWallA", "uWallB", "uSofaA", "uSofaB", "uRugA", "uRugB", "uWallP", "uSofaP", "uRugP", "uTableA", "uTableB", "uTableP", "uNight", "uShow"])
      this.u[n] = gl.getUniformLocation(prog, n);
    ["tRoom", "tMask", "tRug", "tWall"].forEach((n, i) => gl.uniform1i(this.u[n], i));
  }

  /** Lay the picture out: `view` is the photograph point at the top left and the px of it per CSS px. */
  layout(cssW: number, cssH: number, view: Vec3, plate: PlateName) {
    this.dpr = Math.min(window.devicePixelRatio || 1, 1.75);
    const w = Math.round(cssW * this.dpr);
    const h = Math.round(cssH * this.dpr);
    if (this.canvas.width !== w || this.canvas.height !== h) {
      this.canvas.width = w;
      this.canvas.height = h;
      this.gl.viewport(0, 0, w, h);
    }
    this.view = view;
    this.wanted = plate;
    if (this.plate !== plate) void this.load(plate);
    this.wake();
  }

  private async load(plate: PlateName) {
    const base = `${process.env.NEXT_PUBLIC_BASE_PATH ?? ""}${DIR}/${plate}`;
    // Unpacked away from the page's thread, then handed over one a frame: the scroll never waits for them.
    const open = async (n: string, options: ImageBitmapOptions = {}) => {
      const blob = await (await fetch(`${base}-${n}.webp`)).blob();
      return createImageBitmap(blob, { colorSpaceConversion: "none", premultiplyAlpha: "none", ...options });
    };
    const small: ImageBitmapOptions = { resizeWidth: 480, resizeHeight: Math.round((480 * PLATES[plate].rect[3]) / PLATES[plate].rect[2]), resizeQuality: "low" };
    const maps = await Promise.all([open("room"), open("mask"), open("rug"), open("wall"), open("mask", small), open("rug", small)]).catch(() => null);
    await this.build();
    if (!maps || this.dead || this.wanted !== plate) return;
    const gl = this.gl;
    const textures: WebGLTexture[] = [];
    for (let i = 0; i < 4; i++) {
      await new Promise((r) => requestAnimationFrame(r));
      if (this.dead) return;
      const t = gl.createTexture()!;
      textures.push(t);
      gl.activeTexture(gl.TEXTURE0 + i);
      gl.bindTexture(gl.TEXTURE_2D, t);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGB, gl.RGB, gl.UNSIGNED_BYTE, maps[i]);
      for (const [k, v] of [
        [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE],
        [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE],
        [gl.TEXTURE_MIN_FILTER, gl.LINEAR],
        [gl.TEXTURE_MAG_FILTER, gl.LINEAR],
      ])
        gl.texParameteri(gl.TEXTURE_2D, k, v);
    }
    if (this.wanted !== plate) return textures.forEach((t) => gl.deleteTexture(t));
    this.tex.forEach((t) => gl.deleteTexture(t));
    this.tex = textures;
    const [w, h] = [maps[4].width, maps[4].height];
    const x = Object.assign(document.createElement("canvas"), { width: w, height: h }).getContext("2d", { willReadFrequently: true })!;
    const read = (map: ImageBitmap) => {
      x.drawImage(map, 0, 0);
      return x.getImageData(0, 0, w, h).data;
    };
    this.hit = { w, h, mask: read(maps[4]), rug: read(maps[5]) };
    maps.forEach((m) => m.close());
    this.plate = plate;
    if (!this.ready) {
      this.ready = true;
      this.onReady?.();
    }
    this.wake();
  }

  /** How long (ms) until paint laid from photograph x `from` has passed photograph x `x`. */
  reach(x: number, from: number) {
    const n = Math.abs(x - from) / 168;
    const last = Math.max(Math.abs(this.view[0] - from), Math.abs(this.view[0] + (this.canvas.width / this.dpr) * this.view[2] - from)) / 168 + 1;
    return (DURATION.wall * 1000 * (n * 0.5 + 0.5)) / (last * 0.5 + 3.4);
  }

  toPhoto(cssX: number, cssY: number): [number, number] {
    return [this.view[0] + cssX * this.view[2], this.view[1] + cssY * this.view[2]];
  }

  /** What is at a point of the picture (CSS px within the canvas). */
  at(cssX: number, cssY: number): Surface {
    if (!this.hit || !this.plate) return null;
    const [x, y] = this.toPhoto(cssX, cssY);
    // The lamps, generously: the dome and its arc's end, the shade and its base.
    if ((((x - 699) / 165) ** 2 + ((y - 770) / 125) ** 2 < 1) || (x > 1060 && x < 1255 && y > 885 && y < 1215)) return "light";
    const [rx, ry, rw, rh] = PLATES[this.plate].rect;
    const i = Math.min(this.hit.w - 1, Math.max(0, Math.floor(((x - rx) / rw) * this.hit.w)));
    const j = Math.min(this.hit.h - 1, Math.max(0, Math.floor(((y - ry) / rh) * this.hit.h)));
    const k = (j * this.hit.w + i) * 4;
    const [m, r] = [this.hit.mask, this.hit.rug];
    if (m[k + 2] > 120 && y > 1300) return "table";
    if (m[k + 1] > 120) return "sofa";
    if (m[k] > 120) return "wall";
    if (r[k] + r[k + 1] + r[k + 2] > 150) return "rug";
    return null;
  }

  colour(part: Part, to: Colour, at?: [number, number]) {
    const c = this.parts[part];
    const home: Record<Part, [number, number]> = { wall: [this.view[0] + 300 * this.view[2], 900], sofa: [858, 1400], rug: [700, 1900], table: [1120, 1738] };
    this.parts[part] = { t: this.still ? 1 : 0, from: c.to, to, at: at ?? home[part] };
    this.wake();
  }

  light(to: Light) {
    const v = to === "lamplight" ? 1 : 0;
    this.night = { v: this.still ? v : this.night.v, from: this.night.v, to: v, t: this.still ? 1 : 0 };
    this.wake();
  }

  private wake() {
    if (!this.raf && !this.dead) {
      this.last = 0;
      this.raf = requestAnimationFrame(this.frame);
    }
  }

  private frame = (now: number) => {
    this.raf = 0;
    if (this.dead || !this.plate) return;
    const dt = this.last ? Math.min(0.05, (now - this.last) / 1000) : 0.016;
    this.last = now;
    let busy = false;
    const step = (t: number, d: number) => {
      const n = Math.min(1, t + dt / d);
      if (n < 1) busy = true;
      return n;
    };
    for (const k of ["wall", "sofa", "rug", "table"] as const) this.parts[k].t = step(this.parts[k].t, DURATION[k]);
    this.night.t = step(this.night.t, DURATION.light);
    const e = this.night.t;
    this.night.v = this.night.from + (this.night.to - this.night.from) * (e < 0.5 ? 4 * e * e * e : 1 - (-2 * e + 2) ** 3 / 2);
    this.show = this.still ? 1 : step(this.show, 0.7);
    this.draw();
    if (busy) this.raf = requestAnimationFrame(this.frame);
    else this.last = 0;
  };

  private draw() {
    const { gl, u, parts } = this;
    const out = (t: number) => 1 - (1 - t) ** 1.6;
    gl.uniform2f(u.uRes, this.canvas.width, this.canvas.height);
    gl.uniform3f(u.uView, this.view[0], this.view[1], this.view[2] / this.dpr);
    gl.uniform4fv(u.uRect, PLATES[this.plate!].rect as unknown as number[]);
    gl.uniform3fv(u.uWallA, linear(parts.wall.from.paint));
    gl.uniform3fv(u.uWallB, linear(parts.wall.to.paint));
    gl.uniform3fv(u.uSofaA, linear(parts.sofa.from.leather));
    gl.uniform3fv(u.uSofaB, linear(parts.sofa.to.leather));
    gl.uniform3fv(u.uRugA, parts.rug.from.rug.flatMap(linear));
    gl.uniform3fv(u.uRugB, parts.rug.to.rug.flatMap(linear));
    gl.uniform3f(u.uWallP, parts.wall.t, ...parts.wall.at);
    gl.uniform3f(u.uSofaP, out(parts.sofa.t), ...parts.sofa.at);
    gl.uniform3f(u.uRugP, parts.rug.t, ...parts.rug.at);
    gl.uniform3fv(u.uTableA, linear(parts.table.from.stone));
    gl.uniform3fv(u.uTableB, linear(parts.table.to.stone));
    gl.uniform3f(u.uTableP, out(parts.table.t), ...parts.table.at);
    gl.uniform1f(u.uNight, this.night.v);
    gl.uniform1f(u.uShow, this.show * this.show * (3 - 2 * this.show));
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  }

  destroy() {
    this.dead = true;
    cancelAnimationFrame(this.raf);
    this.tex.forEach((t) => this.gl.deleteTexture(t));
  }
}
