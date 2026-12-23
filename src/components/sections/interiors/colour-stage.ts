/*
 * The two rooms, drawn live. Each is one picture, cut beforehand into the things that can change colour
 * and a map of how near everything stands.
 *
 * One fragment shader does the rest: it lays a new colour on a thing under the light, the creases and the
 * grain the picture already has; and it moves a camera a few steps through the picture, near things
 * faster than far ones. Nothing is drawn while nothing changes.
 */
import { colourOf, PICTURE, peek, rooms } from "@/content/colour-rooms";
import type { ColourId, Palette, Room, RoomId, Thing } from "@/content/colour-rooms";

import { roomPicture } from "./room-pictures";
import type { RoomPicture } from "./room-pictures";

const SLOTS = 7;
/** A picture is shown a little larger than the screen, so the camera has room to move. */
const ZOOM: Record<RoomId, number> = { living: 1.035, dining: 1.06 };
/** How far the camera walks: into the living room as it is left, and up to the dining table. */
const WALK = { leave: 0.2, arrive: 0.09, enter: 0.05 };
/** The passage between the rooms (s): going on, and coming back. */
const PASSAGE = { on: 2.2, back: 1.6 };
const CHANGE = 1.5;

type Vec2 = readonly [number, number];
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

const VERT = `attribute vec2 p; void main(){ gl_Position = vec4(p, 0., 1.); }`;
const FRAG = `
precision highp float;
uniform sampler2D tRoom, tA, tB, tC;
uniform vec2 uRes;
uniform vec3 uView;              // picture point at the canvas's top left; picture px per canvas px
uniform vec3 uCam;               // a step aside (px, at the nearest thing) and a step forward (0 … 1)
uniform vec2 uToward;
uniform vec4 uFrom[${SLOTS}], uTo[${SLOTS}];  // colour (linear); 0: as in the picture, 1: this colour
uniform vec3 uRef[${SLOTS}];
uniform vec4 uTake[${SLOTS}];         // variation kept, contrast, strength, reach
uniform vec4 uP[${SLOTS}];            // progress; where it starts; how it is laid
uniform float uHide;             // the slot that is leather
uniform float uFade, uCream;

const vec2 SIZE = vec2(${PICTURE[0]}., ${PICTURE[1]}.);
const vec3 LUM = vec3(.2126, .7152, .0722);
const vec3 EVENING = vec3(1.06, .94, .76);   // the light in both rooms: whatever is put there stands in it

vec3 dec(vec3 c){ return mix(c / 12.92, pow((c + .055) / 1.055, vec3(2.4)), step(.04045, c)); }
vec3 enc(vec3 c){ c = clamp(c, 0., 1.); return mix(c * 12.92, 1.055 * pow(c, vec3(1. / 2.4)) - .055, step(.0031308, c)); }
float hash(vec2 p){ p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
float noise(vec2 p){ vec2 i = floor(p), f = fract(p); f = f * f * (3. - 2. * f);
  return mix(mix(hash(i), hash(i + vec2(1, 0)), f.x), mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), f.x), f.y); }

/* Which point of the picture is seen here once the camera has moved: near things come first. */
vec2 look(vec2 q){
  if (abs(uCam.x) + abs(uCam.y) < .01 && abs(uCam.z) < .0002) return q;
  // Down through the picture from the nearest thing, until something stands in the way.
  const float N = 14.;
  float w = 1., had = 0., was = 1.;
  vec2 from = q - uToward + uCam.xy * .3;
  for (int i = 0; i < 14; i++) {
    float d = texture2D(tC, (uToward + (from - uCam.xy * w) * (1. - uCam.z * w)) / SIZE).b;
    if (d >= w) {
      float over = d - w, under = was - had;
      w += (1. / N) * over / max(over + under, .0001);
      break;
    }
    was = w; had = d;
    w -= 1. / N;
  }
  return uToward + (from - uCam.xy * w) * (1. - uCam.z * w);
}

/* How much of the new colour is on, at a point of the thing. */
float laid(vec2 p, vec4 P, float reach){
  if (P.x >= 1.) return 1.;
  if (P.x <= 0.) return 0.;
  float d;
  if (P.w > 1.5) {                                   // brushed: strokes, by turns down and up, outwards from the touch
    float lane = (p.x - P.y) / 34. + .5 + (noise(vec2(p.y / 90., p.x / 60.)) - .5) * .5;
    float n = abs(floor(lane));
    float y = clamp((p.y - P.z) / 420. + .5, 0., 1.);
    if (mod(n, 2.) < .5) y = 1. - y;
    d = (n * 34. / reach) * 1.1 + y * .34 + (noise(vec2(p.x / 3., p.y / 26.)) - .5) * .09;
    return smoothstep(0., .05, P.x * 1.5 - d);
  }
  if (P.w > .5) {                                    // woven: row by row towards us
    float z = (p.y - 628.) / (p.y - 440.) * 1.6;
    d = z + noise(vec2((p.x - 900.) / (p.y - 440.) * 40., floor(z * 70.))) * .1;
    return smoothstep(0., .02, P.x * 1.14 - d);
  }
  d = distance(p, P.yz) / reach + (noise(p / 38.) - .5) * .12 + (noise(p / 9.) - .5) * .04;
  return smoothstep(0., .13, P.x * 1.28 - d - .02);
}

vec3 dressed(vec3 photo, vec3 ref, vec3 c, vec4 take, bool hide){
  c *= EVENING;
  if (hide) {
    // Leather: what it is dyed, and the light it throws back, taken apart and put together again.
    float k = ref.b / ref.r;
    float sheen = max(0., photo.b - photo.r * k) / (1. - k);
    float body = max(0., photo.r - sheen) / ref.r;
    float pale = dot(c, LUM);
    return c * pow(body, mix(1.05, .62, smoothstep(.04, .6, pale))) + sheen * (.75 + .25 * pale) * vec3(1., .96, .9);
  }
  vec3 s = photo / ref;
  float l = dot(s, vec3(.3, .55, .15));
  vec3 o = c * pow(l, take.y) * mix(vec3(1.), s / max(l, .001), take.x) * take.z;
  return o / (1. + max(vec3(0.), o - .62) * .75);
}

void main(){
  vec2 q = vec2(gl_FragCoord.x, uRes.y - gl_FragCoord.y);
  vec2 p = look(uView.xy + q * uView.z);
  vec2 uv = clamp(p / SIZE, vec2(.0004), vec2(.9996));
  vec3 photo = dec(texture2D(tRoom, uv).rgb);
  vec3 a = texture2D(tA, uv).rgb, b = texture2D(tB, uv).rgb;
  vec2 cc = texture2D(tC, uv).rg;
  float m[${SLOTS}];
  m[0] = a.r; m[1] = a.g; m[2] = a.b; m[3] = b.r; m[4] = b.g; m[5] = b.b; m[6] = cc.r;
  vec3 col = photo;
  for (int i = 0; i < ${SLOTS}; i++) {
    if (m[i] < .004 || uFrom[i].a + uTo[i].a < .5) continue;
    float on = laid(p, uP[i], uTake[i].w);
    vec4 k = mix(uFrom[i], uTo[i], on);
    vec3 next = dressed(photo, uRef[i], k.rgb, uTake[i], abs(float(i) - uHide) < .5);
    col = mix(col, next, m[i] * k.a);
  }
  // The painting's cream was mixed for its reds: beside another colour it is a plainer cream.
  if (uCream > .5 && cc.g > .004) {
    float k = mix(uFrom[3].a, uTo[3].a, laid(p, uP[3], uTake[3].w));
    col = mix(col, dot(photo, LUM) * vec3(1.2, 1., .62), cc.g * k * .8);
  }
  col = enc(col) + (hash(q) - .5) / 255.;
  // The next room comes in through the doorway first.
  float far = distance(q / uRes, vec2(.72, .45));
  float show = uFade >= 1. ? 1. : smoothstep(0., 1., uFade * 1.75 - far * .75);
  gl_FragColor = vec4(col, 1.) * show;
}`;

interface Change {
  from: ColourId;
  to: ColourId;
  t: number;
  at: Vec2;
}
interface Frame {
  /** Picture px at the screen's top left, and per CSS px. */
  x: number;
  y: number;
  k: number;
  /** The most it can be panned (picture px). */
  slack: number;
}

const UNIFORMS = ["tRoom", "tA", "tB", "tC", "uRes", "uView", "uCam", "uToward", "uFrom", "uTo", "uRef", "uTake", "uP", "uHide", "uFade", "uCream"] as const;

export class ColourStage {
  private gl: WebGLRenderingContext;
  private prog: WebGLProgram;
  private parallel: { COMPLETION_STATUS_KHR: number } | null;
  private u = {} as Record<(typeof UNIFORMS)[number], WebGLUniformLocation | null>;
  private tex: Partial<Record<RoomId, WebGLTexture[]>> = {};
  private hits: Partial<Record<RoomId, { w: number; h: number; m: Uint8ClampedArray[] }>> = {};
  private frames: Record<RoomId, Frame> = { living: { x: 0, y: 0, k: 1, slack: 0 }, dining: { x: 0, y: 0, k: 1, slack: 0 } };
  private changes: Record<RoomId, Record<string, Change>>;
  private css = [1, 1];
  private dpr = 1;
  private raf = 0;
  private last = 0;
  private dead = false;
  private seen = false;
  private entered = 0; // the camera's arrival in the living room (0 … 1)
  private pan = 0; // where a narrow screen looks, off its resting place (picture px)
  private sway = { x: 0, y: 0, toX: 0, toY: 0 };
  /** The passage: 0 in the living room, 1 at the dining table. */
  passage = 0;
  private to = 0;
  ready = false;
  onReady: (() => void) | null = null;
  /** The rooms could not be drawn, or stopped being drawn: the picture itself takes over. */
  onFail: (() => void) | null = null;
  /** Called when the camera has moved (the chips follow). */
  onMove: ((x: number, y: number) => void) | null = null;

  constructor(
    private canvas: HTMLCanvasElement,
    start: Palette,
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
    this.changes = { living: {}, dining: {} };
    this.reset(start);
    canvas.addEventListener("webglcontextlost", this.fail);
    void this.load();
  }

  /** Everything at once, without a word: the rooms as given. */
  reset(p: Palette) {
    for (const r of rooms) for (const t of r.things) this.changes[r.id][t.id] = { from: p[r.id][t.id], to: p[r.id][t.id], t: 1, at: t.at };
    this.wake();
  }

  private fail = () => {
    if (!this.dead) this.onFail?.();
  };

  /** Compiled and unpacked away from the page's own thread, and handed over one a frame: the scroll never waits. */
  private async load() {
    const { gl, prog, parallel } = this;
    const open = async (name: RoomPicture, options: ImageBitmapOptions = {}) =>
      createImageBitmap(await roomPicture(name), { colorSpaceConversion: "none", premultiplyAlpha: "none", ...options });
    const maps = { living: ["living", "living-a", "living-b", "living-c"], dining: ["dining", "dining-a", null, "dining-c"] } as const;
    const small: ImageBitmapOptions = { resizeWidth: 418, resizeHeight: 235, resizeQuality: "low" };
    try {
      if (parallel) while (!this.dead && !gl.getProgramParameter(prog, parallel.COMPLETION_STATUS_KHR)) await new Promise((r) => setTimeout(r, 30));
      if (this.dead) return;
      if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(prog) ?? "rooms shader");
      gl.useProgram(prog);
      gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
      gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
      const loc = gl.getAttribLocation(prog, "p");
      gl.enableVertexAttribArray(loc);
      gl.vertexAttribPointer(loc, 2, gl.FLOAT, false, 0, 0);
      for (const n of UNIFORMS) this.u[n] = gl.getUniformLocation(prog, n);
      (["tRoom", "tA", "tB", "tC"] as const).forEach((n, i) => gl.uniform1i(this.u[n], i));
      gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
      for (const { id } of rooms) {
        const names = maps[id];
        const [full, read] = await Promise.all([
          Promise.all(names.map((n) => (n ? open(n) : null))),
          Promise.all(names.slice(1).map((n) => (n ? open(n, small) : null))),
        ]);
        const textures: WebGLTexture[] = [];
        for (const bmp of full) {
          await new Promise((r) => requestAnimationFrame(r));
          if (this.dead) return;
          const t = gl.createTexture()!;
          textures.push(t);
          gl.activeTexture(gl.TEXTURE0);
          gl.bindTexture(gl.TEXTURE_2D, t);
          if (bmp) gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGB, gl.RGB, gl.UNSIGNED_BYTE, bmp);
          else gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGB, 1, 1, 0, gl.RGB, gl.UNSIGNED_BYTE, new Uint8Array(4));
          for (const k of [gl.TEXTURE_WRAP_S, gl.TEXTURE_WRAP_T]) gl.texParameteri(gl.TEXTURE_2D, k, gl.CLAMP_TO_EDGE);
          for (const k of [gl.TEXTURE_MIN_FILTER, gl.TEXTURE_MAG_FILTER]) gl.texParameteri(gl.TEXTURE_2D, k, gl.LINEAR);
          bmp?.close();
        }
        const x = Object.assign(document.createElement("canvas"), { width: 418, height: 235 }).getContext("2d", { willReadFrequently: true })!;
        this.hits[id] = {
          w: 418,
          h: 235,
          m: read.map((bmp) => {
            x.fillRect(0, 0, 418, 235);
            if (bmp) x.drawImage(bmp, 0, 0);
            bmp?.close();
            return x.getImageData(0, 0, 418, 235).data;
          }),
        };
        this.tex[id] = textures;
        if (id === "living") {
          this.ready = true;
          this.onReady?.();
        }
        this.wake();
      }
    } catch {
      this.fail();
    }
  }

  /** Lay the pictures out: they cover the canvas; a narrow one looks at the room's own centre of interest. */
  layout(w: number, h: number) {
    this.css = [w, h];
    // The pictures are 1672 px wide: a denser canvas than about 2000 px would only cost time.
    this.dpr = Math.min(window.devicePixelRatio || 1, Math.max(1, 2000 / w), 1.75);
    const [cw, ch] = [Math.round(w * this.dpr), Math.round(h * this.dpr)];
    if (this.canvas.width !== cw || this.canvas.height !== ch) {
      this.canvas.width = cw;
      this.canvas.height = ch;
      this.gl.viewport(0, 0, cw, ch);
    }
    for (const r of rooms) {
      const [W, H] = PICTURE;
      const k = 1 / (Math.max(w / W, h / H) * ZOOM[r.id]);
      const slack = W - w * k;
      const wide = w / h > 1.35;
      this.frames[r.id] = { x: Math.min(slack - 14, Math.max(14, (wide ? W / 2 : r.gaze) - (w * k) / 2)), y: (H - h * k) * r.rise, k, slack };
    }
    this.wake();
  }

  /** Where a picture point is on the screen (CSS px): the resting origin and scale of a room. */
  frame(id: RoomId) {
    const f = this.frames[id];
    return { x: f.x + (id === "living" ? this.pan : 0), y: f.y, k: f.k };
  }

  /** In view, the camera arrives; out of it, nothing moves. */
  visible(on: boolean) {
    this.seen = on;
    if (on) this.wake();
  }

  /** The camera comes into the living room (from a step back; on a narrow screen it looks across it first). */
  enter() {
    this.entered = this.still ? 1 : 0;
    this.wake();
  }

  go(to: 0 | 1, now = false) {
    this.to = to;
    if (now || this.still) this.passage = to;
    this.wake();
  }

  lean(x: number, y: number) {
    if (this.still) return;
    this.sway.toX = x;
    this.sway.toY = y;
    this.wake();
  }

  /** Look along the living room (CSS px), on a screen too narrow for all of it. */
  panBy(dx: number) {
    const f = this.frames.living;
    this.pan = Math.min(f.slack - 14 - f.x, Math.max(14 - f.x, this.pan - dx * f.k));
    this.entered = 1;
    this.moved();
    this.wake();
  }

  colour(room: Room, thing: Thing, to: ColourId, at?: Vec2) {
    const c = this.changes[room.id][thing.id];
    this.changes[room.id][thing.id] = { from: c.to, to, t: this.still ? 1 : 0, at: at ?? thing.at };
    this.wake();
  }

  toPicture(id: RoomId, x: number, y: number): Vec2 {
    const f = this.frame(id);
    return [f.x + x * f.k, f.y + y * f.k];
  }

  /** What is at a point of the screen (CSS px within the canvas). */
  at(room: Room, x: number, y: number): Thing | null {
    const hit = this.hits[room.id];
    if (!hit) return null;
    const [px, py] = this.toPicture(room.id, x, y);
    const i = Math.min(hit.w - 1, Math.max(0, Math.floor((px / PICTURE[0]) * hit.w)));
    const j = Math.min(hit.h - 1, Math.max(0, Math.floor((py / PICTURE[1]) * hit.h)));
    let best: Thing | null = null;
    let most = 90;
    for (const t of room.things) {
      const v = hit.m[Math.floor(t.slot / 3)][(j * hit.w + i) * 4 + (t.slot % 3)];
      if (v > most) [best, most] = [t, v];
    }
    return best;
  }

  private moved() {
    this.onMove?.(this.sway.x, this.sway.y);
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
    for (const r of rooms)
      for (const c of Object.values(this.changes[r.id]))
        if (c.t < 1) {
          c.t = Math.min(1, c.t + dt / CHANGE);
          busy = true;
        }
    if (this.passage !== this.to && (this.to === 0 || this.tex.dining)) {
      const step = this.to ? dt / PASSAGE.on : -dt / PASSAGE.back;
      this.passage = clamp01(this.passage + step);
      busy = true;
    }
    if (this.seen && this.entered < 1) {
      this.entered = Math.min(1, this.entered + dt / 2.4);
      busy = true;
    }
    const s = this.sway;
    if (Math.abs(s.toX - s.x) + Math.abs(s.toY - s.y) > 0.02) {
      const f = 1 - Math.exp(-dt * 3.2);
      s.x += (s.toX - s.x) * f;
      s.y += (s.toY - s.y) * f;
      this.moved();
      busy = true;
    }
    this.draw();
    if (busy) this.raf = requestAnimationFrame(this.tick);
    else this.last = 0;
  };

  private draw() {
    const { gl } = this;
    const t = this.passage;
    const near = 1 - (1 - this.entered) ** 3;
    gl.uniform2f(this.u.uRes, this.canvas.width, this.canvas.height);
    if (t < 0.999) {
      // Walking off: slowly at first, and still walking as the next room takes over.
      const step = WALK.leave * t ** 1.55 - WALK.enter * (1 - near);
      // On a narrow screen the look goes along the room, from the garden to the hearth, as it is entered.
      const across = this.frames.living.slack > 500 && !this.still ? -(this.frames.living.x - 14) * (1 - smooth(0, 1, this.entered)) : 0;
      this.room(rooms[0], step, 1, across);
    }
    const show = smooth(0.36, 0.78, t);
    if (show > 0 && this.tex.dining) {
      gl.enable(gl.BLEND);
      const settle = clamp01((t - 0.3) / 0.7);
      this.room(rooms[1], -WALK.arrive * (1 - settle) ** 2.4, show, 0);
      gl.disable(gl.BLEND);
    }
  }

  private room(room: Room, step: number, show: number, across: number) {
    const { gl, u } = this;
    const f = this.frame(room.id);
    this.tex[room.id]!.forEach((x, i) => {
      gl.activeTexture(gl.TEXTURE0 + i);
      gl.bindTexture(gl.TEXTURE_2D, x);
    });
    gl.uniform3f(u.uView, f.x + across, f.y, f.k / this.dpr);
    gl.uniform3f(u.uCam, this.sway.x, this.sway.y, step);
    gl.uniform2f(u.uToward, room.toward[0], room.toward[1]);
    const from = new Float32Array(SLOTS * 4);
    const to = new Float32Array(SLOTS * 4);
    const ref = new Float32Array(SLOTS * 3).fill(1);
    const take = new Float32Array(SLOTS * 4).fill(1);
    const p = new Float32Array(SLOTS * 4);
    const put = (slot: number, t: Thing, c: Change, how: Thing["take"], at: Vec2) => {
      const lin = (id: ColourId) => (id === t.native ? null : linear(colourOf(id)[t.matter]));
      const [a, b] = [lin(c.from), lin(c.to)];
      from.set([...(a ?? b ?? [0, 0, 0]), a ? 1 : 0], slot * 4);
      to.set([...(b ?? a ?? [0, 0, 0]), b ? 1 : 0], slot * 4);
      ref.set(t.ref, slot * 3);
      take.set(how, slot * 4);
      p.set([c.t >= 1 ? 1 : 1 - (1 - c.t) ** 1.5, at[0], at[1], t.laid === "woven" ? 1 : t.laid === "brushed" ? 2 : 0], slot * 4);
    };
    for (const t of room.things) put(t.slot, t, this.changes[room.id][t.id], t.take, this.changes[room.id][t.id].at);
    if (room.id === "living")
      for (const k of peek) {
        const t = rooms[1].things.find((x) => x.id === k.of)!;
        put(k.slot, t, this.changes.dining[t.id], k.take, [1530, 480]);
      }
    gl.uniform4fv(u.uFrom, from);
    gl.uniform4fv(u.uTo, to);
    gl.uniform3fv(u.uRef, ref);
    gl.uniform4fv(u.uTake, take);
    gl.uniform4fv(u.uP, p);
    gl.uniform1f(u.uHide, room.id === "living" ? 1 : -1);
    gl.uniform1f(u.uFade, show);
    gl.uniform1f(u.uCream, room.id === "living" ? 1 : 0);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  }

  destroy() {
    this.dead = true;
    this.canvas.removeEventListener("webglcontextlost", this.fail);
    cancelAnimationFrame(this.raf);
    for (const list of Object.values(this.tex)) list.forEach((t) => this.gl.deleteTexture(t));
    this.gl.deleteProgram(this.prog);
  }
}
