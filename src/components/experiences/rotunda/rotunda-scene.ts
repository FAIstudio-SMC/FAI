/*
 * The Rotunda — WebGL scene (loaded on demand).
 *
 * The visitor stands inside a round, limewashed room. An arched door is cut
 * into the page; scrolling walks through it, follows one patch of sunlight
 * around the room from morning to evening and steps back out at dusk.
 *
 * Direction: a single GSAP timeline scrubbed by ScrollTrigger acts as the
 * director (the pattern of Codrops' cinematic scroll tutorials). The camera rig
 * is expressed in the room's own terms: the wall the visitor faces, how far
 * from it they stand, eye height, and a lens shift that keeps verticals
 * vertical, as an architectural photographer would. Where a photograph is taller
 * than the frame (the double-height hall), the camera climbs it rather than
 * tilting up.
 *
 * Light: shading in linear light with a soft highlight shoulder. One square of
 * sun from a lantern in the dome, its sides leaning with the hour, lights wall and
 * prints alike; every mounted work casts its shadow along the sun's direction;
 * the floor is laid in concentric stone courses. The page
 * around the door is drawn in the exact page colour, so the installation
 * begins and ends as part of the page.
 *
 * Art direction (placement, framing, hours, light): rotunda-installation.ts.
 */
import * as THREE from "three";

import { gsap, ScrollTrigger } from "@/lib/gsap";
import { getPointer, subscribePointer } from "@/lib/pointer";

import { BEATS, HANG, ROOM, type Beat, type Hang } from "./rotunda-installation";

export interface RotundaImage {
  url: string;
  /** Natural width / height of the photograph. */
  aspect: number;
  /** Crop focus (0–1 from the top-left), used if a print's proportion differs. */
  focus: [number, number];
}

export interface RotundaFrame {
  /** Room whose label is shown, −1 for none. */
  room: number;
  /** 0 outside the room, 1 inside (overlay opacity). */
  inside: number;
  /** Hour of the day, 6.5 → 20.75. */
  hour: number;
  /** The entrance text, carried with the page as the visitor walks towards it. */
  facade: { x: number; y: number; k: number; opacity: number };
  /** Key plan: camera position and direction (in room radii), sun azimuth and strength. */
  plan: { x: number; z: number; yaw: number; halfFov: number; sun: number; sunAmount: number };
}

export interface RotundaSceneOptions {
  canvas: HTMLCanvasElement;
  /** The scroll track: the installation is pinned while it passes. */
  track: HTMLElement;
  /** The entrance text, laid out by CSS on the page around the door. */
  facade: HTMLElement;
  images: RotundaImage[];
  onFrame: (frame: RotundaFrame) => void;
}

export interface RotundaScene {
  /** Attach to the scroll (call once the track has its installation height). */
  start: () => void;
  dispose: () => void;
}

type Triple = readonly [number, number, number];

const R = ROOM.radius;
const DEG = Math.PI / 180;
const HW = ROOM.door.halfWidth;
const SPRING = ROOM.door.spring;
const ARCH_TOP = SPRING + HW;
/** The wall's inner face at the door's jambs, and the page (outer face). */
const INNER_Z = R - 0.12;
const OUTER_Z = INNER_Z + ROOM.reveal;

// Surface colours, sRGB 0–1 (the shaders linearise them).
const PAGE: Triple = [245 / 255, 241 / 255, 233 / 255]; // --c-ivory
const LIMEWASH: Triple = [0.93, 0.905, 0.86];
const DOME: Triple = [0.985, 0.975, 0.955];
const STONE: Triple = [0.8, 0.76, 0.7];
const BRONZE: Triple = [0.58, 0.45, 0.26];
const WALNUT: Triple = [0.36, 0.24, 0.16];

// Light through the day, linear. Index: warmth 0 (morning) → 1 (evening).
const SUN: [number, Triple][] = [
  [0, [0.72, 0.72, 0.68]],
  [0.25, [0.78, 0.75, 0.68]],
  [0.6, [0.78, 0.67, 0.51]],
  [1, [0.86, 0.6, 0.36]],
];
const AMBIENT: [number, Triple][] = [
  [0, [0.66, 0.645, 0.61]],
  [0.25, [0.73, 0.69, 0.63]],
  [0.6, [0.7, 0.635, 0.54]],
  [1, [0.6, 0.515, 0.42]],
];
/** After sunset: the room keeps a little warmth from the stone. */
const DUSK: Triple = [0.36, 0.32, 0.29];

/** Overall pacing and composition. */
const TUNE = {
  /** Vertical field of view, landscape and portrait. */
  fov: { wide: 40, tall: 50 },
  /** Share of the frame height taken by the door at the start. */
  door: { wide: 0.44, tall: 0.3 },
  /** Where the door sits at the start (NDC: x right, y up). */
  doorAt: { wide: [0.28, -0.02], tall: [0, -0.34] },
  /** Inside, the works sit a little above centre, leaving the floor to the label. */
  insideY: { wide: 0.05, tall: 0.16 },
  /** Pointer: a slight turn of the head (radians) and change of eye height (m). */
  nudge: { yaw: 0.022, eye: 0.05 },
  /** Distance limits when framing a work (metres). */
  frame: { min: 1.6, max: 11 },
  /**
   * Landscape frames: the band of the width the works keep to, clear of the
   * gallery label (lower left) and the clock and plan (lower right), as shares
   * of the frame width. The works sit at its centre, a little right of the axis.
   */
  band: { left: 0.34, right: 0.77 },
};

/* ---------------------------------------------------------------- GLSL --- */

const VERTEX = /* glsl */ `
  varying vec3 vWorld;
  varying vec3 vNormal;
  varying vec2 vUv;
  void main() {
    vec4 world = modelMatrix * vec4(position, 1.0);
    vWorld = world.xyz;
    vNormal = mat3(modelMatrix) * normal;
    vUv = uv;
    gl_Position = projectionMatrix * viewMatrix * world;
  }
`;

const COMMON = /* glsl */ `
  #define PI 3.141592653589793
  uniform float uRadius;
  uniform vec4 uSun;          // azimuth, height, half width, half height (m)
  uniform float uSunSlant;
  uniform float uSunAmount;
  uniform vec3 uSunColor;
  uniform vec3 uAmbient;
  uniform vec3 uDoorLight;
  uniform float uExposure;
  uniform vec2 uResolution;
  uniform float uVignette;

  float wrapPi(float a) { return mod(a + PI, 2.0 * PI) - PI; }
  float azimuth(vec3 p) { return atan(p.x, -p.z); }
  vec3 toLinear(vec3 c) { return pow(c, vec3(2.2)); }

  float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
  float noise(vec2 p) {
    vec2 i = floor(p);
    vec2 f = fract(p);
    vec2 u = f * f * (3.0 - 2.0 * f);
    return mix(mix(hash(i), hash(i + vec2(1.0, 0.0)), u.x), mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), u.x), u.y);
  }
  float fbm(vec2 p) {
    float v = 0.0;
    float a = 0.5;
    for (int i = 0; i < 4; i++) {
      v += a * noise(p);
      p = p * 2.03 + 17.0;
      a *= 0.5;
    }
    return v;
  }

  // The square of sun from the lantern: a rectangle in (arc length, height)
  // whose sides lean with the sun's direction, with the narrow penumbra of real
  // sunlight (a few cm) and a faint glow scattered by the plaster around it.
  float sunPatch(float theta, float y) {
    vec2 d = vec2(wrapPi(theta - uSun.x) * uRadius, y - uSun.y);
    d.x -= d.y * tan(uSunSlant);
    const float corner = 0.1;
    vec2 q = abs(d) - uSun.zw + corner;
    float sd = length(max(q, 0.0)) + min(max(q.x, q.y), 0.0) - corner;
    float core = 1.0 - smoothstep(-0.035, 0.035, sd);
    float glow = exp(-max(sd, 0.0) * 3.0) * (1.0 - core) * 0.05;
    return (core + glow) * uSunAmount;
  }

  // Daylight through the open door, strongest close to it.
  vec3 doorSpill(vec3 p) {
    vec3 d = p - vec3(0.0, 1.4, uRadius);
    return uDoorLight * exp(-dot(d, d) / 7.0);
  }

  vec3 finish(vec3 c) {
    c *= uExposure;
    // A soft shoulder: sunlit plaster glows instead of clipping to flat white.
    vec3 over = max(c - 0.8, 0.0);
    c = min(c, vec3(0.8)) + 0.2 * (1.0 - exp(-over / 0.2));
    vec2 q = gl_FragCoord.xy / uResolution - 0.5;
    c *= 1.0 - uVignette * dot(q, q);
    return pow(max(c, vec3(0.0)), vec3(1.0 / 2.2));
  }
`;

const WALL = /* glsl */ `
  uniform vec3 uWallColor;
  uniform vec3 uDomeColor;
  uniform float uDome;
  uniform vec2 uDoor;           // half width, spring height
  uniform vec4 uRects[10];      // per mounted work: azimuth, centre height, half width, half height
  uniform float uDepths[10];    // how far it stands off the wall (negative: arch-topped)
  uniform int uRectCount;
  varying vec3 vWorld;

  float sdBox(vec2 p, vec2 b) {
    vec2 d = abs(p) - b;
    return length(max(d, 0.0)) + min(max(d.x, d.y), 0.0);
  }

  // A work's outline: a rectangle, or one whose top is a semicircle of its width.
  float sdWork(vec2 p, vec2 b, bool arch) {
    if (!arch) return sdBox(p, b);
    float spring = b.y - b.x;
    float body = sdBox(p - vec2(0.0, (spring - b.y) * 0.5), vec2(b.x, (spring + b.y) * 0.5));
    return min(body, length(p - vec2(0.0, spring)) - b.x);
  }

  void main() {
    vec3 p = vWorld;
    // The door, cut through the wall.
    if (p.z > 0.0 && abs(p.x) < uDoor.x && (p.y < uDoor.y || length(vec2(p.x, p.y - uDoor.y)) < uDoor.x)) discard;
    float theta = azimuth(p);

    // Limewash: soft clouds of tone and the drag of the brush, seamless around the room.
    float cz = cos(theta);
    float m = mix(fbm(vec2(p.z * 0.42, p.y * 0.55)), fbm(vec2(p.x * 0.42, p.y * 0.55)), cz * cz);
    float strokes = mix(noise(vec2(p.z * 1.6, p.y * 5.0)), noise(vec2(p.x * 1.6, p.y * 5.0)), cz * cz);
    vec3 albedo = toLinear(uWallColor) * (0.88 + 0.17 * smoothstep(0.2, 0.8, m) + 0.035 * strokes);

    float ao = mix(0.62, 1.0, smoothstep(0.0, 1.4, p.y));
    float sun = sunPatch(theta, p.y);
    // Shadows fall along the sun: down, and sideways as the patch's sides lean.
    vec2 fall = vec2(tan(uSunSlant), 1.0) * 1.6;
    float shadow = 1.0;
    float occlusion = 1.0;
    for (int i = 0; i < 10; i++) {
      if (i >= uRectCount) break;
      vec4 r = uRects[i];
      float depth = abs(uDepths[i]);
      bool arch = uDepths[i] < 0.0;
      vec2 q = vec2(wrapPi(theta - r.x) * uRadius, p.y - r.y);
      // Light falls from the lantern: each work casts a soft shadow below itself.
      float sd = sdWork(q + fall * depth, r.zw, arch);
      shadow *= 1.0 - 0.62 * (1.0 - smoothstep(-0.02, 0.03 + depth * 2.4, sd));
      float od = sdWork(q, r.zw, arch);
      occlusion *= 1.0 - 0.2 * (1.0 - smoothstep(0.0, 0.04 + depth * 1.4, od));
    }
    vec3 light = uAmbient * ao * occlusion + uSunColor * sun * shadow + doorSpill(p);
    vec3 color = albedo * light;
    // The wall rises into the light under the dome.
    color = mix(color, toLinear(uDomeColor) * uDome, smoothstep(4.4, 8.8, p.y));
    gl_FragColor = vec4(finish(color), 1.0);
  }
`;

const FLOOR = /* glsl */ `
  uniform vec3 uStone;
  uniform vec3 uInlay;
  uniform vec4 uLean;          // leaning work: azimuth, gap at its foot, half width
  varying vec3 vWorld;

  float lineMask(float d, float width) {
    float px = max(fwidth(d), 1e-4);
    return (1.0 - smoothstep(width, width + px * 1.5, d)) * clamp(width * 3.0 / px, 0.0, 1.0);
  }

  void main() {
    vec2 xz = vWorld.xz;
    float r = length(xz);
    float theta = atan(xz.x, -xz.y);
    vec3 albedo = toLinear(uStone);
    albedo *= 0.93 + 0.1 * fbm(vec2(xz.x * 0.7 + xz.y * 0.25, xz.y * 1.1 - xz.x * 0.3));

    // Concentric courses of stone, radial joints staggered course to course.
    float ring1 = 2.35;
    float ring2 = 4.7;
    float n = r < ring1 ? 6.0 : (r < ring2 ? 12.0 : 24.0);
    float seg = 2.0 * PI / n;
    float stagger = r < ring1 ? 0.0 : (r < ring2 ? 0.5 : 0.25);
    float a = mod(theta / seg + stagger, 1.0);
    float radial = min(a, 1.0 - a) * seg * r;
    float concentric = min(abs(r - ring1), abs(r - ring2));
    float joints = max(lineMask(concentric, 0.005), r > 0.4 ? lineMask(radial, 0.005) : 0.0);
    albedo *= 1.0 - 0.2 * joints;
    // A bronze ring inlaid beneath the oculus.
    albedo = mix(albedo, toLinear(uInlay), lineMask(abs(r - 1.05), 0.012));

    float ao = mix(0.58, 1.0, smoothstep(0.0, 1.3, uRadius - r));
    // The leaning work: a contact shadow along its foot and in the wedge behind it.
    float lateral = abs(wrapPi(theta - uLean.x)) * r;
    float front = (uRadius - uLean.y) - r;
    float across = 1.0 - smoothstep(uLean.z - 0.1, uLean.z + 0.22, lateral);
    float lean = across * (front < 0.0 ? 0.55 : 0.42 * (1.0 - smoothstep(0.0, 0.35, front)));
    // Sunlight bounced from the wall onto the floor below the patch.
    vec2 foot = vec2(sin(uSun.x), -cos(uSun.x)) * (uRadius - 0.9);
    float bounce = exp(-dot(xz - foot, xz - foot) / 4.5) * uSunAmount * 0.32;

    vec3 light = uAmbient * ao * (1.0 - lean) + uSunColor * bounce + doorSpill(vec3(xz.x, 0.0, xz.y));
    gl_FragColor = vec4(finish(albedo * light), 1.0);
  }
`;

const PRINT = /* glsl */ `
  uniform sampler2D uMap;
  uniform vec2 uSize;           // metres
  uniform float uImageAspect;
  uniform vec2 uFocus;
  uniform float uArch;
  varying vec2 vUv;
  varying vec3 vWorld;

  void main() {
    // Cover crop with a focal point, as object-fit/object-position.
    float planeAspect = uSize.x / uSize.y;
    vec2 ratio = vec2(min(planeAspect / uImageAspect, 1.0), min(uImageAspect / planeAspect, 1.0));
    vec2 uv = vUv * ratio + (1.0 - ratio) * uFocus;
    // A matte print: the deepest blacks lift a little.
    vec3 albedo = toLinear(texture2D(uMap, uv).rgb) * 0.96 + 0.006;

    float sun = sunPatch(azimuth(vWorld), vWorld.y);
    vec3 color = albedo * (uAmbient * 0.9 + uSunColor * sun) * 0.82;
    // Out of the sun, colour recedes a little.
    float lum = dot(color, vec3(0.2126, 0.7152, 0.0722));
    color = mix(vec3(lum), color, 0.78 + 0.22 * clamp(sun, 0.0, 1.0));

    float alpha = 1.0;
    if (uArch > 0.5) {
      // Arch-topped print: a semicircle of the print's width above the spring line.
      vec2 m = vec2((vUv.x - 0.5) * uSize.x, (vUv.y - 1.0) * uSize.y + uSize.x * 0.5);
      float d = m.y > 0.0 ? length(m) - uSize.x * 0.5 : abs(m.x) - uSize.x * 0.5;
      float aa = max(fwidth(d), 1e-4);
      alpha = 1.0 - smoothstep(-aa, aa, d);
      if (alpha <= 0.0) discard;
    }
    gl_FragColor = vec4(finish(color), alpha);
  }
`;

const LEDGE = /* glsl */ `
  uniform vec3 uWalnut;
  varying vec3 vWorld;
  varying vec3 vNormal;
  void main() {
    float theta = azimuth(vWorld);
    vec3 albedo = toLinear(uWalnut) * (0.86 + 0.24 * noise(vec2(theta * uRadius * 3.0, vWorld.y * 90.0)));
    float top = smoothstep(0.5, 0.9, normalize(vNormal).y);
    float sun = sunPatch(theta, vWorld.y + 0.3) * mix(0.35, 1.0, top);
    vec3 light = uAmbient * mix(0.75, 1.05, top) + uSunColor * sun;
    gl_FragColor = vec4(finish(albedo * light), 1.0);
  }
`;

const REVEAL = /* glsl */ `
  uniform vec3 uPage;
  uniform vec3 uWallColor;
  uniform vec2 uDepthRange;     // inner and outer face (z)
  varying vec3 vWorld;
  varying vec3 vNormal;
  void main() {
    // The thickness of the wall: interior shade inside, daylight towards the page.
    float t = clamp((vWorld.z - uDepthRange.x) / (uDepthRange.y - uDepthRange.x), 0.0, 1.0);
    vec3 inside = toLinear(uWallColor) * (uAmbient * 0.85 + uDoorLight * 0.5);
    vec3 outside = toLinear(uPage) * 0.9 / max(uExposure, 0.01);
    vec3 color = mix(inside, outside, smoothstep(0.0, 1.0, t));
    // The soffit of the arch, facing down, is a little darker than the jambs.
    color *= 1.0 - 0.1 * smoothstep(0.0, 0.8, -normalize(vNormal).y);
    gl_FragColor = vec4(finish(color), 1.0);
  }
`;

const PAGE_FRAGMENT = /* glsl */ `
  uniform vec3 uPage;
  void main() { gl_FragColor = vec4(uPage, 1.0); }
`;

/* ------------------------------------------------------------ geometry --- */

/** A print following the curve of the wall, standing `inset` metres off it. */
function curvedPrint(theta: number, bottom: number, w: number, h: number, inset: number) {
  const radius = R - inset;
  const segments = 40;
  const positions: number[] = [];
  const normals: number[] = [];
  const uvs: number[] = [];
  const index: number[] = [];
  for (let i = 0; i <= segments; i++) {
    const u = i / segments;
    const a = theta + ((u - 0.5) * w) / radius;
    const x = Math.sin(a) * radius;
    const z = -Math.cos(a) * radius;
    positions.push(x, bottom, z, x, bottom + h, z);
    normals.push(-Math.sin(a), 0, Math.cos(a), -Math.sin(a), 0, Math.cos(a));
    uvs.push(u, 0, u, 1);
    if (i < segments) {
      const k = i * 2;
      index.push(k, k + 2, k + 1, k + 1, k + 2, k + 3);
    }
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute("normal", new THREE.Float32BufferAttribute(normals, 3));
  geometry.setAttribute("uv", new THREE.Float32BufferAttribute(uvs, 2));
  geometry.setIndex(index);
  return geometry;
}

/** A flat print leaning back against the wall, its foot `baseGap` metres out. */
function leaningPrint(theta: number, base: number, w: number, h: number, baseGap: number, topGap: number) {
  const lean = Math.asin((baseGap - topGap) / h);
  const geometry = new THREE.PlaneGeometry(w, h);
  geometry.translate(0, h / 2, 0);
  geometry.rotateX(-lean);
  geometry.rotateY(-theta);
  const along = R - baseGap;
  geometry.translate(Math.sin(theta) * along, base, -Math.cos(theta) * along);
  return geometry;
}

/** The walnut ledge: a shallow ring segment against the wall. */
function ledgeGeometry(theta: number) {
  const { y, thickness, depth, width } = ROOM.ledge;
  const half = width / 2 / R;
  const steps = 24;
  const shape = new THREE.Shape();
  // Shape space: (x, −z), extruded upwards after rotation.
  for (let i = 0; i <= steps; i++) {
    const a = theta - half + (2 * half * i) / steps;
    if (i === 0) shape.moveTo(Math.sin(a) * R, Math.cos(a) * R);
    else shape.lineTo(Math.sin(a) * R, Math.cos(a) * R);
  }
  for (let i = steps; i >= 0; i--) {
    const a = theta - half + (2 * half * i) / steps;
    shape.lineTo(Math.sin(a) * (R - depth), Math.cos(a) * (R - depth));
  }
  const geometry = new THREE.ExtrudeGeometry(shape, { depth: thickness, bevelEnabled: false, curveSegments: 1 });
  geometry.rotateX(-Math.PI / 2);
  geometry.translate(0, y - thickness, 0);
  return geometry;
}

/** The door's outline in the page plane: left jamb up, over the arch, right jamb down. */
function doorOutline() {
  const points: { x: number; y: number; nx: number; ny: number }[] = [];
  const jamb = 8;
  const arc = 48;
  for (let i = 0; i <= jamb; i++) points.push({ x: -HW, y: (SPRING * i) / jamb, nx: 1, ny: 0 });
  for (let i = 1; i < arc; i++) {
    const a = Math.PI - (Math.PI * i) / arc;
    points.push({ x: Math.cos(a) * HW, y: SPRING + Math.sin(a) * HW, nx: -Math.cos(a), ny: -Math.sin(a) });
  }
  for (let i = jamb; i >= 0; i--) points.push({ x: HW, y: (SPRING * i) / jamb, nx: -1, ny: 0 });
  return points;
}

/** The arch's reveal: the thickness of the wall, from its inner face to the page. */
function revealGeometry() {
  const positions: number[] = [];
  const normals: number[] = [];
  const index: number[] = [];
  doorOutline().forEach(({ x, y, nx, ny }, i, all) => {
    positions.push(x, y, INNER_Z, x, y, OUTER_Z);
    normals.push(nx, ny, 0, nx, ny, 0);
    if (i < all.length - 1) {
      const k = i * 2;
      index.push(k, k + 1, k + 2, k + 1, k + 3, k + 2);
    }
  });
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute("normal", new THREE.Float32BufferAttribute(normals, 3));
  geometry.setIndex(index);
  return geometry;
}

/** The page around the door: a large plane with the arch cut out of it. */
function pageGeometry() {
  const shape = new THREE.Shape();
  shape.moveTo(-60, -40);
  shape.lineTo(60, -40);
  shape.lineTo(60, 40);
  shape.lineTo(-60, 40);
  shape.lineTo(-60, -40);
  const hole = new THREE.Path();
  hole.moveTo(-HW, 0);
  hole.lineTo(-HW, SPRING);
  hole.absarc(0, SPRING, HW, Math.PI, 0, true);
  hole.lineTo(HW, 0);
  hole.lineTo(-HW, 0);
  shape.holes.push(hole);
  const geometry = new THREE.ShapeGeometry(shape, 64);
  geometry.translate(0, 0, OUTER_Z);
  return geometry;
}

/** Vertical extent of a mounted work (metres). */
function span(hang: Hang): [number, number] {
  switch (hang.mount) {
    case "ledge":
      return [hang.y - ROOM.ledge.thickness, hang.y + hang.height];
    case "lean":
      return [hang.y, hang.y + hang.height];
    default:
      return [hang.y - hang.height / 2, hang.y + hang.height / 2];
  }
}

/* ---------------------------------------------------------------- rig ---- */

interface State {
  // Camera: the wall it faces (azimuth), distance from that wall, lateral
  // offset, eye height, height held at the centre and at what distance, real
  // pitch, field of view, and the composition (where the axis sits, NDC).
  yaw: number;
  dist: number;
  side: number;
  eye: number;
  look: number;
  focus: number;
  tilt: number;
  fov: number;
  sx: number;
  sy: number;
  // Light and time.
  sun: number;
  sunY: number;
  sunW: number;
  sunH: number;
  slant: number;
  amount: number;
  warmth: number;
  dusk: number;
  exposure: number;
  dome: number;
  door: number;
  ui: number;
  hour: number;
}

const target = new THREE.Vector3();

function applyRig(camera: THREE.PerspectiveCamera, s: State, aspect: number, nudge = { yaw: 0, eye: 0 }) {
  const along = R - s.dist;
  camera.position.set(
    Math.sin(s.yaw) * along + Math.cos(s.yaw) * s.side,
    s.eye + nudge.eye,
    -Math.cos(s.yaw) * along + Math.sin(s.yaw) * s.side,
  );
  const yaw = s.yaw + nudge.yaw;
  const ct = Math.cos(s.tilt);
  target.set(
    camera.position.x + Math.sin(yaw) * ct,
    camera.position.y + Math.sin(s.tilt),
    camera.position.z - Math.cos(yaw) * ct,
  );
  camera.lookAt(target);
  camera.fov = s.fov;
  camera.aspect = aspect;
  camera.updateProjectionMatrix();
  // Lens shift: hold `look` at the composition point without pitching the camera.
  const tanV = Math.tan((s.fov * DEG) / 2);
  const angle = Math.atan2(s.look - camera.position.y, Math.max(s.focus, 1.2)) - s.tilt;
  const e = camera.projectionMatrix.elements;
  e[8] = -s.sx;
  e[9] = Math.tan(angle) / tanV - s.sy;
  camera.projectionMatrixInverse.copy(camera.projectionMatrix).invert();
  camera.updateMatrixWorld();
}

function blend(stops: [number, Triple][], t: number, out: THREE.Vector3) {
  const x = THREE.MathUtils.clamp(t, 0, 1);
  let i = 0;
  while (i < stops.length - 2 && x > stops[i + 1][0]) i++;
  const [t0, a] = stops[i];
  const [t1, b] = stops[i + 1];
  const k = (x - t0) / (t1 - t0 || 1);
  return out.set(a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k, a[2] + (b[2] - a[2]) * k);
}

const linear = (c: Triple) => new THREE.Vector3(c[0] ** 2.2, c[1] ** 2.2, c[2] ** 2.2);
const vec3 = (c: Triple) => new THREE.Vector3(...c);

/* --------------------------------------------------------------- scene --- */

export async function createRotundaScene(options: RotundaSceneOptions): Promise<RotundaScene> {
  const { canvas, track, facade, images, onFrame } = options;

  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: "high-performance" });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
  renderer.setClearColor(new THREE.Color().setRGB(...PAGE, THREE.SRGBColorSpace), 1);

  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(40, 1, 0.05, 140);
  const probe = new THREE.PerspectiveCamera(40, 1, 0.05, 140);

  const loader = new THREE.TextureLoader();
  const textures = await Promise.all(images.map((image) => loader.loadAsync(image.url)));

  // ---- Materials ------------------------------------------------------------
  const shared = {
    uRadius: { value: R },
    uSun: { value: new THREE.Vector4(0, 3, 1.5, 2) },
    uSunSlant: { value: 0 },
    uSunAmount: { value: 0 },
    uSunColor: { value: new THREE.Vector3() },
    uAmbient: { value: new THREE.Vector3() },
    uDoorLight: { value: new THREE.Vector3() },
    uExposure: { value: 1 },
    uResolution: { value: new THREE.Vector2(1, 1) },
    uVignette: { value: 0 },
  };
  const material = (fragment: string, uniforms: Record<string, THREE.IUniform> = {}, extra: Partial<THREE.ShaderMaterialParameters> = {}) =>
    new THREE.ShaderMaterial({ vertexShader: VERTEX, fragmentShader: COMMON + fragment, uniforms: { ...shared, ...uniforms }, ...extra });

  const rects = Array.from({ length: 10 }, () => new THREE.Vector4());
  const depths = new Array<number>(10).fill(0);
  const wallMaterial = material(
    WALL,
    {
      uWallColor: { value: vec3(LIMEWASH) },
      uDomeColor: { value: vec3(DOME) },
      uDome: { value: 1 },
      uDoor: { value: new THREE.Vector2(HW, SPRING) },
      uRects: { value: rects },
      uDepths: { value: depths },
      uRectCount: { value: 0 },
    },
    { side: THREE.BackSide },
  );
  const leanIndex = HANG.findIndex((hang) => hang.mount === "lean");
  const floorMaterial = material(FLOOR, {
    uStone: { value: vec3(STONE) },
    uInlay: { value: vec3(BRONZE) },
    uLean: { value: new THREE.Vector4(leanIndex >= 0 ? HANG[leanIndex].theta * DEG : 0, 0.38, 0, 0) },
  });
  const ledgeMaterial = material(LEDGE, { uWalnut: { value: vec3(WALNUT) } });
  const revealMaterial = material(
    REVEAL,
    {
      uPage: { value: vec3(PAGE) },
      uWallColor: { value: vec3(LIMEWASH) },
      uDepthRange: { value: new THREE.Vector2(INNER_Z, OUTER_Z) },
    },
    { side: THREE.DoubleSide },
  );
  const pageMaterial = new THREE.ShaderMaterial({
    vertexShader: VERTEX,
    fragmentShader: PAGE_FRAGMENT,
    uniforms: { uPage: { value: vec3(PAGE) } },
  });

  // ---- The room -------------------------------------------------------------
  const disposables: { dispose: () => void }[] = [];
  const add = (geometry: THREE.BufferGeometry, mat: THREE.Material) => {
    const mesh = new THREE.Mesh(geometry, mat);
    scene.add(mesh);
    disposables.push(geometry);
    return mesh;
  };

  const wall = new THREE.CylinderGeometry(R, R, 14, 256, 1, true);
  wall.translate(0, 7, 0);
  add(wall, wallMaterial);

  const floor = new THREE.CircleGeometry(R, 192);
  floor.rotateX(-Math.PI / 2);
  add(floor, floorMaterial);
  // The threshold under the arch, through the thickness of the wall.
  const threshold = new THREE.PlaneGeometry(HW * 2, OUTER_Z - R + 0.3);
  threshold.rotateX(-Math.PI / 2);
  threshold.translate(0, 0.001, (OUTER_Z + R - 0.3) / 2);
  add(threshold, floorMaterial);

  add(revealGeometry(), revealMaterial);
  add(pageGeometry(), pageMaterial);
  // A hairline around the door, as drawn on the page.
  const outline = new THREE.BufferGeometry().setFromPoints(doorOutline().map(({ x, y }) => new THREE.Vector3(x, y, OUTER_Z + 0.003)));
  const outlineMaterial = new THREE.LineBasicMaterial({ color: new THREE.Color().setRGB(...BRONZE, THREE.SRGBColorSpace), transparent: true, opacity: 0.5 });
  scene.add(new THREE.Line(outline, outlineMaterial));
  disposables.push(outline, outlineMaterial);

  // ---- The works ------------------------------------------------------------
  const printMaterials: THREE.ShaderMaterial[] = [];
  let rectCount = 0;
  const addRect = (theta: number, y: number, halfW: number, halfH: number, depth: number) => {
    rects[rectCount].set(theta, y, halfW, halfH);
    depths[rectCount] = depth;
    rectCount++;
  };

  HANG.forEach((hang, i) => {
    const image = images[i];
    const texture = textures[i];
    texture.anisotropy = renderer.capabilities.getMaxAnisotropy();
    const theta = hang.theta * DEG;
    const h = hang.height;
    const w = h * image.aspect;
    const mat = material(
      PRINT,
      {
        uMap: { value: texture },
        uSize: { value: new THREE.Vector2(w, h) },
        uImageAspect: { value: image.aspect },
        // Texture v runs bottom-up; CSS focus runs top-down.
        uFocus: { value: new THREE.Vector2(image.focus[0], 1 - image.focus[1]) },
        uArch: { value: hang.mount === "arch" ? 1 : 0 },
      },
      { side: THREE.DoubleSide, alphaToCoverage: hang.mount === "arch" },
    );
    printMaterials.push(mat);

    if (hang.mount === "wall" || hang.mount === "arch") {
      add(curvedPrint(theta, hang.y - h / 2, w, h, 0.03), mat);
      // A negative depth tells the wall shader the work is arch-topped.
      addRect(theta, hang.y, w / 2, h / 2, hang.mount === "arch" ? -0.03 : 0.03);
    } else if (hang.mount === "ledge") {
      add(ledgeGeometry(theta), ledgeMaterial);
      add(leaningPrint(theta, hang.y, w, h, 0.12, 0.02), mat);
      addRect(theta, hang.y - ROOM.ledge.thickness / 2, ROOM.ledge.width / 2, ROOM.ledge.thickness / 2, ROOM.ledge.depth);
      addRect(theta, hang.y + h / 2, w / 2, h / 2, 0.08);
    } else {
      add(leaningPrint(theta, hang.y, w, h, 0.38, 0.09), mat);
      addRect(theta, hang.y + h / 2, w / 2, h / 2, 0.2);
      floorMaterial.uniforms.uLean.value.z = w / 2;
    }
  });
  wallMaterial.uniforms.uRectCount.value = rectCount;

  // ---- Choreography -----------------------------------------------------------
  const view = { width: 1, height: 1, aspect: 1, portrait: false };
  const state = {} as State;
  let initial = {} as State;
  let timeline: gsap.core.Timeline | null = null;
  let labels: { room: number; from: number; to: number }[] = [];

  /** Where the camera stands to frame a beat's works. */
  const shotFor = (beat: Beat, fov: number) => {
    let t0 = Infinity;
    let t1 = -Infinity;
    let y0 = Infinity;
    let y1 = -Infinity;
    for (const i of beat.frame) {
      const hang = HANG[i];
      const half = (hang.height * images[i].aspect) / 2 / R;
      t0 = Math.min(t0, hang.theta * DEG - half);
      t1 = Math.max(t1, hang.theta * DEG + half);
      const [bottom, top] = span(hang);
      y0 = Math.min(y0, bottom);
      y1 = Math.max(y1, top);
    }
    const width = 2 * R * Math.sin((t1 - t0) / 2);
    const tanV = Math.tan((fov * DEG) / 2);
    const tanH = tanV * view.aspect;
    // The label sits beside the works in a landscape frame, below them in a portrait one.
    const { left, right } = TUNE.band;
    const share = view.portrait ? 0.92 : right - left;
    const byHeight = (y1 - y0) / (2 * tanV * beat.fill);
    const byWidth = width / (2 * tanH * Math.min(share, beat.fill * 1.35));
    const dist = THREE.MathUtils.clamp(Math.max(byHeight, byWidth), TUNE.frame.min, TUNE.frame.max);
    const sx = view.portrait ? 0 : (beat.shift ?? left + right - 1);
    return { yaw: (t0 + t1) / 2, dist, eye: beat.eye, look: beat.look, tilt: (beat.tilt ?? 0) * DEG, sx };
  };

  const build = () => {
    timeline?.kill();
    const portrait = view.portrait;
    const fov = portrait ? TUNE.fov.tall : TUNE.fov.wide;
    const tanV = Math.tan((fov * DEG) / 2);
    const [doorX, doorY] = portrait ? TUNE.doorAt.tall : TUNE.doorAt.wide;
    const insideY = portrait ? TUNE.insideY.tall : TUNE.insideY.wide;
    // At the start the door takes a set share of the frame: distance from the page.
    const fromPage = ARCH_TOP / (portrait ? TUNE.door.tall : TUNE.door.wide) / (2 * tanV);
    const startDist = OUTER_Z + fromPage + R;

    initial = {
      yaw: 0, dist: startDist, side: 0, eye: 1.6, look: ARCH_TOP / 2, focus: fromPage, tilt: 0, fov, sx: doorX, sy: doorY,
      sun: 0, sunY: 3.4, sunW: 1.2, sunH: 1.6, slant: -14 * DEG, amount: 0.3, warmth: 0, dusk: 0,
      exposure: 0.78, dome: 1, door: 0, ui: 0, hour: 6.5,
    };
    Object.assign(state, initial);
    const tl = gsap.timeline({ paused: true, defaults: { ease: "sine.inOut" } });
    tl.set(state, { ...initial }, 0);
    labels = [];

    // 1. The page and its door: the visitor drifts towards it.
    tl.to(state, { dist: startDist - 1, focus: fromPage - 1, duration: 0.6, ease: "none" }, 0);
    // 2. Through the door; the composition recentres and the eye adjusts to the room.
    const inside = 9.2;
    tl.to(state, { dist: inside, focus: inside, look: 1.75, sx: 0, sy: insideY, duration: 1.5, ease: "power2.inOut" }, 0.6);
    tl.to(state, { exposure: 1, duration: 1, ease: "sine.inOut" }, 1.3);
    tl.to(state, { ui: 1, duration: 0.6, ease: "sine.out" }, 2.2);

    // 3. The light leads the eye to the first room, then the visit follows the day.
    let cursor = 2.1; // the move to the first beat starts as the visitor clears the door
    let lightFrom = 1.6;
    let previousHour = { at: 0, hour: initial.hour };
    BEATS.forEach((beat, b) => {
      const shot = shotFor(beat, fov);
      const moveStart = cursor;
      const move = beat.move;
      const frame = { dist: shot.dist, focus: shot.dist, eye: shot.eye, look: shot.look, tilt: shot.tilt, sx: shot.sx };
      if (b === 0) {
        // The turn starts a little before the walk ends, as one continuous movement.
        tl.to(state, { yaw: shot.yaw, duration: move + 0.3, ease: "power2.inOut" }, moveStart - 0.3);
        tl.to(state, { ...frame, duration: move, ease: "power2.inOut" }, moveStart);
      } else {
        tl.to(state, { yaw: shot.yaw, ...frame, duration: move, ease: "power2.inOut" }, moveStart);
      }
      const holdStart = moveStart + move;
      const holdEnd = holdStart + beat.hold;
      const push = beat.push ?? 0;
      tl.to(state, { dist: shot.dist - push, focus: shot.dist - push, duration: beat.hold, ease: "none" }, holdStart);
      // A work taller than the frame is climbed, not tilted up to.
      if (beat.rise) {
        tl.to(state, { eye: shot.eye + beat.rise, look: shot.look + beat.rise, duration: beat.hold, ease: "sine.inOut" }, holdStart);
      }
      labels.push({ room: beat.room, from: holdStart - 0.15, to: holdEnd + 0.1 });

      // The sun arrives a little before the visitor does, then keeps moving:
      // it drifts across the work while the visitor looks at it.
      const L = beat.light;
      const drift = 3 * DEG;
      const lightEnd = holdStart - 0.12;
      tl.to(
        state,
        {
          sun: L.theta * DEG - drift, sunY: L.y, sunW: L.w, sunH: L.h, slant: (L.slant ?? 0) * DEG,
          amount: L.amount ?? 1, warmth: L.warmth,
          duration: lightEnd - lightFrom, ease: "sine.inOut",
        },
        lightFrom,
      );
      lightFrom = holdEnd - 0.25;
      tl.to(state, { sun: L.theta * DEG + drift, duration: lightFrom - lightEnd, ease: "none" }, lightEnd);

      // The clock: the hour of each room is reached in the middle of its hold.
      const hourAt = holdStart + beat.hold / 2;
      tl.to(state, { hour: beat.hour, duration: hourAt - previousHour.at, ease: "none" }, previousHour.at);
      previousHour = { at: hourAt, hour: beat.hour };

      cursor = holdEnd;
    });

    // 4. Dusk: the sun goes, the room cools and the door begins to glow.
    tl.to(state, { amount: 0, dusk: 1, dome: 0.7, door: 1, sunY: "+=0.9", duration: 1.3, ease: "sine.inOut" }, cursor - 0.3);
    // 5. To the door, a breath, then out into the page.
    tl.to(state, { yaw: Math.PI, dist: 6.3, focus: 6.3, eye: 1.6, look: 1.95, tilt: 0, sx: 0, sy: 0, duration: 1.1, ease: "power2.inOut" }, cursor);
    const exit = cursor + 1.1 + 0.3;
    tl.to(state, { ui: 0, duration: 0.5, ease: "sine.in" }, exit - 0.3);
    tl.to(state, { dist: -5.5, focus: 2, look: 1.6, duration: 1.3, ease: "power1.in" }, exit);
    tl.to(state, { hour: 20.75, duration: exit + 1.3 - previousHour.at, ease: "none" }, previousHour.at);

    timeline = tl;
    track.style.setProperty("--rotunda-units", tl.duration().toFixed(3));
    measureFacade();
  };

  // ---- The entrance text, carried with the page --------------------------------
  const anchor = new THREE.Vector3();
  const anchorRight = new THREE.Vector3();
  const screen = { x: 0, y: 0, unit: 1 };
  const projected = new THREE.Vector3();
  const toScreen = (cam: THREE.PerspectiveCamera, point: THREE.Vector3) => {
    projected.copy(point).project(cam);
    return { x: (projected.x * 0.5 + 0.5) * view.width, y: (-projected.y * 0.5 + 0.5) * view.height };
  };
  function measureFacade() {
    applyRig(probe, initial, view.aspect);
    screen.x = facade.offsetLeft;
    screen.y = facade.offsetTop;
    const ndc = new THREE.Vector3((screen.x / view.width) * 2 - 1, -(screen.y / view.height) * 2 + 1, 0.5).unproject(probe);
    const ray = ndc.sub(probe.position).normalize();
    anchor.copy(probe.position).addScaledVector(ray, (OUTER_Z - probe.position.z) / ray.z);
    anchorRight.copy(anchor).add(new THREE.Vector3(1, 0, 0));
    const a = toScreen(probe, anchor);
    const b = toScreen(probe, anchorRight);
    screen.unit = Math.hypot(b.x - a.x, b.y - a.y) || 1;
  }

  // ---- Frame ----------------------------------------------------------------------
  let visible = false;
  let started = false;
  let dirty = true;
  let lastKey = "";
  const nudge = { yaw: 0, eye: 0 };
  const aim = { yaw: 0, eye: 0 };
  const sunColor = new THREE.Vector3();
  const ambient = new THREE.Vector3();
  const duskAmbient = vec3(DUSK);
  const pageLinear = linear(PAGE);

  const draw = () => {
    nudge.yaw += (aim.yaw - nudge.yaw) * 0.06;
    nudge.eye += (aim.eye - nudge.eye) * 0.06;
    const time = timeline?.time() ?? 0;
    const key = `${time.toFixed(4)}|${nudge.yaw.toFixed(5)}|${nudge.eye.toFixed(4)}`;
    if (!dirty && key === lastKey) return;
    dirty = false;
    lastKey = key;

    const s = state;
    applyRig(camera, s, view.aspect, nudge);

    shared.uSun.value.set(s.sun, s.sunY, s.sunW, s.sunH);
    shared.uSunSlant.value = s.slant;
    shared.uSunAmount.value = s.amount;
    shared.uSunColor.value.copy(blend(SUN, s.warmth, sunColor)).multiplyScalar(1 - s.dusk);
    shared.uAmbient.value.copy(blend(AMBIENT, s.warmth, ambient)).lerp(duskAmbient, s.dusk);
    shared.uDoorLight.value.copy(pageLinear).multiplyScalar(0.1 + 0.5 * s.door);
    shared.uExposure.value = s.exposure;
    shared.uVignette.value = 0.3 * s.ui;
    wallMaterial.uniforms.uDome.value = s.dome;
    renderer.render(scene, camera);

    // The entrance text sits on the page: it grows and slides as the visitor
    // approaches, and is only drawn while the page is in front of the camera.
    let facadeFrame = { x: 0, y: 0, k: 1, opacity: 1 };
    if (camera.position.z > OUTER_Z + 0.4 && Math.cos(s.yaw) > 0.5) {
      const a = toScreen(camera, anchor);
      const b = toScreen(camera, anchorRight);
      const k = Math.hypot(b.x - a.x, b.y - a.y) / screen.unit;
      facadeFrame = { x: a.x - screen.x, y: a.y - screen.y, k, opacity: 1 - THREE.MathUtils.smoothstep(k, 1.6, 2.5) };
    } else {
      facadeFrame.opacity = 0;
    }

    const room = labels.find((label) => time >= label.from && time <= label.to)?.room ?? -1;
    onFrame({
      room,
      inside: s.ui,
      hour: s.hour,
      facade: facadeFrame,
      plan: {
        x: camera.position.x / R,
        z: camera.position.z / R,
        yaw: s.yaw + nudge.yaw,
        halfFov: Math.atan(Math.tan((s.fov * DEG) / 2) * view.aspect),
        sun: s.sun,
        sunAmount: Math.min(1, s.amount),
      },
    });
  };

  // Draw after Lenis and ScrollTrigger have updated in the same tick.
  let queued = false;
  const tick = () => {
    if (!visible || queued) return;
    queued = true;
    queueMicrotask(() => {
      queued = false;
      draw();
    });
  };

  // A slight turn of the head and change of eye height with a mouse.
  const unsubscribe = subscribePointer((kind) => {
    const pointer = getPointer();
    if (kind !== "move" || pointer.type !== "mouse") return;
    aim.yaw = (pointer.x / window.innerWidth - 0.5) * 2 * TUNE.nudge.yaw;
    aim.eye = -(pointer.y / window.innerHeight - 0.5) * 2 * TUNE.nudge.eye;
  });

  let trigger: ScrollTrigger | null = null;
  const attach = () => {
    trigger?.kill();
    if (!timeline) return;
    // Lenis already smooths the wheel; touch scrolling gets a little inertia here.
    const smooth = document.documentElement.classList.contains("lenis");
    trigger = ScrollTrigger.create({
      trigger: track,
      start: "top top",
      end: "bottom bottom",
      scrub: smooth ? true : 0.45,
      animation: timeline,
    });
  };

  const resize = () => {
    view.width = canvas.clientWidth || 1;
    view.height = canvas.clientHeight || 1;
    view.aspect = view.width / view.height;
    view.portrait = view.aspect < 1;
    renderer.setSize(view.width, view.height, false);
    renderer.getDrawingBufferSize(shared.uResolution.value);
    build();
    if (started) attach();
    dirty = true;
  };

  const io = new IntersectionObserver(([entry]) => {
    visible = entry.isIntersecting;
    dirty = true;
  });
  io.observe(canvas);
  let resizeFrame = 0;
  const ro = new ResizeObserver(() => {
    cancelAnimationFrame(resizeFrame);
    resizeFrame = requestAnimationFrame(resize);
  });

  return {
    start() {
      if (started) return;
      started = true;
      resize();
      ro.observe(canvas);
      gsap.ticker.add(tick);
      draw();
    },
    dispose() {
      gsap.ticker.remove(tick);
      cancelAnimationFrame(resizeFrame);
      trigger?.kill();
      timeline?.kill();
      unsubscribe();
      io.disconnect();
      ro.disconnect();
      track.style.removeProperty("--rotunda-units");
      facade.style.removeProperty("transform");
      facade.style.removeProperty("opacity");
      textures.forEach((texture) => texture.dispose());
      printMaterials.forEach((mat) => mat.dispose());
      [wallMaterial, floorMaterial, ledgeMaterial, revealMaterial, pageMaterial].forEach((mat) => mat.dispose());
      disposables.forEach((item) => item.dispose());
      renderer.dispose();
    },
  };
}
