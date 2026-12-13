/*
 * Line House — the static plates (three.js, loaded on demand).
 *
 * One canvas serves every plate: it travels with the page (absolute, moved to
 * the viewport on each frame) and each plate's view box is drawn into it with
 * the scissor test, only while visible. The house is the Blender-authored GLB
 * (scripts/line-to-place/build_house.py) with its baked lightmaps.
 *
 * Plates:
 *  cover   the house in one image: drawing → white model → matter along the wall
 *  plan    the ground plan, cut at +1.65 (poché, projection, overhead dashed)
 *  form    the white model
 *  matter  the materials
 *
 * Coordinates: three.js metres, x east, y up, z south.
 */
import * as THREE from "three";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";

import { createShared, lineMaterial, MODE, surfaceMaterial, type SurfaceSpec } from "./line-house-materials";
import { GRID_BUBBLES } from "./line-to-place-content";

export type PlateKind = "cover" | "plan" | "form" | "matter";
export type Vec3 = [number, number, number];

export interface Anchor {
  el: HTMLElement;
  at: Vec3;
  side?: string;
  /** Portrait screens: another anchor and/or side (hidden ones are left to CSS). */
  portrait?: { at?: Vec3; side?: string };
}

export interface PlateInput {
  kind: PlateKind;
  view: HTMLElement;
  anchors: Anchor[];
}

export interface HouseMeta {
  datums: { floor: number; soffit: number; roofTop: number; wallTop: number; cut: number };
  sun: { vector: Vec3 };
  lightmap: { scale: number; paperLit: Vec3; paper: [number, number, number, number] };
}

export interface LineHouseOptions {
  canvas: HTMLCanvasElement;
  /** Element the canvas is positioned in (it spans the plates). */
  host: HTMLElement;
  plates: PlateInput[];
  base: string;
  /** Metres per CSS pixel on the plan (for its scale bar). */
  onPlanScale?: (metresPerPixel: number, portrait: boolean) => void;
  onReady?: () => void;
}

export interface LineHouseScene {
  dispose: () => void;
}

interface Inset {
  l: number;
  r: number;
  t: number;
  b: number;
}

interface Framing {
  /** Compass bearing the camera looks towards (degrees, clockwise from north). */
  azimuth: number;
  /** Downward tilt (degrees); 90 = plan. */
  elevation: number;
  /** What must fit: the model inside this box (metres), or the box itself. */
  box: [Vec3, Vec3];
  fit?: "model" | "box";
  inset: Inset;
}

interface State {
  mode: number;
  lineEnd: number;
  formEnd: number;
  blend: number;
  exposure: number;
}

/* ---------------------------------------------------------------------------
 * Art direction: framing and state of each plate (landscape / portrait).
 * ------------------------------------------------------------------------- */
const HOUSE: [Vec3, Vec3] = [
  [0, 0, -1.1],
  [60.3, 4.8, 16.4],
];

const FRAMING: Record<PlateKind, { landscape: Framing; portrait: Framing }> = {
  cover: {
    landscape: { azimuth: -21, elevation: 31, box: HOUSE, inset: { l: 0.11, r: 0.04, t: 0.3, b: 0.21 } },
    portrait: { azimuth: -64, elevation: 34, box: HOUSE, inset: { l: 0.04, r: 0.04, t: 0.27, b: 0.25 } },
  },
  plan: {
    landscape: { azimuth: 0, elevation: 90, box: [[-2, 0, -4.6], [62.5, 0, 19.6]], fit: "box", inset: { l: 0.02, r: 0.02, t: 0.04, b: 0.04 } },
    portrait: { azimuth: 90, elevation: 90, box: [[-2, 0, -4.6], [62.5, 0, 19.6]], fit: "box", inset: { l: 0.04, r: 0.04, t: 0.03, b: 0.03 } },
  },
  form: {
    landscape: { azimuth: 52, elevation: 36, box: HOUSE, inset: { l: 0.4, r: 0.04, t: 0.14, b: 0.14 } },
    portrait: { azimuth: 62, elevation: 38, box: HOUSE, inset: { l: 0.04, r: 0.04, t: 0.36, b: 0.06 } },
  },
  matter: {
    landscape: { azimuth: -38, elevation: 36, box: [[29, 0, -0.4], [60.3, 4.8, 16.4]], inset: { l: 0.04, r: 0.34, t: 0.08, b: 0.08 } },
    portrait: { azimuth: -52, elevation: 38, box: [[29, 0, -0.4], [60.3, 4.8, 16.4]], inset: { l: 0.04, r: 0.04, t: 0.06, b: 0.42 } },
  },
};

const STATE: Record<PlateKind, (portrait: boolean) => State> = {
  // Read along the wall: the drawn line (west), the white model, matter at the turn.
  cover: () => ({ mode: MODE.model, lineEnd: 21.6, formEnd: 39.6, blend: 0.35, exposure: 1 }),
  plan: () => ({ mode: MODE.plan, lineEnd: -1e4, formEnd: 1e4, blend: 0.35, exposure: 1 }),
  form: () => ({ mode: MODE.model, lineEnd: -1e4, formEnd: 1e4, blend: 0.35, exposure: 1 }),
  matter: () => ({ mode: MODE.model, lineEnd: -1e4, formEnd: -1e4, blend: 0.35, exposure: 1.02 }),
};

/** Development aid: ?az=&el= override the cover's camera. */
function debugOverrides(f: Framing, kind: PlateKind): Framing {
  if (process.env.NODE_ENV === "production" || typeof window === "undefined") return f;
  const q = new URLSearchParams(window.location.search);
  const az = q.get(`${kind}-az`);
  const el = q.get(`${kind}-el`);
  return { ...f, azimuth: az ? +az : f.azimuth, elevation: el ? +el : f.elevation };
}

/* ---------------------------------------------------------------------------
 * Cameras
 * ------------------------------------------------------------------------- */
const DEG = Math.PI / 180;

function viewDirection(azimuth: number, elevation: number) {
  const a = azimuth * DEG;
  const e = elevation * DEG;
  return new THREE.Vector3(Math.sin(a) * Math.cos(e), -Math.sin(e), -Math.cos(a) * Math.cos(e)).normalize();
}

function boxCorners([min, max]: [Vec3, Vec3]) {
  const pts: THREE.Vector3[] = [];
  for (const x of [min[0], max[0]]) for (const y of [min[1], max[1]]) for (const z of [min[2], max[2]]) pts.push(new THREE.Vector3(x, y, z));
  return pts;
}

/** Frame `pts` inside the view's inset area; returns metres per CSS pixel. */
function frame(cam: THREE.OrthographicCamera, f: Framing, pts: THREE.Vector3[], w: number, h: number) {
  const dir = viewDirection(f.azimuth, f.elevation);
  // Plans keep a compass "up": north (or east, rotated) at the top of the sheet.
  const up = f.elevation >= 89.9 ? new THREE.Vector3(Math.sin(f.azimuth * DEG), 0, -Math.cos(f.azimuth * DEG)) : new THREE.Vector3(0, 1, 0);
  const right = new THREE.Vector3().crossVectors(dir, up).normalize();
  const camUp = new THREE.Vector3().crossVectors(right, dir).normalize();
  let r0 = Infinity, r1 = -Infinity, u0 = Infinity, u1 = -Infinity, depth = 0;
  for (const p of pts) {
    const pr = p.dot(right);
    const pu = p.dot(camUp);
    r0 = Math.min(r0, pr);
    r1 = Math.max(r1, pr);
    u0 = Math.min(u0, pu);
    u1 = Math.max(u1, pu);
    depth += p.dot(dir) / pts.length;
  }
  if (!pts.length) return 1;
  const { l, r, t, b } = f.inset;
  const s = Math.max((r1 - r0) / (w * (1 - l - r)), (u1 - u0) / (h * (1 - t - b)));
  const ox = ((l - r) / 2) * w;
  const oy = ((b - t) / 2) * h;
  const centre = new THREE.Vector3()
    .addScaledVector(right, (r0 + r1) / 2 - ox * s)
    .addScaledVector(camUp, (u0 + u1) / 2 - oy * s)
    .addScaledVector(dir, depth);
  cam.position.copy(centre).addScaledVector(dir, -400);
  cam.up.copy(camUp);
  cam.lookAt(centre);
  cam.left = (-w / 2) * s;
  cam.right = (w / 2) * s;
  cam.top = (h / 2) * s;
  cam.bottom = (-h / 2) * s;
  cam.near = 1;
  cam.far = 900;
  cam.updateProjectionMatrix();
  cam.updateMatrixWorld();
  return s;
}

/* ---------------------------------------------------------------------------
 * Plan annotations (drawn in the plan only): grid and dimension chains.
 * ------------------------------------------------------------------------- */
function planAnnotations() {
  const seg: number[] = [];
  const dash: number[] = [];
  const y = 0.5;
  const line = (a: [number, number], b: [number, number], into = seg) => into.push(a[0], y, a[1], b[0], y, b[1]);
  const tick = (x: number, z: number) => line([x - 0.35, z + 0.35], [x + 0.35, z - 0.35]);
  const chainX = (z: number, xs: number[], ext: number) => {
    line([xs[0] - 0.6, z], [xs[xs.length - 1] + 0.6, z]);
    for (const x of xs) {
      tick(x, z);
      line([x, z - ext], [x, z + 0.5]);
    }
  };
  // Column grid 1–5 (x) and A–B (z), dashed through the house.
  const cols = [16.8, 22.8, 28.8, 34.8, 40.8];
  for (const x of cols) line([x, -0.9], [x, 17.6], dash);
  for (const z of [1.5, 11.4]) line([10.6, z], [44.5, z], dash);
  // South: the roof plane and its bays. North: the wall, and its one cut.
  chainX(18.4, [14.4, ...cols, 43.2], 1.0);
  chainX(-3.2, [0, 14.4, 15.6, 60.3], 0.8);
  return { seg, dash };
}

function circlePoints(cx: number, cz: number, r: number, n = 40) {
  const pts: number[] = [];
  for (let i = 0; i < n; i++) {
    const a0 = (i / n) * Math.PI * 2;
    const a1 = ((i + 1) / n) * Math.PI * 2;
    pts.push(cx + Math.cos(a0) * r, 0.5, cz + Math.sin(a0) * r, cx + Math.cos(a1) * r, 0.5, cz + Math.sin(a1) * r);
  }
  return pts;
}

/* ---------------------------------------------------------------------------
 * Scene
 * ------------------------------------------------------------------------- */
export async function createLineHouse(opts: LineHouseOptions): Promise<LineHouseScene> {
  const { canvas, host, plates, base } = opts;

  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true, powerPreference: "high-performance" });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 1.75));
  renderer.setClearColor(0x000000, 0);
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.NoToneMapping;
  renderer.autoClear = false;

  const shared = createShared();
  const meta: HouseMeta = await (await fetch(`${base}house-meta.json`)).json();
  const lm = meta.lightmap;
  shared.uLmNorm.value.set(1 / lm.paperLit[0], 1 / lm.paperLit[1], 1 / lm.paperLit[2]);
  const sv = meta.sun.vector;
  shared.uSunDir.value.set(sv[0], sv[2], -sv[1]).normalize();
  shared.uCut.value = meta.datums.cut;

  const loader = new THREE.TextureLoader();
  const maxAniso = renderer.capabilities.getMaxAnisotropy();
  const texture = async (file: string, color = true) => {
    const t = await loader.loadAsync(`${base}textures/${file}`);
    t.colorSpace = color ? THREE.SRGBColorSpace : THREE.NoColorSpace;
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    t.anisotropy = Math.min(8, maxAniso);
    return t;
  };
  const lightmap = async (file: string) => {
    const t = await loader.loadAsync(`${base}${file}`);
    t.colorSpace = THREE.SRGBColorSpace;
    t.flipY = false;
    t.generateMipmaps = false;
    t.minFilter = THREE.LinearFilter;
    t.magFilter = THREE.LinearFilter;
    return t;
  };

  const [gltf, lmHouse, lmPaper, travColor, travRough, walnutColor, walnutRough, boucleColor, woolColor, gravelColor] = await Promise.all([
    new GLTFLoader().loadAsync(`${base}house.glb`),
    lightmap("lightmap-house.webp"),
    lightmap("lightmap-paper.webp"),
    texture("travertine_color.jpg"),
    texture("travertine_rough.jpg", false),
    texture("walnut_color.jpg"),
    texture("walnut_rough.jpg", false),
    texture("boucle_color.jpg"),
    texture("wool_color.jpg"),
    texture("gravel_color.jpg"),
  ]);
  shared.uLm.value = lmHouse;
  shared.uLmPaper.value = lmPaper;

  // Material library, by the names given in Blender.
  // Tints calibrated against the Cycles render (AgX desaturates bright stone; the web's neutral curve does not).
  const stone: SurfaceSpec = { kind: "textured", color: travColor, rough: travRough, tile: 1.2, block: [1.2, 0.6], tint: [1.05, 1.02, 0.97], saturation: 0.42 };
  const specs: Record<string, SurfaceSpec> = {
    travertine: { ...stone, block: [1.2, 0.6], joint: 0.004, roughness: [0.42, 0.62] },
    travertine_floor: { ...stone, block: [1.2, 0.6], joint: 0.003, roughness: [0.3, 0.5] },
    walnut: { kind: "textured", color: walnutColor, rough: walnutRough, tile: 0.9, block: [2.4, 0.07], tint: [0.72, 0.64, 0.6], saturation: 1.05, roughness: [0.38, 0.6] },
    walnut_panel: { kind: "textured", color: walnutColor, rough: walnutRough, tile: 0.9, block: [0.6, 2.7], joint: 0.006, rotate: true, tint: [0.66, 0.58, 0.54], saturation: 1.05, roughness: [0.32, 0.5] },
    boucle: { kind: "textured", color: boucleColor, tile: 0.25, tint: [1, 0.95, 0.86], saturation: 0.35, roughness: [0.9, 1] },
    wool: { kind: "textured", color: woolColor, tile: 0.6, tint: [1.04, 0.98, 0.9], saturation: 0.7, roughness: [1, 1] },
    gravel: { kind: "textured", color: gravelColor, tile: 1.6, tint: [2.15, 2.08, 1.96], saturation: 0.25, roughness: [0.9, 0.9] },
    bronze: { kind: "metal", base: [0.42, 0.29, 0.16], roughness: [0.32, 0.32] },
    soffit: { kind: "flat", base: [0.02, 0.018, 0.016] },
    shadow_gap: { kind: "flat", base: [0.012, 0.011, 0.01] },
    glass: { kind: "glass" },
    water: { kind: "water" },
    paper: { kind: "paper" },
  };
  const materials = new Map<string, THREE.ShaderMaterial>();
  const materialFor = (name: string) => {
    const key = specs[name] ? name : "travertine";
    if (!materials.has(key)) materials.set(key, surfaceMaterial(shared, specs[key]));
    return materials.get(key)!;
  };

  const scene = new THREE.Scene();
  const house = gltf.scene;
  scene.add(house);
  house.updateMatrixWorld(true);

  const edgePositions: number[] = [];
  const overheadPositions: number[] = [];
  const pushEdges = (geometry: THREE.BufferGeometry, matrix: THREE.Matrix4, into: number[], filter?: (a: THREE.Vector3, b: THREE.Vector3) => boolean, angle = 20) => {
    const edges = new THREE.EdgesGeometry(geometry, angle);
    const p = edges.getAttribute("position");
    const a = new THREE.Vector3();
    const b = new THREE.Vector3();
    for (let i = 0; i < p.count; i += 2) {
      a.fromBufferAttribute(p, i).applyMatrix4(matrix);
      b.fromBufferAttribute(p, i + 1).applyMatrix4(matrix);
      if (filter && !filter(a, b)) continue;
      into.push(a.x, a.y, a.z, b.x, b.y, b.z);
    }
    edges.dispose();
  };

  house.traverse((o) => {
    const mesh = o as THREE.Mesh;
    if (!mesh.isMesh) return;
    const old = mesh.material as THREE.Material;
    const name = old.name;
    old.dispose();
    mesh.material = materialFor(name);
    if (name === "glass") mesh.renderOrder = 1;
    const owner = mesh.parent && mesh.parent !== house ? mesh.parent.name : mesh.name;
    if (name === "paper" || owner.startsWith("ceiling")) return;
    if (name === "soffit") {
      // The roof's outline, overhead in the plan.
      pushEdges(mesh.geometry, mesh.matrixWorld, overheadPositions);
      return;
    }
    if (owner.startsWith("skylight")) {
      pushEdges(mesh.geometry, mesh.matrixWorld, overheadPositions, (a, b) => Math.abs(a.y - b.y) < 1e-3 && a.y < meta.datums.roofTop - 0.02);
      return;
    }
    // Columns are smooth cylinders: every facet edge, so that at drawing scale
    // the bundle reads as one fine column (crease edges alone would lose them).
    pushEdges(mesh.geometry, mesh.matrixWorld, edgePositions, undefined, owner.startsWith("columns") ? 5 : 20);
  });

  // The model's points, for framing each view on the building itself.
  const modelPoints: THREE.Vector3[] = [];
  house.traverse((o) => {
    const mesh = o as THREE.Mesh;
    if (!mesh.isMesh || (mesh.material as THREE.ShaderMaterial).name === "paper") return;
    const pos = mesh.geometry.getAttribute("position");
    for (let i = 0; i < pos.count; i++) modelPoints.push(new THREE.Vector3().fromBufferAttribute(pos, i).applyMatrix4(mesh.matrixWorld));
  });
  const fitPoints = (f: Framing) => {
    if (f.fit === "box") return boxCorners(f.box);
    const [a, b] = f.box;
    return modelPoints.filter((p) => p.x >= a[0] && p.x <= b[0] && p.y >= a[1] && p.y <= b[1] && p.z >= a[2] && p.z <= b[2]);
  };

  const lineSegments = (positions: number[], material: THREE.ShaderMaterial, order: number) => {
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
    const lines = new THREE.LineSegments(g, material);
    lines.computeLineDistances();
    lines.renderOrder = order;
    lines.frustumCulled = false;
    scene.add(lines);
    return lines;
  };
  lineSegments(edgePositions, lineMaterial(shared), 2);
  lineSegments(overheadPositions, lineMaterial(shared, { dash: 0.32, planOnly: true, clip: false, opacity: 0.8 }), 3);

  // Plan furniture: grid, dimensions, bubbles.
  const ann = planAnnotations();
  const planGroup = new THREE.Group();
  scene.add(planGroup);
  const bubbles: number[] = [];
  for (const b of GRID_BUBBLES) bubbles.push(...circlePoints(b.at[0], b.at[2], 0.62));
  const annSolid = lineSegments([...ann.seg, ...bubbles], lineMaterial(shared, { planOnly: true, clip: false, opacity: 0.85 }), 4);
  const annDash = lineSegments(ann.dash, lineMaterial(shared, { planOnly: true, clip: false, dash: 0.5, opacity: 0.45 }), 4);
  planGroup.add(annSolid, annDash);

  /* -------------------------------------------------------------------------
   * Plates
   * ----------------------------------------------------------------------- */
  interface Plate extends PlateInput {
    camera: THREE.OrthographicCamera;
    w: number;
    h: number;
  }
  const list: Plate[] = plates.map((p) => ({ ...p, camera: new THREE.OrthographicCamera(), w: 1, h: 1 }));

  const project = new THREE.Vector3();
  const layout = () => {
    const portrait = window.innerWidth / window.innerHeight < 0.9;
    for (const p of list) {
      p.w = Math.max(1, p.view.clientWidth);
      p.h = Math.max(1, p.view.clientHeight);
      const f = debugOverrides(FRAMING[p.kind][portrait ? "portrait" : "landscape"], p.kind);
      const s = frame(p.camera, f, fitPoints(f), p.w, p.h);
      if (p.kind === "plan") opts.onPlanScale?.(s, portrait);
      for (const a of p.anchors) {
        const alt = portrait ? a.portrait : undefined;
        const side = alt?.side ?? a.side;
        if (side) a.el.dataset.side = side;
        project.set(...(alt?.at ?? a.at)).project(p.camera);
        const x = (project.x * 0.5 + 0.5) * p.w;
        const y = (-project.y * 0.5 + 0.5) * p.h;
        a.el.style.transform = `translate3d(${x.toFixed(1)}px, ${y.toFixed(1)}px, 0)`;
      }
    }
  };

  const resize = () => {
    const w = document.documentElement.clientWidth;
    const h = window.innerHeight;
    renderer.setSize(w, h, false);
    canvas.style.width = `${w}px`;
    canvas.style.height = `${h}px`;
    layout();
    request();
  };

  let frameId = 0;
  const request = () => {
    if (!frameId) frameId = requestAnimationFrame(draw);
  };

  const draw = () => {
    frameId = 0;
    const vh = window.innerHeight;
    const hostTop = host.getBoundingClientRect().top;
    // The canvas covers the viewport, wherever the page has scrolled to.
    canvas.style.transform = `translate3d(0, ${(-hostTop).toFixed(1)}px, 0)`;
    renderer.setScissorTest(false);
    renderer.clear();
    renderer.setScissorTest(true);
    const portrait = window.innerWidth / window.innerHeight < 0.9;
    for (const p of list) {
      const r = p.view.getBoundingClientRect();
      if (r.bottom <= 0 || r.top >= vh || r.width < 2) continue;
      const st = STATE[p.kind](portrait);
      shared.uMode.value = st.mode;
      shared.uLineEnd.value = st.lineEnd;
      shared.uFormEnd.value = st.formEnd;
      shared.uBlend.value = st.blend;
      shared.uExposure.value = st.exposure;
      planGroup.visible = p.kind === "plan";
      const y = vh - r.bottom;
      renderer.setViewport(r.left, y, r.width, r.height);
      renderer.setScissor(r.left, y, r.width, r.height);
      renderer.render(scene, p.camera);
    }
  };

  const ro = new ResizeObserver(resize);
  ro.observe(document.documentElement);
  for (const p of list) ro.observe(p.view);
  window.addEventListener("scroll", request, { passive: true });
  resize();
  opts.onReady?.();

  return {
    dispose() {
      cancelAnimationFrame(frameId);
      ro.disconnect();
      window.removeEventListener("scroll", request);
      scene.traverse((o) => {
        const m = o as THREE.Mesh;
        if (m.geometry) m.geometry.dispose();
      });
      materials.forEach((m) => m.dispose());
      for (const t of [lmHouse, lmPaper, travColor, travRough, walnutColor, walnutRough, boucleColor, woolColor, gravelColor]) t.dispose();
      renderer.dispose();
    },
  };
}
