/*
 * Palette to Room — the velvet's response to touch.
 *
 * Velvet has a pile: stroked with it, the fibres lie down and the cloth turns lighter and silkier;
 * stroked against it, they rise and the colour deepens. Here the pile is a field (one value per texel,
 * -1 against … +1 with) kept in a small half-float target and updated where the pointer passes; the
 * velvet is then drawn by blending three Cycles renders of the same crop: as photographed, brushed
 * with the pile and brushed against it. Only where the pile has been moved does the canvas paint
 * (elsewhere it is transparent and the plate shows), and the marks relax slowly, as a hand's trace does.
 * The loop runs only while something is changing.
 */
import * as THREE from "three";

export type VelvetTouchOptions = {
  canvas: HTMLCanvasElement;
  /** Crop of the plate under the canvas: as rendered, brushed with the pile, brushed against it. */
  rest: string;
  light: string;
  dark: string;
  /** Where the velvet is in the crop (white), as a greyscale image. */
  mask: string;
  /** The pile's direction on screen (it lies this way: stroking along it smooths it), y down. */
  nap: [number, number];
  /** Brush radius as a fraction of the canvas width. */
  radius: number;
  /** Seconds for a mark to fade by half. */
  halfLife: number;
  onFirstTouch?: () => void;
  /** Abandons the set-up if fired before the renderer is created. */
  signal?: AbortSignal;
};

export type VelvetTouch = {
  /** Strokes along a path (canvas fractions, y down) over `duration` seconds: the hint's demonstration. */
  demo: (path: [number, number][], duration: number) => void;
  dispose: () => void;
};

const QUAD_VERT = /* glsl */ `
varying vec2 vUv;
void main() {
  vUv = uv;
  gl_Position = vec4(position.xy, 0.0, 1.0);
}
`;

// The pile field: the stroke since the last frame (a capsule from A to B) pulls the pile toward the
// stroke's direction measured against the nap; everything relaxes toward rest.
const PILE_FRAG = /* glsl */ `
precision highp float;
uniform sampler2D uPrev;
uniform vec2 uA;
uniform vec2 uB;
uniform float uAspect;
uniform float uRadius;
uniform float uTarget;
uniform float uStrength;
uniform float uKeep;
varying vec2 vUv;

float segment(vec2 p, vec2 a, vec2 b) {
  vec2 pa = p - a, ba = b - a;
  float h = clamp(dot(pa, ba) / max(dot(ba, ba), 1e-8), 0.0, 1.0);
  return length(pa - ba * h);
}

void main() {
  float pile = texture2D(uPrev, vUv).r * uKeep;
  vec2 s = vec2(1.0, 1.0 / uAspect); // distances in canvas widths, like the radius
  float d = segment(vUv * s, uA * s, uB * s);
  // A soft round brush: full in its core, feathered at its rim (fingertip, not a stamp).
  float w = (1.0 - smoothstep(uRadius * 0.25, uRadius, d)) * uStrength;
  pile = mix(pile, uTarget, clamp(w, 0.0, 1.0));
  gl_FragColor = vec4(pile, 0.0, 0.0, 1.0);
}
`;

const VELVET_FRAG = /* glsl */ `
precision highp float;
uniform sampler2D uRest;
uniform sampler2D uLight;
uniform sampler2D uDark;
uniform sampler2D uMask;
uniform sampler2D uPile;
uniform vec2 uNap;
uniform vec2 uSize;
varying vec2 vUv;

float hash(vec2 p) {
  return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453);
}

// Fibre streaks: value noise stretched along the nap, so a brushed patch shows the lie of the pile.
float fibres(vec2 px) {
  vec2 n = normalize(uNap);
  vec2 q = vec2(dot(px, vec2(-n.y, n.x)), dot(px, n) * 0.08);
  vec2 i = floor(q), f = fract(q);
  f = f * f * (3.0 - 2.0 * f);
  float a = hash(i), b = hash(i + vec2(1.0, 0.0)), c = hash(i + vec2(0.0, 1.0)), d = hash(i + vec2(1.0, 1.0));
  return mix(mix(a, b, f.x), mix(c, d, f.x), f.y);
}

void main() {
  float pile = texture2D(uPile, vUv).r;
  float m = texture2D(uMask, vUv).r;
  vec3 rest = texture2D(uRest, vUv).rgb;
  vec3 brushed = pile >= 0.0 ? texture2D(uLight, vUv).rgb : texture2D(uDark, vUv).rgb;
  float k = abs(pile);
  float grain = (fibres(vUv * uSize * 0.5) - 0.5) * 0.06 * k;
  // The renders are true to the cloth but quiet; the hand's mark is lifted a little so it reads at a glance.
  float gain = pile >= 0.0 ? 1.5 : 2.1; // against the pile, velvet shades deeper than it brightens
  vec3 col = clamp(rest + (brushed - rest) * k * gain, 0.0, 1.0) * (1.0 + grain);
  // Paint only where the pile has moved; the plate is the velvet everywhere else.
  float a = m * smoothstep(0.0, 0.12, k);
  gl_FragColor = vec4(col * a, a);
}
`;

function loadTexture(loader: THREE.TextureLoader, url: string): Promise<THREE.Texture> {
  return new Promise((resolve, reject) => {
    loader.load(
      url,
      (tex) => {
        // Pixels pass through untouched: the canvas must match the plate beneath it exactly.
        tex.colorSpace = THREE.NoColorSpace;
        // Mipmapped, so it is resampled as the browser resamples the plate beneath.
        tex.minFilter = THREE.LinearMipmapLinearFilter;
        tex.magFilter = THREE.LinearFilter;
        tex.generateMipmaps = true;
        resolve(tex);
      },
      undefined,
      reject,
    );
  });
}

export async function createVelvetTouch(o: VelvetTouchOptions): Promise<VelvetTouch> {
  const loader = new THREE.TextureLoader();
  const [rest, light, dark, mask] = await Promise.all(
    [o.rest, o.light, o.dark, o.mask].map((url) => loadTexture(loader, url)),
  );
  // Abandoned while loading (the component went away): take nothing further, the canvas is someone else's.
  if (o.signal?.aborted) {
    [rest, light, dark, mask].forEach((t) => t.dispose());
    throw new DOMException("Velvet touch abandoned", "AbortError");
  }
  const crop = rest.image as HTMLImageElement;
  const aspect = crop.naturalWidth / crop.naturalHeight;

  const renderer = new THREE.WebGLRenderer({ canvas: o.canvas, alpha: true, premultipliedAlpha: true, antialias: false });
  renderer.outputColorSpace = THREE.LinearSRGBColorSpace;
  renderer.setClearColor(0x000000, 0);
  const camera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  const quad = new THREE.PlaneGeometry(2, 2);

  // The pile field: about one texel per two plate pixels is enough (the brush is soft).
  const fieldW = Math.max(64, Math.round(crop.naturalWidth / 2));
  const fieldH = Math.max(32, Math.round(crop.naturalHeight / 2));
  const target = () =>
    new THREE.WebGLRenderTarget(fieldW, fieldH, {
      type: THREE.HalfFloatType,
      format: THREE.RGBAFormat,
      minFilter: THREE.LinearFilter,
      magFilter: THREE.LinearFilter,
      depthBuffer: false,
    });
  let read = target();
  let write = target();

  const pileMat = new THREE.ShaderMaterial({
    vertexShader: QUAD_VERT,
    fragmentShader: PILE_FRAG,
    uniforms: {
      uPrev: { value: read.texture },
      uA: { value: new THREE.Vector2(-9, -9) },
      uB: { value: new THREE.Vector2(-9, -9) },
      uAspect: { value: aspect },
      uRadius: { value: o.radius },
      uTarget: { value: 0 },
      uStrength: { value: 0 },
      uKeep: { value: 1 },
    },
    depthTest: false,
    depthWrite: false,
  });
  const pileScene = new THREE.Scene();
  pileScene.add(new THREE.Mesh(quad, pileMat));

  const nap = new THREE.Vector2(o.nap[0], -o.nap[1]).normalize(); // to uv space (y up)
  const velvetMat = new THREE.ShaderMaterial({
    vertexShader: QUAD_VERT,
    fragmentShader: VELVET_FRAG,
    uniforms: {
      uRest: { value: rest },
      uLight: { value: light },
      uDark: { value: dark },
      uMask: { value: mask },
      uPile: { value: read.texture },
      uNap: { value: nap },
      uSize: { value: new THREE.Vector2(crop.naturalWidth, crop.naturalHeight) },
    },
    // The output is already premultiplied and the buffer is cleared each frame: write it as it is
    // (blending would multiply by alpha twice and darken every soft edge).
    blending: THREE.NoBlending,
    depthTest: false,
    depthWrite: false,
  });
  const scene = new THREE.Scene();
  scene.add(new THREE.Mesh(quad, velvetMat));

  // Clear both fields to rest.
  for (const rt of [read, write]) {
    renderer.setRenderTarget(rt);
    renderer.clear();
  }
  renderer.setRenderTarget(null);

  const resize = () => {
    const rect = o.canvas.getBoundingClientRect();
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    renderer.setSize(Math.max(1, rect.width), Math.max(1, rect.height), false);
    draw(performance.now());
  };

  // Pointer → stroke segments in uv (y up). The stroke is consumed each frame.
  let last: THREE.Vector2 | null = null;
  const pending: { a: THREE.Vector2; b: THREE.Vector2 }[] = [];
  let lastInput = 0;
  let frame = 0;
  let prevTime = 0;
  let touched = false;

  const toUv = (clientX: number, clientY: number) => {
    const rect = o.canvas.getBoundingClientRect();
    return new THREE.Vector2((clientX - rect.left) / rect.width, 1 - (clientY - rect.top) / rect.height);
  };

  const stroke = (p: THREE.Vector2) => {
    if (last && last.distanceToSquared(p) > 1e-10) pending.push({ a: last.clone(), b: p.clone() });
    last = p;
    lastInput = performance.now();
    wake();
  };

  const firstTouch = () => {
    if (touched) return;
    touched = true;
    o.onFirstTouch?.();
  };

  const onDown = (e: PointerEvent) => {
    last = toUv(e.clientX, e.clientY);
    if (e.pointerType !== "mouse") o.canvas.setPointerCapture?.(e.pointerId);
  };
  const onMove = (e: PointerEvent) => {
    // A mouse brushes by passing over the cloth; a finger or pen when pressed.
    if (e.pointerType !== "mouse" && e.buttons === 0) return;
    const events = e.getCoalescedEvents?.() ?? [e];
    for (const ev of events.length ? events : [e]) stroke(toUv(ev.clientX, ev.clientY));
    firstTouch();
  };
  const onLeave = () => {
    last = null;
  };
  const onUp = (e: PointerEvent) => {
    if (e.pointerType !== "mouse") last = null;
  };
  o.canvas.addEventListener("pointerdown", onDown);
  o.canvas.addEventListener("pointermove", onMove);
  o.canvas.addEventListener("pointerleave", onLeave);
  o.canvas.addEventListener("pointercancel", onLeave);
  o.canvas.addEventListener("pointerup", onUp);

  const step = (a: THREE.Vector2, b: THREE.Vector2, keep: number) => {
    const dir = new THREE.Vector2().subVectors(b, a);
    const len = dir.length();
    const u = pileMat.uniforms;
    if (len > 0) {
      dir.divideScalar(len);
      // With the nap → +1 (smooth, lighter); against → -1 (raised, deeper); across → in between.
      u.uTarget.value = THREE.MathUtils.clamp(dir.dot(nap) * 1.25, -1, 1);
      // A quick stroke presses harder than a hesitant one.
      u.uStrength.value = THREE.MathUtils.clamp(len / (o.radius * 0.6), 0.3, 0.9);
      u.uA.value.copy(a);
      u.uB.value.copy(b);
    } else {
      u.uStrength.value = 0;
    }
    u.uKeep.value = keep;
    u.uPrev.value = read.texture;
    renderer.setRenderTarget(write);
    renderer.render(pileScene, camera);
    [read, write] = [write, read];
  };

  const draw = (now: number) => {
    const dt = prevTime ? Math.min(0.1, (now - prevTime) / 1000) : 0;
    prevTime = now;
    const keep = Math.pow(0.5, dt / o.halfLife);
    if (pending.length) {
      // The first segment carries this frame's relaxation; the rest only add.
      pending.forEach((s, i) => step(s.a, s.b, i === 0 ? keep : 1));
      pending.length = 0;
    } else {
      step(new THREE.Vector2(), new THREE.Vector2(), keep);
    }
    renderer.setRenderTarget(null);
    velvetMat.uniforms.uPile.value = read.texture;
    renderer.render(scene, camera);
  };

  // Marks fade by half every halfLife seconds: after ~7 half-lives they are below a 1/128 step.
  const settleMs = o.halfLife * 7 * 1000;
  const tick = (now: number) => {
    frame = 0;
    draw(now);
    if (now - lastInput < settleMs || demoing) frame = requestAnimationFrame(tick);
    else prevTime = 0;
  };
  const wake = () => {
    if (!frame) {
      prevTime = 0;
      frame = requestAnimationFrame(tick);
    }
  };

  let demoing = false;
  let demoFrame = 0;
  const demo = (path: [number, number][], duration: number) => {
    if (path.length < 2) return;
    cancelAnimationFrame(demoFrame);
    demoing = true;
    last = null;
    const start = performance.now();
    const lengths = [0];
    for (let i = 1; i < path.length; i++) {
      lengths.push(lengths[i - 1] + Math.hypot(path[i][0] - path[i - 1][0], path[i][1] - path[i - 1][1]));
    }
    const total = lengths[lengths.length - 1];
    const at = (s: number): THREE.Vector2 => {
      let i = 1;
      while (i < lengths.length - 1 && lengths[i] < s) i++;
      const t = (s - lengths[i - 1]) / Math.max(1e-9, lengths[i] - lengths[i - 1]);
      const x = path[i - 1][0] + (path[i][0] - path[i - 1][0]) * t;
      const y = path[i - 1][1] + (path[i][1] - path[i - 1][1]) * t;
      return new THREE.Vector2(x, 1 - y);
    };
    const run = (now: number) => {
      const t = Math.min(1, (now - start) / (duration * 1000));
      const eased = t < 0.5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2;
      stroke(at(eased * total));
      if (t < 1) demoFrame = requestAnimationFrame(run);
      else {
        demoing = false;
        last = null;
      }
    };
    demoFrame = requestAnimationFrame(run);
  };

  const ro = new ResizeObserver(resize);
  ro.observe(o.canvas);
  resize();

  return {
    demo,
    dispose: () => {
      cancelAnimationFrame(frame);
      cancelAnimationFrame(demoFrame);
      ro.disconnect();
      o.canvas.removeEventListener("pointerdown", onDown);
      o.canvas.removeEventListener("pointermove", onMove);
      o.canvas.removeEventListener("pointerleave", onLeave);
      o.canvas.removeEventListener("pointercancel", onLeave);
      o.canvas.removeEventListener("pointerup", onUp);
      read.dispose();
      write.dispose();
      pileMat.dispose();
      velvetMat.dispose();
      quad.dispose();
      [rest, light, dark, mask].forEach((t) => t.dispose());
      // The canvas (and its context) may be taken up again (React remounts in development): leave the
      // context's unpack state as a fresh one has it.
      const gl = renderer.getContext();
      gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
      gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
      renderer.dispose();
    },
  };
}
