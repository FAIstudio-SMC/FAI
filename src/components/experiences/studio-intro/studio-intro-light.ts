/*
 * Studio introduction — the first light of the day on the studio's wall.
 *
 * The statement is set like lettering mounted a little off a limewashed wall.
 * While the visitor stays with it, the wall dims to the hour before sunrise,
 * then one leaning patch of sun (the same light the Rotunda follows through
 * the day) rises on the first step of the statement and moves down the cascade
 * in reading order. Where it falls, the letters cast short shadows. At the end
 * daylight fills the wall and the page is ivory again, ready for the Rotunda.
 *
 * Only light moves: the words never do. The wall and the patch are painted on a
 * 2D canvas behind the text; the letter shadows are an aria-hidden copy of the
 * statement, painted in the colour of the wall in shade and offset along the
 * light, so they are invisible except where the sun falls.
 */
import { gsap, ScrollTrigger } from "@/lib/gsap";

type RGB = readonly [number, number, number];

/** The page (--c-ivory) and the same wall in the cool shade before sunrise. */
const IVORY: RGB = [245, 241, 233];
const SHADE: RGB = [214, 208, 199];
/**
 * Light added by the sun where it falls: warm at sunrise, whiter as it climbs.
 * Kept below the point where any channel clips, which would turn cream to lemon.
 */
const SUN_DAWN: RGB = [37, 31, 22];
const SUN_MORNING: RGB = [35, 32, 27];

const mix = (a: RGB, b: RGB, t: number): RGB => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
const css = (c: RGB) => `rgb(${Math.round(c[0])} ${Math.round(c[1])} ${Math.round(c[2])})`;

export interface DawnOptions {
  /** Receives the CSS variables (--ambient, --shx, --shy, --sh-o, --clock-o, --intro-units). */
  root: HTMLElement;
  /** The scroll track; the stage is sticky inside it. */
  track: HTMLElement;
  stage: HTMLElement;
  canvas: HTMLCanvasElement;
  /** The steps of the statement, in reading order (each phrase with its note). */
  steps: { phrase: HTMLElement; note: HTMLElement }[];
  /** The hour (decimal) and whether the sun is up, for the clock. */
  onHour: (hour: number, sunUp: boolean) => void;
}

export interface Dawn {
  dispose: () => void;
}

/** Where the patch rests on each step, in stage pixels: centre, half size. */
interface Patch {
  x: number;
  y: number;
  w: number;
  h: number;
}

/*
 * The morning, step by step: the lean of the patch (horizontal shift per unit
 * down, the light's direction on the wall) and the length of the letters'
 * shadows (em of each line). Low sun first: long, raking; then shorter.
 */
const LEAN = [0.62, 0.5, 0.4, 0.32];
const SHADOW = [0.034, 0.028, 0.024, 0.02];
/** Timeline position (units) at which the sun has risen, for the clock. */
const SUNRISE = 0.45;

export function createDawn(o: DawnOptions): Dawn {
  const ctx = o.canvas.getContext("2d", { alpha: false });
  if (!ctx) throw new Error("2D canvas unavailable");

  const s = { dim: 0, sun: 0, x: 0, y: 0, w: 1, h: 1, lean: LEAN[0], warmth: 0, shadow: SHADOW[0], hour: 5.5 };
  let width = 0;
  let height = 0;

  const size = () => {
    width = o.stage.clientWidth;
    height = o.stage.clientHeight;
    // One canvas pixel per CSS pixel: everything painted here is soft.
    o.canvas.width = width;
    o.canvas.height = height;
  };

  /*
   * Where the patch falls while the light is on step i. It is a window's worth
   * of sun, sized by the wall rather than by the words (a patch fitted to each
   * line would read as a highlighter): set over the latter part of the phrase
   * and its note, so its edges cross the letters, and shrinking a little as
   * the sun climbs.
   */
  const patch = (i: number): Patch => {
    const stage = o.stage.getBoundingClientRect();
    const p = o.steps[i].phrase.getBoundingClientRect();
    const n = o.steps[i].note.getBoundingClientRect();
    const t = i / Math.max(1, o.steps.length - 1);
    const portrait = height > width;
    const w = width * (portrait ? 0.36 - 0.06 * t : 0.2 - 0.04 * t);
    const h = height * (portrait ? 0.13 - 0.025 * t : 0.23 - 0.05 * t);
    return {
      x: p.left - stage.left + p.width * 0.6,
      y: (p.top + n.bottom) / 2 - stage.top + height * 0.02,
      w,
      h,
    };
  };

  // A soft, leaning parallelogram of light, added to the wall. The shape is
  // drawn far off the canvas and only its blurred shadow lands in place, which
  // gives a true penumbra in every browser.
  const OFF = 30000;
  const paintPatch = (color: RGB, blur: number, grow: number) => {
    const w = s.w * grow;
    const h = s.h * grow;
    const k = s.lean;
    ctx.save();
    ctx.shadowColor = css(color);
    ctx.shadowBlur = blur;
    ctx.shadowOffsetX = OFF;
    ctx.beginPath();
    ctx.moveTo(s.x - w - h * k - OFF, s.y - h);
    ctx.lineTo(s.x + w - h * k - OFF, s.y - h);
    ctx.lineTo(s.x + w + h * k - OFF, s.y + h);
    ctx.lineTo(s.x - w + h * k - OFF, s.y + h);
    ctx.closePath();
    ctx.fillStyle = "#000";
    ctx.fill();
    ctx.restore();
  };

  let shown = { ambient: "", shx: "", shy: "", sho: "", clock: "" };
  const render = () => {
    // The room warms a little once the sun is in it.
    const ambient = mix(IVORY, SHADE, s.dim).map((v, i) => v + s.sun * s.dim * [3, 1.5, -1][i]) as unknown as RGB;
    ctx.globalCompositeOperation = "source-over";
    ctx.fillStyle = css(ambient);
    ctx.fillRect(0, 0, width, height);

    if (s.sun > 0.002) {
      ctx.globalCompositeOperation = "lighter";
      const light = mix(SUN_DAWN, SUN_MORNING, s.warmth).map((v) => v * s.sun) as unknown as RGB;
      const blur = Math.max(10, Math.min(width, height) * 0.016);
      paintPatch(light.map((v) => v * 0.2) as unknown as RGB, blur * 7, 1.08);
      paintPatch(light, blur, 1);
    }

    // The letters' shadows fall along the light, in the colour of the wall in shade.
    const n = Math.hypot(s.lean, 1);
    const risen = tl.time() >= SUNRISE;
    const next = {
      ambient: css(ambient),
      shx: ((s.shadow * s.lean) / n).toFixed(4),
      shy: (s.shadow / n).toFixed(4),
      sho: Math.min(1, s.sun * 1.4).toFixed(3),
      // The clock comes up with the dusk of the hour before sunrise, then stays.
      clock: (risen ? 1 : s.dim).toFixed(3),
    };
    const style = o.root.style;
    if (next.ambient !== shown.ambient) style.setProperty("--ambient", next.ambient);
    if (next.shx !== shown.shx) style.setProperty("--shx", next.shx);
    if (next.shy !== shown.shy) style.setProperty("--shy", next.shy);
    if (next.sho !== shown.sho) style.setProperty("--sh-o", next.sho);
    if (next.clock !== shown.clock) style.setProperty("--clock-o", next.clock);
    shown = next;

    o.onHour(s.hour, risen);
  };

  /*
   * The timeline, in units of scroll (--intro-unit each). Values that depend on
   * the layout are functions, measured again on every refresh.
   */
  const at = (i: number, key: keyof Patch, scale = 1) => () => patch(i)[key] * scale;
  const tl = gsap.timeline({ paused: true, defaults: { ease: "none" }, onUpdate: render });

  // The patch waits, unlit, a little above and behind the first step.
  tl.set(s, { x: () => patch(0).x - width * 0.05, y: () => patch(0).y - height * 0.05, w: at(0, "w", 1.1), h: at(0, "h", 0.9), lean: LEAN[0] * 1.3 }, 0);
  // Lights down: the hour before sunrise.
  tl.to(s, { dim: 1, duration: 0.42, ease: "sine.inOut" }, 0);
  // Sunrise on the first step: the patch brightens and settles where it falls.
  tl.to(s, { sun: 1, duration: 0.55, ease: "sine.out" }, SUNRISE - 0.05);
  tl.to(s, { x: at(0, "x"), y: at(0, "y"), w: at(0, "w"), h: at(0, "h"), lean: LEAN[0], duration: 0.85, ease: "sine.out" }, SUNRISE - 0.05);
  // The morning: down the cascade, in reading order.
  for (let i = 1; i < o.steps.length; i++) {
    tl.to(
      s,
      {
        x: at(i, "x"),
        y: at(i, "y"),
        w: at(i, "w"),
        h: at(i, "h"),
        lean: LEAN[i],
        shadow: SHADOW[i],
        warmth: i / (o.steps.length - 1),
        duration: 0.68,
        ease: "sine.inOut",
      },
      i === 1 ? SUNRISE + 0.85 : ">",
    );
  }
  // Daylight fills the wall; the page is ivory again.
  tl.to(s, { dim: 0, sun: 0, duration: 0.5, ease: "sine.inOut" }, ">+0.08");
  // The clock runs through the whole of it: 05:30 to 06:30.
  tl.fromTo(s, { hour: 5.5 }, { hour: 6.5, duration: tl.duration() }, 0);

  o.root.style.setProperty("--intro-units", tl.duration().toFixed(3));

  const trigger = ScrollTrigger.create({
    trigger: o.track,
    start: "top top",
    end: "bottom bottom",
    animation: tl,
    scrub: 0.6,
    invalidateOnRefresh: true,
    onRefreshInit: size,
    onRefresh: render,
  });

  size();
  render();

  return {
    dispose: () => {
      trigger.kill();
      tl.kill();
      for (const name of ["--ambient", "--shx", "--shy", "--sh-o", "--clock-o", "--intro-units"]) o.root.style.removeProperty(name);
    },
  };
}
