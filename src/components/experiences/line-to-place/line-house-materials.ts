/*
 * Line House — materials (three.js).
 *
 * One shader carries the house through its three states, by position along the
 * wall (world x): before `lineEnd` it is the drawing (surfaces are the exact
 * page colour and only hide the lines behind them), between `lineEnd` and
 * `formEnd` the white model, after `formEnd` matter. Light is baked (Blender
 * Cycles, white model, two lightmaps): the model and the page share one light.
 * In `plan` mode the house is cut at `cut`: front faces are paper, the insides
 * of cut solids are poché.
 *
 * Output: linear colours, tone-mapped here (Khronos PBR Neutral) except the
 * page, which is written exactly so the canvas meets the HTML page seamlessly.
 */
import * as THREE from "three";

export type Kind = "textured" | "metal" | "flat" | "glass" | "water" | "paper";

export interface SurfaceSpec {
  kind: Kind;
  color?: THREE.Texture;
  rough?: THREE.Texture;
  /** Metres per texture repeat. */
  tile?: number;
  /** Stone courses / boards (metres); 0 = none. */
  block?: [number, number];
  /** Joint width (metres); 0 = none. */
  joint?: number;
  tint?: [number, number, number];
  saturation?: number;
  rotate?: boolean;
  roughness?: [number, number];
  /** Base colour (linear) for metal / flat. */
  base?: [number, number, number];
}

export interface Shared {
  uMode: THREE.IUniform<number>;
  uLineEnd: THREE.IUniform<number>;
  uFormEnd: THREE.IUniform<number>;
  uBlend: THREE.IUniform<number>;
  uCut: THREE.IUniform<number>;
  uPaper: THREE.IUniform<THREE.Color>;
  uPoche: THREE.IUniform<THREE.Color>;
  uModel: THREE.IUniform<THREE.Color>;
  uInk: THREE.IUniform<THREE.Color>;
  uLm: THREE.IUniform<THREE.Texture | null>;
  uLmPaper: THREE.IUniform<THREE.Texture | null>;
  uLmNorm: THREE.IUniform<THREE.Vector3>;
  uSunDir: THREE.IUniform<THREE.Vector3>;
  uExposure: THREE.IUniform<number>;
  uLineAlpha: THREE.IUniform<number>;
}

export const MODE = { model: 0, plan: 1 } as const;

export function createShared(): Shared {
  return {
    uMode: { value: MODE.model },
    uLineEnd: { value: -1e4 },
    uFormEnd: { value: -1e4 },
    uBlend: { value: 0.6 },
    uCut: { value: 1.65 },
    uPaper: { value: new THREE.Color("#f5f1e9") },
    uPoche: { value: new THREE.Color("#2a231e") },
    uModel: { value: new THREE.Color("#f7f3ec") },
    uInk: { value: new THREE.Color("#7d6139") },
    uLm: { value: null },
    uLmPaper: { value: null },
    uLmNorm: { value: new THREE.Vector3(1, 1, 1) },
    uSunDir: { value: new THREE.Vector3(0, 1, 0) },
    uExposure: { value: 1 },
    uLineAlpha: { value: 1 },
  };
}

const COMMON = /* glsl */ `
uniform int uMode;
uniform float uLineEnd;
uniform float uFormEnd;
uniform float uBlend;
uniform float uCut;
uniform vec3 uPaper;
uniform vec3 uPoche;
uniform vec3 uModel;
uniform vec3 uSunDir;
uniform float uExposure;

float luma(vec3 c) { return dot(c, vec3(0.2126, 0.7152, 0.0722)); }

vec3 hash3(vec2 p) {
  vec3 q = vec3(dot(p, vec2(127.1, 311.7)), dot(p, vec2(269.5, 183.3)), dot(p, vec2(419.2, 371.9)));
  return fract(sin(q) * 43758.5453);
}

// Khronos PBR Neutral: colours below the shoulder are left as they are.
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

// The sky the house reflects (the bake used Blender's Nishita sky and a sun).
vec3 sky(vec3 d) {
  float h = d.y;
  vec3 zenith = vec3(0.30, 0.42, 0.60);
  vec3 horizon = vec3(0.86, 0.85, 0.82);
  vec3 ground = vec3(0.62, 0.58, 0.52);
  vec3 c = h > 0.0 ? mix(horizon, zenith, pow(h, 0.55)) : mix(horizon, ground, pow(-h, 0.35));
  float s = max(dot(d, uSunDir), 0.0);
  return c + vec3(1.0, 0.93, 0.82) * (pow(s, 900.0) * 40.0 + pow(s, 16.0) * 0.5);
}

// 0 in the drawing, 1 once the model has formed, and 1 again once it is matter.
float formOf(float x) { return smoothstep(uLineEnd - uBlend, uLineEnd + uBlend, x); }
float matterOf(float x) { return smoothstep(uFormEnd - uBlend, uFormEnd + uBlend, x); }
`;

const VERTEX = /* glsl */ `
attribute vec2 uv1;
varying vec3 vWorld;
varying vec3 vNormalW;
varying vec2 vUv;
varying vec2 vUv1;
void main() {
  vec4 w = modelMatrix * vec4(position, 1.0);
  vWorld = w.xyz;
  vNormalW = normalize(mat3(modelMatrix) * normal);
  vUv = uv;
  vUv1 = uv1;
  gl_Position = projectionMatrix * viewMatrix * w;
}
`;

const FRAGMENT = /* glsl */ `
${COMMON}
uniform sampler2D uLm;
uniform sampler2D uLmPaper;
uniform vec3 uLmNorm;
uniform sampler2D uColorMap;
uniform sampler2D uRoughMap;
uniform float uTile;
uniform vec2 uBlock;
uniform float uJoint;
uniform vec3 uTint;
uniform float uSat;
uniform vec2 uRough;
uniform vec3 uBase;
varying vec3 vWorld;
varying vec3 vNormalW;
varying vec2 vUv;
varying vec2 vUv1;

void write(vec3 linear, float alpha) {
  gl_FragColor = vec4(linear, alpha);
  #include <colorspace_fragment>
  // Plan: the inside of a cut solid (a back face) wins against a face in the
  // same plane (a wall's footing on the page, the cabinet on its plinth).
  // ~3 mm: wins exact ties, never a real step (the rug is 15 mm).
  gl_FragDepth = gl_FragCoord.z - ((uMode == 1 && !gl_FrontFacing) ? 3e-6 : 0.0);
}

// Irradiance from the bake, normalised so the fully lit page reads 1.
vec3 light() {
  #if defined(KIND_GLASS) || defined(KIND_WATER)
  return vec3(1.0);
  #else
  return texture2D(uLm, vUv1).rgb * uLmNorm;
  #endif
}

// The white model: the bake's light, mostly neutral, shadows warmed towards the page.
vec3 modelShade(vec3 lm) {
  float g = luma(lm);
  vec3 shade = mix(vec3(g), lm, 0.35);
  vec3 warm = mix(vec3(0.93, 0.88, 0.82), vec3(1.0), smoothstep(0.15, 0.95, g));
  return uModel * shade * warm;
}

vec3 specular(vec3 n, vec3 f0, float rough) {
  vec3 v = normalize(cameraPosition - vWorld);
  vec3 r = reflect(-v, n);
  float nv = clamp(dot(n, v), 0.0, 1.0);
  vec3 fres = f0 + (1.0 - f0) * pow(1.0 - nv, 5.0) * (1.0 - rough);
  vec3 env = mix(sky(r), vec3(0.62, 0.62, 0.6), rough * rough);
  return env * fres;
}

vec3 matterShade(vec3 lm, vec3 n) {
  #if defined(KIND_TEXTURED)
  vec2 uvm = vec2(vUv.x, 1.0 - vUv.y); // Blender's UVMap, in metres
  vec2 cells = uvm / uBlock;
  vec3 rnd = hash3(floor(cells));
  vec2 tuv = uvm / uTile + rnd.xy;
  #ifdef ROTATE
  tuv = vec2(-tuv.y, tuv.x);
  #endif
  vec3 albedo = texture2D(uColorMap, tuv).rgb;
  albedo = mix(vec3(luma(albedo)), albedo, uSat) * uTint * (0.95 + 0.09 * rnd.z);
  if (uJoint > 0.0) {
    // A joint thinner than a pixel is drawn as a fainter pixel-wide line.
    vec2 f = fract(cells);
    vec2 dm = min(f, 1.0 - f) * uBlock;
    float d = min(dm.x, dm.y);
    float px = max(fwidth(uvm.x), fwidth(uvm.y));
    float w = max(uJoint, px);
    float j = (1.0 - smoothstep(0.5 * w, 1.5 * w, d)) * clamp(uJoint / px, 0.0, 1.0);
    albedo *= mix(vec3(1.0), vec3(0.74, 0.72, 0.7), j);
  }
  float rough = mix(uRough.x, uRough.y, texture2D(uRoughMap, tuv).r);
  // The bake's light keeps only part of its colour (warm sun, blue sky): the
  // stone's own colour should lead, as it does in the AgX render.
  vec3 lmc = mix(vec3(luma(lm)), lm, 0.35);
  return albedo * lmc + specular(n, vec3(0.04), rough) * 0.5 * smoothstep(0.2, 0.9, luma(lm));
  #elif defined(KIND_METAL)
  float sun = smoothstep(0.55, 0.95, luma(lm));
  vec3 v = normalize(cameraPosition - vWorld);
  vec3 h = normalize(uSunDir + v);
  float glint = pow(max(dot(n, h), 0.0), 60.0) * sun;
  return uBase * lm * 0.35 + specular(n, uBase, uRough.y) * (0.45 + 0.55 * luma(lm)) + uBase * glint * 1.5;
  #elif defined(KIND_FLAT)
  return uBase * mix(vec3(luma(lm)), lm, 0.35);
  #else
  return vec3(0.0);
  #endif
}

void main() {
  vec3 n = normalize(vNormalW);
  if (!gl_FrontFacing) n = -n;

  #ifdef KIND_PAPER
  // The page. Only the sun's shadow is drawn, as a light warm wash: the sky's
  // gentle occlusion would tint the whole sheet. None under the drawing.
  if (uMode == 1) { write(uPaper, 1.0); return; }
  float g = luma(texture2D(uLmPaper, vUv1).rgb * uLmNorm);
  float shadow = 1.0 - smoothstep(0.5, 0.88, g);
  vec2 edge = min(vUv1, 1.0 - vUv1);
  shadow *= smoothstep(0.0, 0.06, min(edge.x, edge.y)) * formOf(vWorld.x - 2.5);
  write(uPaper * (1.0 - shadow * vec3(0.15, 0.17, 0.2)), 1.0);
  return;
  #endif

  if (uMode == 1) {
    // Plan: cut at uCut. Insides of cut solids are poché; the rest is paper.
    if (vWorld.y > uCut) discard;
    #ifdef KIND_GLASS
    if (gl_FrontFacing) discard;
    #endif
    write(gl_FrontFacing ? uPaper : uPoche, 1.0);
    return;
  }

  float form = formOf(vWorld.x);
  float matter = matterOf(vWorld.x);
  vec3 lm = light() * uExposure;

  #if defined(KIND_GLASS)
  vec3 v = normalize(cameraPosition - vWorld);
  float nv = abs(dot(n, v));
  float fres = 0.04 + 0.96 * pow(1.0 - nv, 5.0);
  vec3 refl = sky(reflect(-v, n));
  float a = mix(0.0, mix(0.12, 0.9, fres), matter);
  a = max(a, (form - matter) * 0.06);
  write(neutral(mix(vec3(0.93, 0.93, 0.9), refl, matter)), a);
  return;
  #elif defined(KIND_WATER)
  vec3 v = normalize(cameraPosition - vWorld);
  float nv = clamp(dot(n, v), 0.0, 1.0);
  float fres = 0.02 + 0.98 * pow(1.0 - nv, 5.0);
  vec3 deep = vec3(0.07, 0.1, 0.098);
  vec3 water = mix(deep, sky(reflect(-v, n)), clamp(fres + 0.08, 0.0, 1.0));
  vec3 white = uModel * vec3(0.9, 0.92, 0.92);
  vec3 lit = mix(white, water, matter);
  write(mix(uPaper, neutral(lit), form), 1.0);
  return;
  #else
  vec3 lit = mix(modelShade(lm), matterShade(lm, n), matter);
  write(mix(uPaper, neutral(lit), form), 1.0);
  #endif
}
`;

export function surfaceMaterial(shared: Shared, spec: SurfaceSpec): THREE.ShaderMaterial {
  const defines: Record<string, string> = { [`KIND_${spec.kind.toUpperCase()}`]: "" };
  if (spec.rotate) defines.ROTATE = "";
  const material = new THREE.ShaderMaterial({
    name: spec.kind,
    defines,
    uniforms: {
      ...shared,
      uColorMap: { value: spec.color ?? null },
      uRoughMap: { value: spec.rough ?? null },
      uTile: { value: spec.tile ?? 1 },
      uBlock: { value: new THREE.Vector2(...(spec.block ?? [1e4, 1e4])) },
      uJoint: { value: spec.joint ?? 0 },
      uTint: { value: new THREE.Vector3(...(spec.tint ?? [1, 1, 1])) },
      uSat: { value: spec.saturation ?? 1 },
      uRough: { value: new THREE.Vector2(...(spec.roughness ?? [0.5, 0.5])) },
      uBase: { value: new THREE.Vector3(...(spec.base ?? [0.8, 0.8, 0.8])) },
    },
    vertexShader: VERTEX,
    fragmentShader: FRAGMENT,
    side: spec.kind === "paper" || spec.kind === "water" ? THREE.FrontSide : THREE.DoubleSide,
    transparent: spec.kind === "glass",
    depthWrite: spec.kind !== "glass",
    // Surfaces sit a hair behind their own edges, so the drawing's lines win.
    polygonOffset: true,
    polygonOffsetFactor: 1,
    polygonOffsetUnits: 1,
  });
  return material;
}

/*
 * Lines: the drawing. Full ink in the drawing, a faint trace on the white
 * model, gone in matter. In plan mode, cut like the model; `dash` (metres)
 * draws overhead lines.
 */
const LINE_VERTEX = /* glsl */ `
attribute float lineDistance;
varying vec3 vWorld;
varying float vDist;
void main() {
  vec4 w = modelMatrix * vec4(position, 1.0);
  vWorld = w.xyz;
  vDist = lineDistance;
  gl_Position = projectionMatrix * viewMatrix * w;
}
`;

const LINE_FRAGMENT = /* glsl */ `
${COMMON}
uniform vec3 uInk;
uniform float uOpacity;
uniform float uDash;
uniform float uLineAlpha;
uniform bool uPlanOnly;
uniform bool uClip;
varying vec3 vWorld;
varying float vDist;
void main() {
  float a;
  if (uMode == 1) {
    if (uClip && vWorld.y > uCut + 0.002) discard;
    a = 1.0;
  } else {
    if (uPlanOnly) discard;
    a = mix(1.0, 0.22, formOf(vWorld.x)) * (1.0 - matterOf(vWorld.x));
  }
  if (uDash > 0.0 && mod(vDist, uDash * 1.6) > uDash) discard;
  gl_FragColor = vec4(uInk, a * uOpacity * uLineAlpha);
  #include <colorspace_fragment>
}
`;

export function lineMaterial(
  shared: Shared,
  { opacity = 1, dash = 0, planOnly = false, clip = true, ink }: { opacity?: number; dash?: number; planOnly?: boolean; clip?: boolean; ink?: THREE.Color } = {},
): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    uniforms: {
      ...shared,
      uInk: ink ? { value: ink } : shared.uInk,
      uOpacity: { value: opacity },
      uDash: { value: dash },
      uPlanOnly: { value: planOnly },
      uClip: { value: clip },
    },
    vertexShader: LINE_VERTEX,
    fragmentShader: LINE_FRAGMENT,
    transparent: true,
    depthWrite: false,
    depthTest: !planOnly,
  });
}
