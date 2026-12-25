import { gsap, ScrollTrigger } from "@/lib/gsap";
import type Lenis from "lenis";

import { watchSmoothScroll } from "@/lib/smooth-scroll";

/*
 * The settle, shared by the homepage's scored sections (Line House, the whole-design plan).
 * Once the reader stops scrolling between two rests of a section's score, the scroll glides on
 * to the next rest in the direction it was going (or back, if it had only just left one), so
 * every event the scroll starts completes. It takes over at the scroll's own speed (no hitch),
 * is unhurried for a chapter and brief for a step back, and gives way the moment the reader
 * scrolls again. With smooth scrolling it steers Lenis (whose glide would otherwise fight it);
 * otherwise the page's own scroll. Development aid: ?settle=0 leaves the scroll where it stops.
 *
 * A jump to another part of the page (an in-page link, the menu) is never settled: that scroll is
 * on its way somewhere, not left between two rests (a native smooth scroll passing through would
 * otherwise be taken over, and stopped here). Marked by the click that starts it; over at the
 * reader's next input.
 */
let travelling = false;
const onLinkClick = (event: MouseEvent) => {
  const link = (event.target as Element | null)?.closest?.<HTMLAnchorElement>("a[href]");
  if (!link) return;
  const url = new URL(link.href, location.href);
  if (url.hash.length > 1 && url.pathname === location.pathname && url.search === location.search) travelling = true;
};
export interface SettleOptions {
  /** The section's scroll trigger (its direction, on native scrolling). */
  trigger: ScrollTrigger;
  /** The scroll positions (px) between which the settle acts. */
  range: () => [number, number];
  /** Scroll position (px) ⇄ score time. */
  toScore: (y: number) => number;
  toScroll: (score: number) => number;
  /** Where to settle from score time `t`, going in `direction` (1 or -1); null: nowhere. */
  target: (t: number, direction: number) => number | null;
  /**
   * A soft stop at this score time (a rest worth arriving at). A reader's quick downward flick
   * (wheel or trackpad) that would carry the page on past it is caught and brought to rest there,
   * easing out of the flick's own speed; the flick's tail is let die away before the page will move
   * again. Once on each way through: the next scroll goes on freely, and it is armed again only after
   * the reader has gone back a screen. Never for keys, the scrollbar, links or touch.
   */
  stop?: number;
  /** The same on the way up: a soft stop at this score time, for a flick (and, with `dwell`, a glide) going back. */
  back?: number;
  /**
   * Where several soft stops follow each other, each keeps to its own part of the page: it catches only
   * between these positions (px), and there every time, whichever way the reader has been before.
   */
  within?: () => [number, number];
  /**
   * Hold at the soft stop however the page arrives there on its way: also when the settle itself
   * glides onto it, what is left of the same scroll is absorbed, and only a new one goes on.
   */
  dwell?: boolean;
  /**
   * How far the scene at the soft stop has arrived (0 to 1), when it plays in its own time: the page holds
   * until it is in. Asked for the stop on the way down (1) or up (-1).
   */
  arriving?: (way: 1 | -1) => number;
  /** How long (s) the page holds at most for a scene that is still arriving. */
  patience?: number;
  /**
   * Where the page goes from the soft stop (px). A new scroll made while the scene is still arriving is
   * not lost: the scene completes, stands for a moment, and the page goes on by itself.
   */
  onward?: () => number;
  /**
   * On the way down the scene always comes to a stand, whatever the scroll: the page holds until it is wholly
   * in and has stood this long (s), and then goes on only with a scroll made after a pause. What is scrolled
   * before that is let go, not remembered.
   */
  stands?: number;
}

/** A pause this long (ms) between two wheel steps, or a step this many times larger than the ones
 *  dying away before it, is a new scroll and not the tail of the last. */
const NEW_AFTER = 180;
const NEW_LARGER = 2.5;
/** The pause (ms) before a scroll that may leave a scene that `stands`: longer than any inside one flick. */
const NEW_AT_REST = 250;
/** Arrived this far, the scene may be left. */
const MAY_LEAVE = 0.62;
/** Before that, a new scroll made this long (ms) after the one that brought the page here is remembered. */
const HEARD_AFTER = 250;
/** How long a scene stands before a remembered scroll takes the page on (s). */
const STAND = 0.25;

/** The usual rule between rests: on into the next once `commit` of the way there, else back. */
export function restRule(rests: number[], commit: number) {
  const first = rests[0];
  const last = rests[rests.length - 1];
  return (t: number, direction: number): number => {
    const next = rests.findIndex((r) => r > t + 1e-3);
    if (next <= 0) return Math.min(last, Math.max(first, t));
    const a = rests[next - 1];
    const b = rests[next];
    const into = (t - a) / (b - a);
    if (into < 0.012) return a;
    if (direction >= 0) return into < commit ? a : b;
    return into > 1 - commit ? b : a;
  };
}

/** Starts the settle; returns its cleanup. */
export function settleScroll({ trigger, range, toScore, toScroll, target, stop, back, within, dwell = false, arriving, patience = 1.6, onward, stands }: SettleOptions) {
  let lenis: Lenis | null = null;
  const off = process.env.NODE_ENV !== "production" && new URLSearchParams(window.location.search).get("settle") === "0";
  const pos = { y: 0 };
  let tween: gsap.core.Tween | null = null;
  let dir = 1;
  let pointerDown = false;
  const halt = () => {
    tween?.kill();
    tween = null;
    landing = 0;
  };
  // The soft stop: caught once on this way through; holding (on the way down, 1, or up, -1) while the flick dies away.
  let caught = false;
  let holding: 0 | 1 | -1 = 0;
  let lastWheel = 0;
  const stopOn = (way: number) => (way > 0 ? stop : back);
  // Gliding onto the soft stop (dwell), and which way.
  let landing: 0 | 1 | -1 = 0;
  let cameAt = 0; // when the page was first on its way there (ms)
  // A new scroll made while the scene was still arriving: the page goes on once it has.
  let heard = false;
  const goOn = () => {
    if (tween || (arriving?.(1) ?? 1) < 1) return;
    forget();
    leave.restart(true);
  };
  const forget = () => {
    heard = false;
    leave.pause();
    gsap.ticker.remove(goOn);
  };
  const leave = gsap
    .delayedCall(STAND, () => {
      const y = lenis ? lenis.animatedScroll : window.scrollY;
      const to = onward?.() ?? y;
      release();
      if (to - y > 1) glide(to, y, 0);
    })
    .pause();
  // Since when a scene that `stands` has been wholly in (ms); 0: not yet.
  let stoodAt = 0;
  const watchIt = () => {
    if (tween || (arriving?.(1) ?? 1) < 1) stoodAt = 0;
    else stoodAt ||= performance.now();
  };
  const mustStand = () => stands !== undefined && holding > 0;
  const stood = () => stoodAt > 0 && performance.now() - stoodAt > (stands ?? 0) * 1000;
  const release = () => {
    forget();
    gsap.ticker.remove(watchIt);
    stoodAt = 0;
    quiet.pause();
    giveUp.pause();
    if (!holding) return;
    holding = 0;
    lenis?.start();
  };
  const quiet = gsap
    .delayedCall(0.3, () => {
      if (heard || leave.isActive()) return;
      if (mustStand() ? !stood() : (arriving?.(holding || 1) ?? 1) < MAY_LEAVE) quiet.restart(true);
      else release();
    })
    .pause();
  // (Once it stands, the end of the scroll lets go of it: see quiet.)
  const giveUp = gsap.delayedCall(patience, () => stoodAt || release()).pause();
  const glide = (to: number, y0: number, v0: number, onDone?: () => void) => {
    const d = to - y0;
    const T = Math.min(1.6, Math.max(0.5, 0.45 + (0.9 * Math.abs(d)) / window.innerHeight));
    // A cubic that leaves at the scroll's present speed and lands at rest.
    const m0 = Math.min(3, Math.max(-1.5, (v0 * T) / d));
    const ease = (s: number) => (s * s * s - 2 * s * s + s) * m0 + (3 - 2 * s) * s * s;
    pos.y = y0;
    tween = gsap.to(pos, {
      y: to,
      duration: T,
      ease,
      onUpdate: () => scrollTo(pos.y),
      onComplete: () => {
        tween = null;
        onDone?.();
      },
    });
  };
  const holdHere = (way: 1 | -1) => {
    if (!landing) cameAt = performance.now();
    if (way > 0) caught = true;
    holding = way;
    if (mustStand()) gsap.ticker.add(watchIt);
    lenis?.stop();
  };
  const letDieAway = () => {
    quiet.restart(true);
    giveUp.restart(true);
  };
  const onSmoothScroll = () => {
    if (!lenis || off) return;
    const y = lenis.animatedScroll;
    if (stop !== undefined && y < toScroll(stop - 1)) caught = false;
    const way = lenis.direction;
    const rest = stopOn(way);
    if (!way || rest === undefined) return;
    if (within) {
      const [a, b] = within();
      if (y < a - 2 || y > b + 2) return;
    } else if (caught && way > 0) return;
    if (holding || tween || pointerDown) return;
    if (performance.now() - lastWheel > 400) return;
    const at = toScroll(rest);
    if ((at - y) * way <= 1 || (lenis.targetScroll - at) * way <= 1) return;
    const v0 = lenis.velocity * 60;
    holdHere(way);
    glide(at, y, v0, letDieAway);
  };
  const scrollTo = (y: number) => (lenis ? lenis.scrollTo(y, { immediate: true, force: true }) : window.scrollTo(0, y));
  const settle = () => {
    // (Back from a story, the page is being put where the visitor left it.)
    if (tween || pointerDown || off || travelling || "return" in document.documentElement.dataset) return;
    // Where the scroll is heading (Lenis may still be gliding there), and where it is.
    const heading = lenis ? lenis.targetScroll : window.scrollY;
    const y0 = lenis ? lenis.animatedScroll : window.scrollY;
    const [r0, r1] = range();
    if (r1 <= r0 || heading < r0 + 1 || heading > r1 - 1) return;
    const rest = target(toScore(heading), dir);
    if (rest === null) return;
    const to = toScroll(rest);
    if (Math.abs(to - y0) < 1) return;
    const way = to > y0 ? 1 : -1;
    const lands = dwell && !!lenis && rest === stopOn(way);
    glide(to, y0, lenis ? lenis.velocity * 60 : 0, () => {
      landing = 0;
      if (!lands) return;
      holdHere(way);
      letDieAway();
    });
    landing = lands ? way : 0;
    if (lands) cameAt = performance.now();
  };
  const later = gsap.delayedCall(0.16, settle).pause();
  // Smooth scrolling: each wheel step says which way the reader is going; the settle waits for a
  // pause. Lenis is followed as it starts and stops (it may start after this section is set up).
  let offWheel: (() => void) | undefined;
  let offScroll: (() => void) | undefined;
  const unwatch = watchSmoothScroll((next) => {
    halt();
    release();
    offWheel?.();
    offScroll?.();
    lenis = next;
    let low = 0; // what the present scroll's steps have died away to
    offWheel = next?.on("virtual-scroll", ({ deltaY }: { deltaY: number }) => {
      const now = performance.now();
      const size = Math.abs(deltaY);
      const pause = now - lastWheel;
      const fresh = pause > NEW_AFTER || (size > 12 && size > low * NEW_LARGER);
      low = fresh ? size : Math.min(low, size);
      lastWheel = now;
      const arrived = arriving?.(holding || landing || 1) ?? (tween ? 0 : 1);
      // Still scrolling the same way as the page glides onto the stop: it lands all the same.
      if (landing && deltaY * landing > 0) holdHere(landing);
      // Held at a soft stop: the flick's own tail is absorbed until it dies away. A new scroll goes
      // on at once, or, made while the scene was still arriving, as soon as it stands; turning back, always.
      const mayLeave = mustStand() ? stood() && pause > NEW_AT_REST : fresh && arrived >= MAY_LEAVE;
      if (holding && deltaY * holding > -2 && !mayLeave) {
        if (fresh && onward && holding > 0 && now - cameAt > HEARD_AFTER && !heard && !leave.isActive()) {
          heard = true;
          gsap.ticker.add(goOn);
        }
        if (!tween) quiet.restart(true);
        return;
      }
      // Left while the scroll was still gliding to a scene already in place: it leaves from there.
      const held = stopOn(holding);
      if (holding && tween && deltaY * holding > 0 && held !== undefined) {
        halt();
        scrollTo(toScroll(held));
      }
      release();
      halt();
      if (deltaY) dir = Math.sign(deltaY);
      later.restart(true);
    });
    offScroll = next?.on("scroll", onSmoothScroll);
  });
  // Native scrolling (touch, keys, the scrollbar): it settles once the scroll has stopped.
  const onEnd = () => {
    if (tween || lenis?.isScrolling === "smooth") return;
    dir = trigger.direction;
    later.restart(true);
  };
  const onInput = (event: Event) => {
    travelling = false;
    if (event.type === "pointerdown") pointerDown = true;
    if (event.type === "wheel" && lenis) return;
    // Any other input (a key, a touch, a click) ends a hold at once.
    release();
    halt();
  };
  const onUp = () => {
    pointerDown = false;
  };
  const inputs = ["wheel", "touchstart", "pointerdown", "keydown"] as const;
  inputs.forEach((type) => window.addEventListener(type, onInput, { capture: true, passive: true }));
  window.addEventListener("pointerup", onUp, { passive: true });
  window.addEventListener("click", onLinkClick, { capture: true });
  ScrollTrigger.addEventListener("scrollEnd", onEnd);
  return () => {
    halt();
    release();
    later.kill();
    quiet.kill();
    giveUp.kill();
    leave.kill();
    unwatch();
    offWheel?.();
    offScroll?.();
    inputs.forEach((type) => window.removeEventListener(type, onInput, { capture: true }));
    window.removeEventListener("pointerup", onUp);
    window.removeEventListener("click", onLinkClick, { capture: true });
    ScrollTrigger.removeEventListener("scrollEnd", onEnd);
  };
}

/*
 * The site header steps aside while a pinned section holds the screen. Several sections may
 * ask at once (one hands over to the next): the root keeps the attribute while any of them does.
 */
const holding = new Set<string>();
export function holdHeader(key: string, on: boolean) {
  if (on) holding.add(key);
  else holding.delete(key);
  document.documentElement.toggleAttribute("data-header-hold", holding.size > 0);
}
