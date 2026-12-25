/*
 * The way down to the house: one camera that travels freely, drawn anew for every refresh of the screen.
 *
 * Fifteen finished pictures were taken along the way. Between two of them nothing is played: each point of the scene
 * is found where it really stands and takes its colour from the picture before and the picture after, wherever they
 * see it. So the pictures lie over each other exactly, and the move is as smooth as the screen is quick.
 * - The house, its rooms, walls and path are the model of the drawing itself: their edges stay straight.
 * - Plants, curtains and lamps are looked up in the pictures' distance maps, only where there are any.
 * - The sky and the land outside the walls have clean pictures of their own, for where something stands before them.
 *
 * The pictures are made by the scripts in scripts/line-house/walk. Everything is on the graphics chip before
 * the camera sets off: nothing is fetched, unpacked or sent there on the way.
 */
import { clamp, FILM_ASPECT, FILM_LAST, filmWindow } from "./line-house-window";
import type { Tangents, Window } from "./line-house-window";
import data from "./walk.json";

type Vec3 = [number, number, number];
export interface WalkEye {
  at: Vec3;
  az: number;
  el: number;
  l: number;
  r: number;
  b: number;
  t: number;
  d: number;
  px: number;
}
/** What the walk borrows from the stage. */
export interface WalkHost {
  gl: WebGL2RenderingContext;
  base: string;
  size: "p" | "m" | "l";
  basis: (az: number, el: number) => { f: Vec3; r: Vec3; u: Vec3 };
  project: (eye: WalkEye) => Float32Array;
  /** The house of the drawing: positions at place 0. */
  solid: () => { vao: WebGLVertexArrayObject; count: number; q: number };
  /** One triangle over the screen: positions at place 0. */
  full: () => WebGLVertexArrayObject;
  /** The first view and the photograph, which begin and end the way; the photograph's and the last frame's windows. */
  ends: () => { first?: WebGLTexture; dusk?: WebGLTexture; photo: Tangents; last: Tangents; duskCut: readonly [number, number] };
  /** Nothing moves on the screen: a good moment for heavy work. */
  quiet: () => boolean;
  /** The screen, in its own points. */
  screen: () => [number, number];
}

const KEYS = data.keys;
const LAST = KEYS.length - 1;
const { tiles } = data;
const GROUND = 0.005;
/** How long one drawing may take (ms), waiting for the chip included, for every refresh of the screen to get its own. */
const TIME = 14.5;
/** The widths of the first view and the photographs (their mipmaps are read by hand). */
const FIRST_W = 2560;
const DUSK_W = { p: 1094, m: 2048, l: 2880 } as const;
/** The part of the frame a narrow screen's pictures hold: scripts/line-house/walk/colours.mjs. */
const CUTS = data.cuts as unknown as Record<string, [number, number]>;

const HEAD = `#version 300 es
precision highp float;
precision highp int;
`;
/* Where a point is in the picture before (0) and the picture after (1), and what they show there. */
const PICTURES = `
uniform sampler2D uPicA, uPicB, uNearA, uNearB;
uniform vec3 uOrg[2]; uniform mat3 uDir[2]; uniform vec2 uHi; uniform vec4 uMapA, uMapB; uniform vec2 uLod; uniform float uS;
float inside(vec2 p){ vec2 e = min(p, 1.-p); return smoothstep(0., .004, min(e.x, e.y)); }
/* Towards a picture's edge the other one takes over by degrees. */
float well(vec2 p){ vec2 e = min(p, 1.-p); return smoothstep(0., .09, min(e.x, e.y)); }
ivec2 cell(vec2 p){ return clamp(ivec2(p*vec2(1280.,720.)), ivec2(0), ivec2(1279,719)); }
vec4 rawA(vec2 p){ return texelFetch(uNearA, cell(p), 0)*255.; }
vec4 rawB(vec2 p){ return texelFetch(uNearB, cell(p), 0)*255.; }
float far(vec4 t, float hi){ return (t.r*16. + t.g/16.)/4095.*hi; }
const vec2 D = vec2(.9/1280., .9/720.);
/* The nearest thing the picture has at this place or right beside it. */
float mostA(vec2 p){ return max(max(far(rawA(p+D),uHi.x), far(rawA(p-D),uHi.x)), max(far(rawA(p+vec2(D.x,-D.y)),uHi.x), far(rawA(p+vec2(-D.x,D.y)),uHi.x))); }
float mostB(vec2 p){ return max(max(far(rawB(p+D),uHi.y), far(rawB(p-D),uHi.y)), max(far(rawB(p+vec2(D.x,-D.y)),uHi.y), far(rawB(p+vec2(-D.x,D.y)),uHi.y))); }
vec3 colA(vec2 p){ return textureLod(uPicA, p*uMapA.xy + uMapA.zw, uLod.x).rgb; }
vec3 colB(vec2 p){ return textureLod(uPicB, p*uMapB.xy + uMapB.zw, uLod.y).rgb; }
float inA(vec2 p){ return inside(p)*inside(vec2(p.x*uMapA.x + uMapA.z, .5)); }
float inB(vec2 p){ return inside(p)*inside(vec2(p.x*uMapB.x + uMapB.z, .5)); }
`;
/* A surface known exactly: seen by either picture unless something stands before it there. */
const SURFACE = `
vec3 surface(vec3 a, vec3 b, float nearA, float nearB, vec2 slope){
  vec2 pa = a.xy/a.z, pb = b.xy/b.z;
  float va = well(pa)*inA(pa)*(1.-smoothstep(1.012, 1.034, (mostA(pa)-slope.x-uHi.x/255.)/nearA));
  float vb = b.z > 0. ? well(pb)*inB(pb)*(1.-smoothstep(1.012, 1.034, (mostB(pb)-slope.y-uHi.y/255.)/nearB)) : 0.;
  va = (1.-uS)*(va + 2e-4*inA(pa) + 1e-7); vb = uS*(vb + 2e-4*inB(pb) + 1e-7);
  return (colA(pa)*va + colB(pb)*vb)/(va+vb);
}
`;
const MODEL_V = `${HEAD}
layout(location=0) in vec4 aPos; uniform mat4 uVP; uniform float uQ; uniform vec3 uEye; centroid out vec3 vRel;
void main(){ vec3 p = aPos.xyz/uQ; vRel = p-uEye; gl_Position = uVP*vec4(p,1.); }`;
const MODEL_F = `${HEAD}${PICTURES}${SURFACE}
centroid in vec3 vRel; out vec4 o;
void main(){
  vec3 a = uOrg[0] + uDir[0]*vRel, b = uOrg[1] + uDir[1]*vRel; float na = 1./a.z, nb = 1./b.z;
  o = vec4(surface(a, b, na, nb, vec2(fwidth(na), fwidth(nb))*1.5), 1.);
}`;
const OPEN_V = `${HEAD}
layout(location=0) in vec2 aPos; uniform vec3 uF, uR, uU; uniform vec4 uEdges; out vec3 vDir;
void main(){ vec2 k = aPos*.5+.5; vDir = uF + uR*mix(uEdges.x,uEdges.y,k.x) + uU*mix(uEdges.z,uEdges.w,k.y); gl_Position = vec4(aPos,1.,1.); }`;
/* The ground of the garden; and what lies beyond its walls, the land and the sky. */
const OPEN_F = `${HEAD}${PICTURES}${SURFACE}
uniform sampler2D uSkies; uniform vec4 uSkyAt; uniform vec2 uSkySize; uniform float uHeight; uniform vec3 uEye; in vec3 vDir; out vec4 o;
vec3 clean(vec2 p, vec2 at){ return textureLod(uSkies, at + clamp(p, .004, .996)*uSkySize, 0.).rgb; }
float open(float m, float near, float slope, float grain){ return 1.-smoothstep(1.012, 1.034, max(m-slope-grain, 0.)/max(near, .0004)); }
void main(){
  float w = max(0., -vDir.y/uHeight);
  vec3 a = uOrg[0]*w + uDir[0]*vDir, b = uOrg[1]*w + uDir[1]*vDir; float na = w/a.z, nb = w/b.z;
  vec2 slope = vec2(fwidth(na), fwidth(nb))*1.5, at = uEye.xz + vDir.xz/max(w, 1e-5);
  if (w > .0012 && at.x > 1.7 && at.x < 39.5 && at.y > -.4 && at.y < 46.7) o = vec4(surface(a, b, na, nb, slope), 1.);
  else {
    vec2 pa = a.xy/a.z, pb = b.xy/b.z;
    float va = well(pa)*inA(pa)*open(mostA(pa), na, slope.x, uHi.x/255.), vb = well(pb)*inB(pb)*open(mostB(pb), nb, slope.y, uHi.y/255.);
    // (Outside a picture its sky goes on: the two change into each other evenly all over the screen.)
    o = vec4(mix(mix(clean(pa, uSkyAt.xy), colA(pa), va), mix(clean(pb, uSkyAt.zw), colB(pb), vb), uS), 1.);
  }
}`;
/* Plants and curtains: only the tiles of the screen that hold some, between the nearest and the farthest of them there. */
const GROWN_V = `${HEAD}
uniform sampler2D uTiles; uniform ivec2 uSet; uniform float uReach; uniform vec4 uWin; uniform vec3 uF, uR, uU; uniform vec4 uEdges;
uniform vec3 uOrg[2]; uniform mat3 uDir[2]; out vec3 vDir; flat out vec2 vRange; flat out ivec2 vSteps;
const ivec2 N = ivec2(${tiles.w}, ${tiles.h});
void main(){
  ivec2 tile = ivec2(gl_InstanceID%N.x, gl_InstanceID/N.x);
  vec2 r = texelFetch(uTiles, ivec2(uSet.x + tile.x, uSet.y + tile.y), 0).rg*uReach;
  vRange = r; vSteps = ivec2(1); vDir = vec3(0.); gl_Position = vec4(2.,2.,2.,1.);
  if (r.y <= 0.) return;
  vec2 c = vec2(gl_VertexID&1, gl_VertexID>>1), p = (vec2(tile)+c)/vec2(N);
  vec2 k = (vec2(p.x, 1.-p.y) - uWin.xy)/uWin.zw + .5;
  vDir = uF + uR*mix(uEdges.x,uEdges.y,k.x) + uU*mix(uEdges.z,uEdges.w,k.y); gl_Position = vec4(k*2.-1., 0., 1.);
  // How far apart the nearest and the farthest plant of this tile lie in either picture: a step for every two of its points.
  for (int n = 0; n < 2; n++) {
    vec3 d = uDir[n]*vDir, x = uOrg[n]*r.x + d, y = uOrg[n]*r.y + d;
    vSteps[n] = int(clamp(ceil(length((x.xy/x.z - y.xy/y.z)*vec2(1280.,720.))*.5), 1., 14.));
  }
}`;
const find = (K: "A" | "B", k: 0 | 1) => `
vec4 find${K}(out float sure){
  sure = 0.;
  vec3 a = uOrg[${k}], b = uDir[${k}]*vDir; int N = vSteps[${k}]; float dw = (vRange.y-vRange.x)/float(N), hi = uHi[${k}], w = vRange.y; bool hit = false;
  for (int n = 0; n <= N; n++) {
    w = vRange.y - dw*float(n); vec3 c = a*w + b; float i = w/c.z; vec4 t = raw${K}(c.xy/c.z);
    if (t.b > 127.) { float d = far(t,hi); if (i <= d*1.002 && i > d*(.985 - 1.6*dw/w)) { hit = true; break; } }
  }
  if (!hit) return vec4(0.);
  float x = w + dw, y = w;
  for (int n = 0; n < 3; n++) {
    float m = .5*(x+y); vec3 c = a*m + b; vec4 t = raw${K}(c.xy/c.z);
    if (t.b > 127. && m/c.z <= far(t,hi)*1.001) y = m; else x = m;
  }
  vec3 c = a*y + b; vec2 p = c.xy/c.z; float d = far(raw${K}(p),hi);
  sure = 1.-smoothstep(.012,.035,abs(d*c.z/y-1.));
  return vec4(p, y, in${K}(p)*smoothstep(.2,.7,textureLod(uNear${K}, p, 0.).b));
}`;
const GROWN_F = `${HEAD}${PICTURES}
in vec3 vDir; flat in vec2 vRange; flat in ivec2 vSteps; uniform vec2 uDepth; out vec4 o;
${find("A", 0)}
${find("B", 1)}
void main(){
  float sa, sb; vec4 a = findA(sa), b = findB(sb);
  // What stands farthest back here, where both pictures have something growing: it shows between the leaves in front.
  float back = vRange.x*1.015; vec3 fa = uOrg[0]*back + uDir[0]*vDir, fb = uOrg[1]*back + uDir[1]*vDir;
  vec2 ra = fa.xy/fa.z, rb = fb.xy/fb.z; float ia = inA(ra), ib = inB(rb);
  float behind = mix(1., textureLod(uNearA, ra, 0.).b, ia)*mix(1., textureLod(uNearB, rb, 0.).b, ib)*max(ia, ib);
  behind = smoothstep(.5, .9, behind);
  if (a.w + b.w + behind < .004) discard;
  // Found by one picture only, or by none for sure (in a gap between two leaves): it stands, unless the other picture sees past it.
  float ka = a.w, kb = b.w;
  if (a.w > .004 && min(sa, b.w*sb) < .5) { vec3 c = uOrg[1]*a.z + uDir[1]*vDir; vec2 p = c.xy/c.z; float past = inB(p)*step(mostB(p), a.z/c.z*.985); ka *= 1.-past*mix(1., uS, sa); }
  if (b.w > .004 && min(sb, a.w*sa) < .5) { vec3 c = uOrg[0]*b.z + uDir[0]*vDir; vec2 p = c.xy/c.z; float past = inA(p)*step(mostA(p), b.z/c.z*.985); kb *= 1.-past*mix(1., 1.-uS, sb); }
  float near = max(ka*sa > .3 ? a.z : 0., kb*sb > .3 ? b.z : 0.);
  if (near > 0.) { ka *= clamp(1.5-(near-a.z)/near/.03, 0., 1.); kb *= clamp(1.5-(near-b.z)/near/.03, 0., 1.); }
  float alpha = max(ka, kb), wa = (1.-uS+1e-4)*ka*(sa+.01), wb = (uS+1e-4)*kb*(sb+.01);
  vec3 col = alpha > .004 ? (colA(a.xy)*wa + colB(b.xy)*wb)/(wa+wb) : vec3(0.);
  float w = alpha > .3 ? (a.z*wa + b.z*wb)/(wa+wb) : back;
  if (alpha < .99 && behind > 0.) {
    float pa = (1.-uS)*ia, pb = uS*ib + 1e-5; vec3 rest = (colA(ra)*pa + colB(rb)*pb)/(pa+pb);
    float all = alpha + (1.-alpha)*behind; col = (col*alpha + rest*(1.-alpha)*behind)/max(all, 1e-4); alpha = all;
  }
  if (alpha < .01) discard;
  gl_FragDepth = clamp(.5 + .5*(uDepth.x + uDepth.y*w*1.004), 0., 1.);
  o = vec4(col*alpha, alpha);
}`;
/* Where the frame ends inside the screen (a phone, at first), it ends softly on the page. */
const PAGE_V = `${HEAD}
layout(location=0) in vec2 aPos; uniform vec4 uWin; out vec2 vAt; void main(){ vAt = aPos*.5*uWin.zw + uWin.xy; gl_Position = vec4(aPos,0.,1.); }`;
const PAGE_F = `${HEAD}
in vec2 vAt; out vec4 o; void main(){ float a = 1.-smoothstep(0.,.09,vAt.y)*smoothstep(0.,.05,1.-vAt.y); o = vec4(vec3(249.,245.,239.)/255.*a, a); }`;

interface Program {
  p: WebGLProgram;
  u: Record<string, WebGLUniformLocation | null>;
}
interface Key {
  pic?: WebGLTexture;
  near?: WebGLTexture;
}

export class Walk {
  private programs: Record<"model" | "open" | "grown" | "page", Program> | null = null;
  private keys: Key[] = KEYS.map(() => ({}));
  private skies?: WebGLTexture;
  private tiles?: WebGLTexture;
  private files = new Map<string, Blob>();
  private views: { L: Vec3; D: Float32Array }[] = [];
  private spare: { t: WebGLTexture; f: WebGLFramebuffer } | null = null;
  private abort = new AbortController();
  private closed = false;
  private opening = false;
  /** What a million points cost this graphics chip (ms). */
  private cost = 0;
  private measured = 0;
  private eased = 0;
  private strained = 0;
  /** All of it has come. */
  loaded = false;
  /** All of it is on the graphics chip: the camera may set off. */
  open = false;
  onOpen: () => void = () => {};

  constructor(private host: WalkHost) {
    this.views = KEYS.map((f) => {
      const c = this.camera(f);
      const { f: F, r: R, u: U } = host.basis(c.az, c.el);
      const X = c.tan * FILM_ASPECT;
      const D = new Float32Array(9);
      for (let j = 0; j < 3; j++) {
        D[j * 3] = (0.5 * R[j]) / X + 0.5 * F[j];
        D[j * 3 + 1] = (0.5 * U[j]) / c.tan + (0.5 - (0.5 * c.rise) / c.tan) * F[j];
        D[j * 3 + 2] = F[j];
      }
      return { L: c.at, D };
    });
  }

  /** The camera at any moment of the way (0–120): a smooth curve through the places it was taken from. */
  private camera(f: number) {
    const C = data.cams;
    const i = Math.min(FILM_LAST - 1, Math.max(0, Math.floor(f)));
    const k = f - i;
    const v = C[0].map((_, j) => {
      const b = C[i][j];
      const c = C[i + 1][j];
      const a = i > 0 ? C[i - 1][j] : 2 * b - c;
      const d = i < FILM_LAST - 1 ? C[i + 2][j] : 2 * c - b;
      return b + 0.5 * k * (c - a + k * (2 * a - 5 * b + 4 * c - d + k * (3 * (b - c) + d - a)));
    });
    return { at: [v[0], v[1], v[2]] as Vec3, az: v[3], el: v[4], tan: v[5], rise: v[6] * 2 * v[5] };
  }

  private names() {
    const n = (i: number) => String(KEYS[i]).padStart(3, "0");
    const list = ["skies", "tiles"];
    KEYS.forEach((_, i) => {
      list.push(`near-${n(i)}`);
      if (i > 0 && i < LAST) list.push(`${this.host.size}-${n(i)}`);
    });
    return list;
  }

  async load() {
    this.build();
    const queue = this.names();
    const work = async () => {
      for (let name = queue.shift(); name && !this.closed; name = queue.shift()) {
        const r = await fetch(`${this.host.base}walk/${name}.webp`, { signal: this.abort.signal, priority: "low" } as RequestInit);
        if (!r.ok) throw new Error(`${name} ${r.status}`);
        this.files.set(name, await r.blob());
      }
    };
    await Promise.all(Array.from({ length: 6 }, work));
    if (this.closed) return;
    this.loaded = true;
    await this.prepare();
  }

  private build() {
    const { gl } = this.host;
    const make = (v: string, f: string): Program => {
      const p = gl.createProgram()!;
      for (const [kind, src] of [[gl.VERTEX_SHADER, v], [gl.FRAGMENT_SHADER, f]] as const) {
        const s = gl.createShader(kind)!;
        gl.shaderSource(s, src);
        gl.compileShader(s);
        gl.attachShader(p, s);
      }
      gl.linkProgram(p);
      return { p, u: {} };
    };
    // (Not asked for their state yet: they are put together in the background.)
    this.programs = { model: make(MODEL_V, MODEL_F), open: make(OPEN_V, OPEN_F), grown: make(GROWN_V, GROWN_F), page: make(PAGE_V, PAGE_F) };
  }

  private check() {
    const { gl } = this.host;
    for (const [name, x] of Object.entries(this.programs!)) {
      if (!gl.getProgramParameter(x.p, gl.LINK_STATUS))
        throw new Error([name, gl.getProgramInfoLog(x.p), ...(gl.getAttachedShaders(x.p) ?? []).map((s) => gl.getShaderInfoLog(s))].join("\n"));
      const n = gl.getProgramParameter(x.p, gl.ACTIVE_UNIFORMS) as number;
      for (let i = 0; i < n; i++) {
        const key = gl.getActiveUniform(x.p, i)!.name.replace("[0]", "");
        x.u[key] = gl.getUniformLocation(x.p, key);
      }
    }
  }

  /** Unpacks everything (off the main thread) and sends it to the graphics chip, a piece at a time while nothing moves. */
  async prepare() {
    if (this.opening || this.open || !this.loaded || this.closed) return;
    this.opening = true;
    const { gl } = this.host;
    const pause = () => new Promise<void>((done) => window.setTimeout(done, 24));
    const still = async () => {
      for (let n = 0; !this.host.quiet() && !this.closed && n < 400; n++) await pause();
    };
    const piece = async (name: string, smooth = true) => {
      const image = await createImageBitmap(this.files.get(name)!, { imageOrientation: name === "tiles" ? "none" : "flipY", premultiplyAlpha: "none", colorSpaceConversion: "none" });
      await still();
      if (this.closed) return void image.close();
      const t = gl.createTexture()!;
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, t);
      gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGB8, gl.RGB, gl.UNSIGNED_BYTE, image);
      image.close();
      const how = smooth ? gl.LINEAR : gl.NEAREST;
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, how);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, how);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
      await pause();
      if (this.closed) return void gl.deleteTexture(t);
      return t;
    };
    try {
      this.skies ??= await piece("skies");
      this.tiles ??= await piece("tiles", false);
      for (let i = 0; i <= LAST && !this.closed; i++) {
        const n = String(KEYS[i]).padStart(3, "0");
        this.keys[i].near ??= await piece(`near-${n}`);
        if (i > 0 && i < LAST) this.keys[i].pic ??= await piece(`${this.host.size}-${n}`);
      }
      await still();
      if (this.closed) return;
      if (!Object.keys(this.programs!.model.u).length) this.check();
      // Each stretch of the way is drawn once, small and out of sight: so nothing is new to the chip when it counts.
      for (let i = 0; i < LAST && !this.closed; i++) {
        await still();
        if (this.closed) return;
        this.rehearse((KEYS[i] + KEYS[i + 1]) / 2);
        await pause();
      }
      await still();
      if (this.closed) return;
      if (!this.cost) this.gauge();
      this.open = true;
      this.onOpen();
    } finally {
      this.opening = false;
    }
  }

  private rehearse(f: number) {
    const { gl } = this.host;
    if (!this.spare) {
      const t = gl.createTexture()!;
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, t);
      gl.texStorage2D(gl.TEXTURE_2D, 1, gl.RGBA8, 64, 36);
      const b = gl.createFramebuffer()!;
      gl.bindFramebuffer(gl.FRAMEBUFFER, b);
      gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, t, 0);
      this.spare = { t, f: b };
    }
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.spare.f);
    gl.viewport(0, 0, 64, 36);
    this.draw(f, 64, 36);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
  }

  /** Draws the dearest stretch at the screen's own size, out of sight, and looks at the clock. */
  private gauge() {
    const { gl } = this.host;
    const [w, h] = this.host.screen();
    const many = gl.getParameter(gl.SAMPLES) as number;
    const store = (format: number, samples: number) => {
      const b = gl.createRenderbuffer()!;
      gl.bindRenderbuffer(gl.RENDERBUFFER, b);
      gl.renderbufferStorageMultisample(gl.RENDERBUFFER, samples, format, w, h);
      return b;
    };
    const [colour, depth, flat] = [store(gl.RGBA8, many), store(gl.DEPTH_COMPONENT24, many), store(gl.RGBA8, 0)];
    const [from, to] = [gl.createFramebuffer()!, gl.createFramebuffer()!];
    gl.bindFramebuffer(gl.FRAMEBUFFER, to);
    gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.RENDERBUFFER, flat);
    gl.bindFramebuffer(gl.FRAMEBUFFER, from);
    gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.RENDERBUFFER, colour);
    gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.RENDERBUFFER, depth);
    const point = new Uint8Array(4);
    let best = Infinity;
    for (let n = 0; n < 4; n++) {
      const t = performance.now();
      gl.bindFramebuffer(gl.FRAMEBUFFER, from);
      gl.viewport(0, 0, w, h);
      gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
      this.draw(98 + n * 4, w, h);
      gl.bindFramebuffer(gl.READ_FRAMEBUFFER, from);
      gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, to);
      gl.blitFramebuffer(0, 0, w, h, 0, 0, w, h, gl.COLOR_BUFFER_BIT, gl.NEAREST);
      gl.bindFramebuffer(gl.READ_FRAMEBUFFER, to);
      gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, point);
      if (n) best = Math.min(best, performance.now() - t);
      if (n && best > 60) break; // (a very slow one: it is clear enough)
    }
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    for (const b of [colour, depth, flat]) gl.deleteRenderbuffer(b);
    for (const b of [from, to]) gl.deleteFramebuffer(b);
    this.cost = this.measured = Math.max(0.1, best / ((w * h) / 1e6));
  }

  /** How fine the moving picture may be on this chip (a share of the screen's points across): smooth comes before sharp. */
  fine(width: number, height: number) {
    const k = Math.sqrt(TIME / ((this.cost * width * height) / 1e6));
    return k > 0.92 ? 1 : Math.max(0.5, k);
  }
  /** It came too late too often: from now on a little less fine. (Twice at most: some screens never go faster.) */
  ease() {
    if (this.eased++ > 1) return;
    const [w, h] = this.host.screen();
    this.cost = Math.max(this.cost, TIME / ((w * h) / 1e6)) * 1.35;
  }

  /** The camera has come to rest. Once may have been chance: the next time it is as fine as measured again. */
  settled() {
    if (!this.eased || this.strained > 1 || ++this.strained > 1) return;
    this.eased = 0;
    this.cost = this.measured;
  }

  /** Lets the graphics chip's memory go (long out of sight); the files stay. */
  let() {
    const { gl } = this.host;
    if (this.opening) return;
    this.open = false;
    for (const k of this.keys) {
      if (k.pic) gl.deleteTexture(k.pic);
      if (k.near) gl.deleteTexture(k.near);
      k.pic = k.near = undefined;
    }
  }

  draw(f: number, width: number, height: number) {
    const { gl, basis, project, solid, full, ends } = this.host;
    const P = this.programs!;
    const aspect = width / height;
    let i = 0;
    while (i < LAST - 1 && f >= KEYS[i + 1]) i++;
    const s = clamp((f - KEYS[i]) / (KEYS[i + 1] - KEYS[i]));
    const c = this.camera(f);
    const { f: F, r: R, u: U } = basis(c.az, c.el);
    const win = filmWindow(f, aspect);
    const X = c.tan * FILM_ASPECT;
    const mid = [(2 * win.cx - 1) * X, c.rise + (1 - 2 * win.cy) * c.tan];
    const eye: WalkEye = { at: c.at, az: c.az, el: c.el, l: mid[0] - win.w * X, r: mid[0] + win.w * X, b: mid[1] - win.h * c.tan, t: mid[1] + win.h * c.tan, d: 60, px: 0 };
    const vp = project(eye);
    const E = ends();

    const map = (k: number): [number, number, number, number] => {
      if (k === 0) return [1, 1, 0, 0];
      if (k < LAST) {
        const [x0, x1] = this.host.size === "p" ? CUTS[KEYS[k]] : [0, 1];
        return [1 / (x1 - x0), 1, -x0 / (x1 - x0), 0];
      }
      // The photograph sees more than the last frame.
      const { photo: p, last: l, duskCut: d } = E;
      const sx = (l[1] - l[0]) / (p[1] - p[0]) / (d[1] - d[0]);
      return [sx, (l[3] - l[2]) / (p[3] - p[2]), ((l[0] - p[0]) / (p[1] - p[0]) - d[0]) / (d[1] - d[0]), (l[2] - p[2]) / (p[3] - p[2])];
    };
    const [mapA, mapB] = [map(i), map(i + 1)];
    // How many of a picture's points fall on one of the screen's: only the two ends have smaller copies of themselves.
    const across = width / win.w;
    const lod = (k: number, m: number[]) => (k === 0 ? Math.max(0, Math.log2(FIRST_W / across)) : k === LAST ? Math.max(0, Math.log2((DUSK_W[this.host.size] * m[0]) / across)) : 0);
    const org = new Float32Array(6);
    const dir = new Float32Array(18);
    [i, i + 1].forEach((k, n) => {
      const { L, D } = this.views[k];
      const d = [c.at[0] - L[0], c.at[1] - L[1], c.at[2] - L[2]];
      for (let j = 0; j < 3; j++) org[n * 3 + j] = D[j] * d[0] + D[3 + j] * d[1] + D[6 + j] * d[2];
      dir.set(D, n * 9);
    });
    const A = this.keys[i];
    const B = this.keys[i + 1];
    const bind = (unit: number, t: WebGLTexture | undefined, at: WebGLUniformLocation | null) => {
      gl.activeTexture(gl.TEXTURE0 + unit);
      gl.bindTexture(gl.TEXTURE_2D, t ?? null);
      gl.uniform1i(at, unit);
    };
    const ready = (x: Program) => {
      const { u } = x;
      gl.useProgram(x.p);
      bind(0, i === 0 ? E.first : A.pic, u.uPicA);
      bind(1, i + 1 === LAST ? E.dusk : B.pic, u.uPicB);
      bind(2, A.near, u.uNearA);
      bind(3, B.near, u.uNearB);
      gl.uniform3fv(u.uOrg, org);
      gl.uniformMatrix3fv(u.uDir, false, dir);
      gl.uniform2f(u.uHi, data.near[i], data.near[i + 1]);
      gl.uniform4f(u.uMapA, ...mapA);
      gl.uniform4f(u.uMapB, ...mapB);
      gl.uniform2f(u.uLod, lod(i, mapA), lod(i + 1, mapB));
      gl.uniform1f(u.uS, s);
      return u;
    };
    const look = (u: Program["u"]) => {
      gl.uniform3f(u.uF, ...F);
      gl.uniform3f(u.uR, ...R);
      gl.uniform3f(u.uU, ...U);
      gl.uniform4f(u.uEdges, eye.l, eye.r, eye.b, eye.t);
    };

    // The house: first only how near it is, so that nothing hidden is ever coloured.
    const house = solid();
    gl.disable(gl.BLEND);
    gl.disable(gl.CULL_FACE);
    gl.enable(gl.DEPTH_TEST);
    gl.depthMask(true);
    gl.depthFunc(gl.LEQUAL);
    let u = ready(P.model);
    gl.uniformMatrix4fv(u.uVP, false, vp);
    gl.uniform1f(u.uQ, house.q);
    gl.uniform3f(u.uEye, ...c.at);
    gl.bindVertexArray(house.vao);
    gl.colorMask(false, false, false, false);
    gl.drawElements(gl.TRIANGLES, house.count, gl.UNSIGNED_SHORT, 0);
    gl.colorMask(true, true, true, true);
    gl.drawElements(gl.TRIANGLES, house.count, gl.UNSIGNED_SHORT, 0);

    // Ground and sky, where the house leaves them open.
    gl.depthMask(false);
    u = ready(P.open);
    look(u);
    bind(4, this.skies, u.uSkies);
    const columns = data.sky[2];
    const rows = Math.ceil(KEYS.length / columns);
    gl.uniform2f(u.uSkySize, 1 / columns, 1 / rows);
    const place = (k: number) => [(k % columns) / columns, 1 - (Math.floor(k / columns) + 1) / rows];
    gl.uniform4f(u.uSkyAt, place(i)[0], place(i)[1], place(i + 1)[0], place(i + 1)[1]);
    gl.uniform1f(u.uHeight, c.at[1] - GROUND);
    gl.uniform3f(u.uEye, ...c.at);
    gl.bindVertexArray(full());
    gl.drawArrays(gl.TRIANGLES, 0, 3);

    // What grows round it, and the curtains.
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    gl.depthMask(false);
    u = ready(P.grown);
    look(u);
    bind(4, this.tiles, u.uTiles);
    const set = i * tiles.sub + Math.min(tiles.sub - 1, Math.floor(s * tiles.sub));
    gl.uniform2i(u.uSet, (set % tiles.columns) * tiles.w, Math.floor(set / tiles.columns) * tiles.h);
    gl.uniform1f(u.uReach, tiles.reach[i]);
    gl.uniform4f(u.uWin, win.cx, 1 - win.cy, win.w, win.h);
    // (As in the stage's own projection, for a thing at 60 m.)
    const [n0, n1] = [0.4, 390];
    gl.uniform2f(u.uDepth, (n1 + n0) / (n1 - n0), (-2 * n1 * n0) / (n1 - n0));
    gl.bindVertexArray(null);
    gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, tiles.w * tiles.h);
    gl.depthMask(true);

    if (win.h > 1) this.page(win);
    gl.disable(gl.BLEND);
    gl.disable(gl.DEPTH_TEST);
  }

  private page(win: Window) {
    const { gl, full } = this.host;
    const { p, u } = this.programs!.page;
    gl.disable(gl.DEPTH_TEST);
    gl.useProgram(p);
    gl.uniform4f(u.uWin, win.cx, 1 - win.cy, win.w, win.h);
    gl.bindVertexArray(full());
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  }

  dispose() {
    this.closed = true;
    this.abort.abort();
    this.files.clear();
    this.opening = false;
    this.let();
    const { gl } = this.host;
    for (const t of [this.skies, this.tiles, this.spare?.t]) if (t) gl.deleteTexture(t);
    if (this.spare) gl.deleteFramebuffer(this.spare.f);
    for (const { p } of Object.values(this.programs ?? {})) gl.deleteProgram(p);
  }
}
