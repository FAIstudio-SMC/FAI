"use client";

import Image from "next/image";
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import type { CSSProperties, MouseEvent as ReactMouseEvent, PointerEvent as ReactPointerEvent } from "react";

import { ArrowLink } from "@/components/ui/ArrowLink";
import { board, keptKey, materialAt, rooms, sampleKey, sampleOf, swatch } from "@/content/interiors";
import type { Material, Pt, Room } from "@/content/interiors";
import { interiors } from "@/content/site";
import { cx } from "@/lib/cx";
import { FULL_MOTION, gsap, ScrollTrigger } from "@/lib/gsap";
import { restRule, settleScroll } from "@/lib/scroll-settle";

import styles from "./InHand.module.css";

/*
 * Interiors: "In hand".
 *
 * Two rooms, looked at the way a designer looks at one: through a sample card held up to it. Nothing
 * is explained in words; the card shows what it is.
 *
 * - It is dealt onto the first room as the chapter comes into view, and the surface under its window
 *   swells, ×1 to ×2.6: a loupe. Its name is written beneath.
 * - Left alone, it wanders from material to material. A pointer that comes near draws it (it leans
 *   toward the hand); over the room it is in hand. On a phone it can be picked up and moved, or sent
 *   anywhere with a tap.
 * - Whatever the visitor lingers on (or clicks, or taps) flies from the card into their hand: the
 *   empty places beside "In hand" fill.
 * - One scroll takes the visitor to the second room, through a surface: the card's window opens to
 *   the whole frame on the house's slatted timber, which dissolves into the jeweller's fluted panels,
 *   and the jeweller's opens out from them. The stage is held for that one scroll only (a soft stop),
 *   and lets go on the next.
 * - The chapter closes on a first board, begun with what they kept, the way every FAI interior begins.
 *
 * The stage is a sticky screen in a short track (its length is set in CSS). With reduced motion the
 * card is simply there and the rooms change in place.
 */
const MAG = 2.6;
/** In the passage between rooms the surface fills the frame: closer still. */
const PASS_MAG = 5;
/** The card follows a hand closely; left alone, it glides. */
const FOLLOW = { hand: 0.24, alone: 0.06 };
/** Lingering this long (ms) keeps a sample. */
const KEEP_MS = 1100;
/** Most samples held, and on the board. */
const HOLD = 5;
/** Left alone, the card moves on this often (ms). */
const WANDER_MS = 2600;
/** How far into the held scroll (of its length) the second room is taken, and where it rests. */
const SWITCH = 0.17;
const REST = 0.55;
/** The board's samples, laid by hand: a slight turn each. */
const TURN = [-1.1, 1.4, -0.6, 0.9, -1.5];

type Engine = {
  aim: (p: Pt) => void;
  /** A pointer over the room takes the card in hand; leaving gives it back. */
  hold: (on: boolean) => void;
  /** A pointer near (not over) the room: the card leans toward it; null: it straightens. */
  lean: (client: { x: number; y: number } | null) => void;
  /** A deliberate look (a click, a tap, a chosen material): kept at once. */
  keep: (id: string | null) => void;
  touched: () => void;
};

const focusOf = (room: Room, id: string) => room.materials.find((m) => m.id === id)!.focus;
const clamp = (v: number, a: number, b: number) => Math.min(b, Math.max(a, v));
const lerp = (a: number, b: number, k: number) => a + (b - a) * k;

export function InHand() {
  const [ri, setRi] = useState(0);
  const room = rooms[ri];
  const [active, setActive] = useState<string | null>(room.tour[0]);
  const [label, setLabel] = useState<Material>(room.materials[0]);
  const [looking, setLooking] = useState(false);
  const [kept, setKept] = useState<string[]>([]);
  const [near, setNear] = useState(false);
  const [ready, setReady] = useState<Record<string, boolean>>({});

  const sectionRef = useRef<HTMLElement>(null);
  const trackRef = useRef<HTMLDivElement>(null);
  const stageRef = useRef<HTMLDivElement>(null);
  const windowRef = useRef<HTMLDivElement>(null);
  const cardRef = useRef<HTMLDivElement>(null);
  const lensRef = useRef<HTMLSpanElement>(null);
  const cardLabelRef = useRef<HTMLSpanElement>(null);
  const passRef = useRef<HTMLDivElement>(null);
  const passFromRef = useRef<HTMLSpanElement>(null);
  const passToRef = useRef<HTMLSpanElement>(null);
  const trayRef = useRef<HTMLUListElement>(null);
  const boardRef = useRef<HTMLUListElement>(null);
  const pics = useRef<(HTMLDivElement | null)[]>([]);
  const engine = useRef<Engine | null>(null);
  const readyRef = useRef(ready);
  /** Where the last kept sample left the card (for its flight into the hand). */
  const flight = useRef<DOMRect | null>(null);
  const drag = useRef<{ id: number; dx: number; dy: number } | null>(null);

  useEffect(() => {
    readyRef.current = ready;
  }, [ready]);

  // The card, its wandering, the keeping and the passage between rooms (refs, a loop and timers;
  // React hears only what changed).
  useEffect(() => {
    const track = trackRef.current;
    const stage = stageRef.current;
    const frame = windowRef.current;
    const card = cardRef.current;
    const lens = lensRef.current;
    const cardLabel = cardLabelRef.current;
    const pass = passRef.current;
    const passFrom = passFromRef.current;
    const passTo = passToRef.current;
    if (!track || !stage || !frame || !card || !lens || !cardLabel || !pass || !passFrom || !passTo) return;
    const reduce = !window.matchMedia(FULL_MOTION).matches;

    let index = 0;
    let want = 0;
    let at: Pt = focusOf(rooms[0], rooms[0].tour[0]);
    let target = at;
    let mag = reduce ? MAG : 1;
    let raf = 0;
    let named: string | null = rooms[0].tour[0];
    let tilt = 0;
    let lift = 0;
    let lean = { x: 0, y: 0 };
    let leanTo = { x: 0, y: 0 };
    /** The card's arrival: an offset and a turn that fall away as it lands. */
    const arrival = { x: 0, y: 0, turn: 0 };
    let lastX: number | null = null;
    let inHand = false;
    let touchedAt = -Infinity;
    let live = false;
    let dealt = false;
    let busy = false;
    let wanderAt = 0;
    const scores: Record<string, number> = {};
    const held: string[] = [];
    const tweens: (gsap.core.Tween | gsap.core.Timeline)[] = [];

    const box = (i: number) => {
      const pic = pics.current[i]!;
      return { left: pic.offsetLeft, top: pic.offsetTop, w: pic.offsetWidth, h: pic.offsetHeight };
    };
    const image = (i: number) => (readyRef.current[rooms[i].key] ? rooms[i].hd.src : rooms[i].plate.src);

    // The window is centred on the point, magnifying the image around it; the card tips a little as
    // it is carried and lifts (its shadow opens) with the speed.
    const draw = () => {
      const g = box(index);
      const win = lens.offsetWidth;
      const pad = lens.offsetLeft;
      const px = (at[0] / 100) * g.w;
      const py = (at[1] / 100) * g.h;
      const x = g.left + px + lean.x + arrival.x;
      const y = g.top + py + lean.y + arrival.y;
      const vx = lastX === null ? 0 : x - lastX;
      lastX = x;
      if (!reduce) {
        tilt += (clamp(vx * 0.45 + lean.x * 0.12, -7, 7) - tilt) * 0.12;
        lift += (clamp(Math.abs(vx) / 12 + Math.hypot(lean.x, lean.y) / 30, 0, 1) - lift) * 0.12;
      }
      card.style.transform = `translate3d(${(x - pad - win / 2).toFixed(1)}px, ${(y - pad - win / 2).toFixed(1)}px, 0) rotate(${(tilt + arrival.turn).toFixed(2)}deg)`;
      card.style.setProperty("--lift", lift.toFixed(3));
      lens.style.backgroundSize = `${(g.w * mag).toFixed(1)}px ${(g.h * mag).toFixed(1)}px`;
      lens.style.backgroundPosition = `${(win / 2 - px * mag).toFixed(1)}px ${(win / 2 - py * mag).toFixed(1)}px`;
      // The name is written as the loupe comes to strength.
      cardLabel.style.opacity = ((mag - 1) / (MAG - 1)).toFixed(3);
      const m = materialAt(rooms[index], at);
      const id = m ? m.id : null;
      if (id !== named) {
        named = id;
        setActive(id);
        if (m) setLabel(m);
      }
    };

    const step = () => {
      const k = reduce ? 1 : inHand ? FOLLOW.hand : FOLLOW.alone;
      at = [at[0] + (target[0] - at[0]) * k, at[1] + (target[1] - at[1]) * k];
      lean = { x: lean.x + (leanTo.x - lean.x) * 0.08, y: lean.y + (leanTo.y - lean.y) * 0.08 };
      draw();
      const still =
        Math.abs(target[0] - at[0]) < 0.02 &&
        Math.abs(target[1] - at[1]) < 0.02 &&
        Math.abs(leanTo.x - lean.x) < 0.1 &&
        Math.abs(leanTo.y - lean.y) < 0.1;
      raf = still && Math.abs(tilt) < 0.02 && lift < 0.005 ? 0 : requestAnimationFrame(step);
    };
    const wake = () => {
      if (!raf) raf = requestAnimationFrame(step);
    };

    // Within what the frame shows of the room; moving on its own, the card keeps its window inside.
    const aim = (p: Pt, within = false) => {
      const g = box(index);
      const m = within ? lens.offsetWidth / 2 + 6 : 0;
      const x0 = ((m - g.left) / g.w) * 100;
      const y0 = ((m - g.top) / g.h) * 100;
      const x1 = ((frame.offsetWidth - m - g.left) / g.w) * 100;
      const y1 = ((frame.offsetHeight - m - g.top) / g.h) * 100;
      target = [clamp(p[0], x0 + 1, x1 - 1), clamp(p[1], y0 + 1, y1 - 1)];
      wake();
    };

    const keep = (key: string) => {
      if (held.includes(key)) return;
      held.push(key);
      // Full hands: the one lingered on least goes back.
      if (held.length > HOLD) {
        const others = held.slice(0, -1);
        const least = others.reduce((a, b) => ((scores[a] ?? 0) <= (scores[b] ?? 0) ? a : b));
        held.splice(held.indexOf(least), 1);
      }
      flight.current = reduce ? null : lens.getBoundingClientRect();
      setKept(held.slice());
    };

    // Lingering counts only for a hand (a pointer, or a tap or a drag, for a few seconds after).
    const linger = window.setInterval(() => {
      if (!live || busy || document.hidden || !named) return;
      if (!inHand && performance.now() - touchedAt > 4000) return;
      const key = sampleKey(rooms[index], named);
      scores[key] = (scores[key] ?? 0) + 200;
      if (scores[key] >= KEEP_MS) keep(key);
    }, 200);

    // Left alone, the card moves on through what the room is made of.
    let wanderStep = 0;
    const wander = window.setInterval(() => {
      if (!live || !dealt || busy || inHand || performance.now() - touchedAt < 6000) return;
      if (performance.now() - wanderAt < WANDER_MS - 50) return;
      const tour = rooms[index].tour;
      wanderStep = (wanderStep + 1) % tour.length;
      wanderAt = performance.now();
      aim(focusOf(rooms[index], tour[wanderStep]), true);
    }, 250);

    const show = (i: number) => {
      index = i;
      named = null;
      wanderStep = 0;
      touchedAt = -Infinity;
      setRi(i);
    };

    // The card is dealt onto the room: from the side, turning, it lands; then the loupe comes up.
    const deal = () => {
      dealt = true;
      card.style.opacity = "1";
      if (reduce) {
        draw();
        return;
      }
      busy = true;
      Object.assign(arrival, { x: frame.offsetWidth * 0.62, y: -frame.offsetHeight * 0.16, turn: 16 });
      mag = 1;
      const strength = { v: 1 };
      const tl = gsap.timeline({
        onUpdate: draw,
        onComplete: () => {
          busy = false;
          wanderAt = performance.now();
          // The visitor may have scrolled on to the other room meanwhile.
          if (want !== index) passage(want);
        },
      });
      tl.to(arrival, { x: 0, y: 0, turn: 0, duration: 1.05, ease: "power3.out" });
      tl.to(strength, { v: MAG, duration: 0.9, ease: "power2.inOut", onUpdate: () => void (mag = strength.v) }, "+=0.12");
      tweens.push(tl);
    };

    // Through a surface into the other room: the card is carried to its passage, its window opens to
    // the whole frame, that surface dissolves into the other room's, and the other room opens out
    // from it; then the card is dealt again where it came through.
    const passage = (to: number) => {
      const from = index;
      if (reduce) {
        show(to);
        at = target = focusOf(rooms[to], rooms[to].tour[0]);
        requestAnimationFrame(draw);
        return;
      }
      busy = true;
      inHand = false;
      leanTo = { x: 0, y: 0 };
      const p0 = focusOf(rooms[from], rooms[from].passage);
      const p1 = focusOf(rooms[to], rooms[to].passage);
      const W = frame.offsetWidth;
      const H = frame.offsetHeight;
      const carried = { x: at[0], y: at[1] };
      const open = { k: 0 };
      const fade = { k: 0 };
      const out = { k: 0 };
      const strength = { v: 1 };
      const tl = gsap.timeline({
        onComplete: () => {
          busy = false;
          wanderAt = performance.now();
          if (want !== index) passage(want);
        },
      });
      // 1. The card is carried to the surface it will pass through.
      tl.to(carried, {
        x: p0[0],
        y: p0[1],
        duration: 0.45,
        ease: "power2.inOut",
        onUpdate: () => {
          at = target = [carried.x, carried.y];
          draw();
        },
      });
      // 2. Its window opens to the whole frame (the card's paper falls away around it).
      tl.add(() => {
        passFrom.style.backgroundImage = `url(${image(from)})`;
        passTo.style.backgroundImage = `url(${image(to)})`;
        passTo.style.opacity = "0";
        pass.style.visibility = "visible";
      });
      tl.to(open, {
        k: 1,
        duration: 0.7,
        ease: "power3.inOut",
        onUpdate: () => {
          const g = box(from);
          const win = lens.offsetWidth;
          const px = (p0[0] / 100) * g.w;
          const py = (p0[1] / 100) * g.h;
          const cx = g.left + px;
          const cy = g.top + py;
          const k = open.k;
          const m = Math.exp(lerp(Math.log(MAG), Math.log(PASS_MAG), k));
          passFrom.style.clipPath = `inset(${lerp(cy - win / 2, 0, k)}px ${lerp(W - cx - win / 2, 0, k)}px ${lerp(H - cy - win / 2, 0, k)}px ${lerp(cx - win / 2, 0, k)}px)`;
          passFrom.style.backgroundSize = `${g.w * m}px ${g.h * m}px`;
          passFrom.style.backgroundPosition = `${lerp(cx, W / 2, k) - px * m}px ${lerp(cy, H / 2, k) - py * m}px`;
          card.style.opacity = String(Math.max(0, 1 - k * 5));
        },
      });
      // 3. That surface becomes the other room's (the room beneath is changed, unseen).
      tl.add(() => {
        show(to);
        at = target = p1;
        const g = box(to);
        passTo.style.backgroundSize = `${g.w * PASS_MAG}px ${g.h * PASS_MAG}px`;
        passTo.style.backgroundPosition = `${W / 2 - (p1[0] / 100) * g.w * PASS_MAG}px ${H / 2 - (p1[1] / 100) * g.h * PASS_MAG}px`;
      });
      tl.to(fade, { k: 1, duration: 0.5, ease: "none", onUpdate: () => void (passTo.style.opacity = fade.k.toFixed(3)) });
      // 4. The other room opens out from it, until the passage is the room itself.
      tl.to(out, {
        k: 1,
        duration: 1.05,
        ease: "power2.inOut",
        onUpdate: () => {
          const g = box(to);
          const px = (p1[0] / 100) * g.w;
          const py = (p1[1] / 100) * g.h;
          const m = Math.exp(Math.log(PASS_MAG) * (1 - out.k));
          passTo.style.backgroundSize = `${g.w * m}px ${g.h * m}px`;
          passTo.style.backgroundPosition = `${lerp(W / 2, g.left + px, out.k) - px * m}px ${lerp(H / 2, g.top + py, out.k) - py * m}px`;
        },
      });
      // 5. The passage is put away; the card is dealt again where the visitor came through.
      tl.add(() => {
        pass.style.visibility = "hidden";
        passFrom.style.removeProperty("clip-path");
        mag = 1;
        lastX = null;
        card.style.opacity = "1";
        draw();
      });
      tl.to(strength, {
        v: MAG,
        duration: 0.7,
        ease: "power2.out",
        onUpdate: () => {
          mag = strength.v;
          draw();
        },
      });
      tweens.push(tl);
    };

    // Where the visitor is: the stage in view (dealt once it is), and which room the scroll asks for.
    let queued = 0;
    const read = () => {
      queued = 0;
      const vh = window.innerHeight;
      const s = stage.getBoundingClientRect();
      live = Math.min(s.bottom, vh) - Math.max(s.top, 0) > s.height * 0.45;
      if (live && !dealt) deal();
      const t = track.getBoundingClientRect();
      const run = t.height - vh;
      want = run > 0 && -t.top > run * SWITCH ? 1 : 0;
      if (want !== index && !busy) passage(want);
    };
    const onScroll = () => {
      if (!queued) queued = requestAnimationFrame(read);
    };
    window.addEventListener("scroll", onScroll, { passive: true });

    engine.current = {
      aim: (p) => {
        if (!busy) aim(p);
      },
      // Asked on every move: a hand that arrived during the passage takes the card once it is over.
      hold: (on) => {
        if (busy || on === inHand) return;
        inHand = on;
        if (on) leanTo = { x: 0, y: 0 };
        else aim(focusOf(rooms[index], rooms[index].tour[wanderStep]), true);
      },
      lean: (client) => {
        if (busy || inHand || reduce) return;
        if (!client) leanTo = { x: 0, y: 0 };
        else {
          const r = lens.getBoundingClientRect();
          const dx = client.x - (r.left + r.width / 2);
          const dy = client.y - (r.top + r.height / 2);
          const d = Math.hypot(dx, dy) || 1;
          const pull = Math.min(26, d * 0.06);
          leanTo = { x: (dx / d) * pull, y: (dy / d) * pull };
        }
        wake();
      },
      keep: (id) => {
        if (id && !busy) keep(sampleKey(rooms[index], id));
      },
      touched: () => {
        touchedAt = performance.now();
      },
    };

    const onResize = () => {
      lastX = null;
      draw();
      onScroll();
    };
    window.addEventListener("resize", onResize);
    if (reduce) card.style.opacity = "1";
    draw();
    read();
    return () => {
      cancelAnimationFrame(raf);
      cancelAnimationFrame(queued);
      window.clearInterval(linger);
      window.clearInterval(wander);
      window.removeEventListener("resize", onResize);
      window.removeEventListener("scroll", onScroll);
      tweens.forEach((t) => t.kill());
      engine.current = null;
    };
  }, []);

  // One scroll takes the visitor from the first room to the second: between the stage's arrival and
  // the second room the scroll settles, and a quick flick is caught there (once), then let go.
  useEffect(() => {
    const track = trackRef.current;
    if (!track) return;
    const mm = gsap.matchMedia();
    mm.add(FULL_MOTION, () => {
      const trigger = ScrollTrigger.create({ trigger: track, start: "top top", end: "bottom bottom" });
      const rest = () => (trigger.end - trigger.start) * REST;
      const stopSettling = settleScroll({
        trigger,
        range: () => [trigger.start, trigger.start + rest()],
        toScore: (y) => (y - trigger.start) / rest(),
        toScroll: (t) => trigger.start + t * rest(),
        target: restRule([0, 1], SWITCH / REST),
        stop: 1,
      });
      return () => {
        stopSettling();
        trigger.kill();
      };
    });
    return () => mm.revert();
  }, []);

  // A kept sample flies from the card's window into its place in the hand.
  useLayoutEffect(() => {
    const from = flight.current;
    flight.current = null;
    const key = kept[kept.length - 1];
    const slot = key ? trayRef.current?.querySelector<HTMLElement>(`[data-key="${key}"]`) : null;
    if (!from || !slot) return;
    const to = slot.getBoundingClientRect();
    slot.animate(
      [
        {
          transform: `translate(${from.left - to.left}px, ${from.top - to.top}px) scale(${from.width / to.width})`,
          transformOrigin: "0 0",
          boxShadow: "0 24px 40px -18px rgb(32 27 23 / 0.5)",
        },
        { transform: "none", transformOrigin: "0 0" },
      ],
      { duration: 900, easing: "cubic-bezier(0.65, 0, 0.35, 1)" },
    );
  }, [kept]);

  // The full-resolution copies (for the card, the passage and the samples), once the chapter is near.
  useEffect(() => {
    const section = sectionRef.current;
    if (!section) return;
    const io = new IntersectionObserver(([e]) => e.isIntersecting && setNear(true), { rootMargin: "150% 0px" });
    io.observe(section);
    return () => io.disconnect();
  }, []);

  useEffect(() => {
    if (!near) return;
    let cancelled = false;
    (async () => {
      for (const r of rooms) {
        if (cancelled) return;
        await new Promise<void>((done) => {
          const img = new window.Image();
          img.onload = img.onerror = () => {
            if (!cancelled && img.naturalWidth) setReady((s) => (s[r.key] ? s : { ...s, [r.key]: true }));
            done();
          };
          img.src = r.hd.src;
        });
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [near]);

  // The board: what the visitor kept first, then filled from the rooms they walked through.
  const laid = useMemo(() => {
    const fill = [kept, ...[0, 1, 2].map((t) => rooms.map((r) => sampleKey(r, r.tour[t])))].flat();
    return [...new Set(fill)].slice(0, HOLD);
  }, [kept]);
  const told = kept.length >= HOLD ? board.all : kept.length ? board.begun : board.walked;

  // What was kept is remembered for the rest of the visit (this tab only), for the contact letter.
  useEffect(() => {
    try {
      sessionStorage.setItem(keptKey, JSON.stringify(kept));
    } catch {
      /* storage refused: the letter falls back to the rooms' own samples */
    }
  }, [kept]);

  // The samples are laid on the board as it comes into view (each time it does).
  useEffect(() => {
    const list = boardRef.current;
    if (!list) return;
    const mm = gsap.matchMedia();
    mm.add(FULL_MOTION, () => {
      const chips = () => list.querySelectorAll<HTMLElement>("[data-chip]");
      const away = { autoAlpha: 0, y: -28, rotation: (i: number) => (i % 2 ? 7 : -6) };
      const hide = () => gsap.set(chips(), away);
      hide();
      ScrollTrigger.create({
        trigger: list,
        start: "top 78%",
        onEnter: () =>
          gsap.fromTo(chips(), away, {
            autoAlpha: 1,
            y: 0,
            rotation: (i) => TURN[i] ?? 0,
            duration: 0.9,
            ease: "power3.out",
            stagger: 0.12,
            overwrite: true,
          }),
        onLeaveBack: hide,
      });
      return () => gsap.set(chips(), { clearProps: "opacity,visibility,transform" });
    });
    return () => mm.revert();
  }, []);

  const sample = (key: string): CSSProperties => {
    const { room: r, material } = sampleOf(key);
    return near && ready[r.key] ? { backgroundImage: `url(${r.hd.src})`, ...swatch(r, material) } : {};
  };

  const toPoint = (e: { clientX: number; clientY: number }): Pt | null => {
    const pic = pics.current[ri];
    const frame = windowRef.current;
    if (!pic || !frame) return null;
    const b = frame.getBoundingClientRect();
    if (e.clientX < b.left || e.clientX > b.right || e.clientY < b.top || e.clientY > b.bottom) return null;
    return [((e.clientX - b.left - pic.offsetLeft) / pic.offsetWidth) * 100, ((e.clientY - b.top - pic.offsetTop) / pic.offsetHeight) * 100];
  };

  const fine = (e: ReactPointerEvent) => e.pointerType === "mouse" || e.pointerType === "pen";

  const onMove = (e: ReactPointerEvent) => {
    if (!fine(e)) return;
    const p = toPoint(e);
    if (!p) return;
    if (!looking) setLooking(true);
    engine.current?.hold(true);
    engine.current?.aim(p);
  };

  const onLeave = (e: ReactPointerEvent) => {
    if (!fine(e)) return;
    setLooking(false);
    engine.current?.hold(false);
  };

  // Near the room (not over it), the card leans toward the pointer.
  const onStageMove = (e: ReactPointerEvent) => {
    if (!fine(e) || looking) return;
    engine.current?.lean({ x: e.clientX, y: e.clientY });
  };

  // A click (or a tap) carries the card there and keeps what is under it. A tap is a phone's way to
  // look, so what the card then rests on is counted as looked at, for a few seconds.
  const onPick = (e: ReactMouseEvent) => {
    const p = toPoint(e);
    if (!p) return;
    if ((e.nativeEvent as PointerEvent).pointerType === "touch") engine.current?.touched();
    engine.current?.aim(p);
    engine.current?.keep(materialAt(room, p)?.id ?? null);
  };

  // On a touch screen the card itself can be picked up and moved over the room.
  const onCardDown = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (fine(e)) return;
    const lens = lensRef.current!.getBoundingClientRect();
    drag.current = { id: e.pointerId, dx: e.clientX - (lens.left + lens.width / 2), dy: e.clientY - (lens.top + lens.height / 2) };
    e.currentTarget.setPointerCapture(e.pointerId);
    engine.current?.touched();
    engine.current?.hold(true);
  };
  const onCardMove = (e: ReactPointerEvent) => {
    const d = drag.current;
    if (!d || d.id !== e.pointerId) return;
    const p = toPoint({ clientX: e.clientX - d.dx, clientY: e.clientY - d.dy });
    if (p) engine.current?.aim(p);
    engine.current?.touched();
  };
  const onCardUp = (e: ReactPointerEvent) => {
    if (drag.current?.id !== e.pointerId) return;
    drag.current = null;
    engine.current?.touched();
    engine.current?.hold(false);
  };

  const look = (m: Material) => engine.current?.aim(m.focus);
  const choose = (m: Material) => {
    engine.current?.aim(m.focus);
    engine.current?.keep(m.id);
  };

  const keptHere = (m: Material) => kept.includes(sampleKey(room, m.id));

  return (
    <section ref={sectionRef} id="interiors" className={styles.section} aria-labelledby="interiors-title">
      <div className={styles.head}>
        <h2 id="interiors-title" className={styles.title} data-reveal="lines">
          {interiors.title}
        </h2>
        <div className={styles.intro}>
          <p className={cx(styles.lead, "type-display-s")}>{interiors.lead}</p>
          <p className={cx(styles.body, "type-body")}>{interiors.body}</p>
        </div>
      </div>

      <div ref={trackRef} className={styles.track}>
        <div
          ref={stageRef}
          className={styles.stage}
          onPointerMove={onStageMove}
          onPointerLeave={(e) => fine(e) && engine.current?.lean(null)}
        >
          <div className={styles.plate}>
            <div
              ref={windowRef}
              className={styles.window}
              data-looking={looking || undefined}
              data-cursor="none"
              onPointerMove={onMove}
              onPointerLeave={onLeave}
              onClick={onPick}
            >
              {rooms.map((r, i) => (
                <div
                  key={r.key}
                  ref={(el) => {
                    pics.current[i] = el;
                  }}
                  className={styles.picture}
                  data-on={i === ri || undefined}
                  style={{ "--ar": r.plate.width / r.plate.height, "--cx": r.crop[0] / 100, "--cy": r.crop[1] / 100 } as CSSProperties}
                  aria-hidden={i !== ri || undefined}
                >
                  {/* Prepared web copies (src/assets/interiors), served as they are. */}
                  <Image src={r.plate} alt={r.alt} fill unoptimized />
                </div>
              ))}
              <span className={styles.veil} aria-hidden="true" />
              {/* The passage between the rooms: one surface, magnified, becoming another. */}
              <div ref={passRef} className={styles.pass} aria-hidden="true">
                <span ref={passFromRef} />
                <span ref={passToRef} />
              </div>
            </div>

            {/* The sample card: a window onto the surface, and its name. */}
            <div
              ref={cardRef}
              className={styles.card}
              aria-hidden="true"
              onPointerDown={onCardDown}
              onPointerMove={onCardMove}
              onPointerUp={onCardUp}
              onPointerCancel={onCardUp}
            >
              <span
                ref={lensRef}
                className={styles.lens}
                style={near ? { backgroundImage: `url(${ready[room.key] ? room.hd.src : room.plate.src})` } : undefined}
              />
              <span ref={cardLabelRef} className={styles.cardLabel} data-off={!active || undefined}>
                <span className={styles.cardName}>{label.name}</span>
                <span className={styles.cardNote}>{label.note}</span>
              </span>
            </div>

            <p className={cx(styles.caption, "type-label")}>
              <span>{room.kind}</span>
              {room.visual && <span className={styles.visual}>Visualisation</span>}
            </p>
          </div>

          <div className={styles.side}>
            <div key={room.key} className={styles.notes}>
              <h3 className={styles.roomTitle}>{room.title}</h3>
              <p className={cx(styles.roomLine, "type-body")}>{room.line}</p>

              <ul className={styles.index} aria-label={`What ${room.place} is made of`}>
                {room.materials.map((m) => (
                  <li key={m.id}>
                    <button
                      type="button"
                      className={styles.material}
                      aria-current={m.id === active || undefined}
                      data-kept={keptHere(m) || undefined}
                      onClick={() => choose(m)}
                      onPointerEnter={(e) => e.pointerType === "mouse" && look(m)}
                      onFocus={() => look(m)}
                    >
                      {m.name}
                      {keptHere(m) && <span className="sr-only"> (kept)</span>}
                    </button>
                  </li>
                ))}
              </ul>
            </div>

            {/* The samples in hand: places waiting, filled as they are kept. */}
            <div className={styles.tray}>
              <p className={cx(styles.trayLabel, "type-label")}>In hand</p>
              <ul ref={trayRef} className={styles.trayList}>
                {Array.from({ length: HOLD }, (_, i) => kept[i]).map((k, i) =>
                  k ? (
                    <li key={k} data-key={k} className={styles.trayChip} style={sample(k)} title={sampleOf(k).material.name}>
                      <span className="sr-only">{sampleOf(k).material.name}</span>
                    </li>
                  ) : (
                    <li key={`place-${i}`} className={styles.trayPlace} aria-hidden="true" />
                  ),
                )}
              </ul>
            </div>
          </div>
        </div>
      </div>

      <div className={styles.close}>
        <div className={styles.closeText}>
          <p className={cx(styles.closeLabel, "type-label")}>{board.label}</p>
          <h3 className={styles.closeTitle} data-reveal="lines">
            {board.title}
          </h3>
          <p className={cx(styles.closeBody, "type-lead")}>
            {board.body} {told}
          </p>
          <ArrowLink href={interiors.link.href} className={styles.cta}>
            {interiors.link.label}
          </ArrowLink>
        </div>

        <ul ref={boardRef} className={styles.board} aria-label={board.label}>
          {laid.map((k, i) => {
            const { room: r, material } = sampleOf(k);
            return (
              <li key={k} className={styles.chip} style={{ "--turn": `${TURN[i]}deg` } as CSSProperties} data-chip>
                <span className={styles.chipWindow} style={sample(k)} aria-hidden="true" />
                <span className={styles.chipName}>{material.name}</span>
                <span className={cx(styles.chipFrom, "type-label")}>From {r.place}</span>
              </li>
            );
          })}
        </ul>
      </div>
    </section>
  );
}
