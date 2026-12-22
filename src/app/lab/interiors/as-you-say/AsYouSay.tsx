"use client";

import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import type { CSSProperties, PointerEvent as ReactPointerEvent, MouseEvent as ReactMouseEvent } from "react";

import { ChapterLabel } from "@/components/ui/ChapterLabel";
import { RaceLink } from "@/components/ui/RaceLink";
import { withBase } from "@/lib/base-path";
import { cx } from "@/lib/cx";
import { prefersReducedMotion } from "@/lib/gsap";

import styles from "./AsYouSay.module.css";
import { brief, colourOf, colours, copy, first, found, things } from "./room-content";
import type { ColourId, Light, Part, RoomState } from "./room-content";
import { RoomStage } from "./room-stage";
import type { Surface } from "./room-stage";

/*
 * Interiors: "Come home to olive."
 *
 * The page is the wall. A real room stands against it, edge to edge, and every thing in it that can be
 * changed wears a small paint chip: its name, and the colour it is in. Touch the thing (or its chip) and
 * it takes the next colour on the strip; the words on the wall name the colour just chosen, and only that,
 * so the room can hold any number of things without the sentence growing.
 *
 * - As it comes into view the room is redecorated in front of the visitor, a thing at a time; each chip is
 *   hung as its thing changes.
 * - Then it is theirs. The strip is walked in order, one colour a touch, and the pointer carries the next
 *   one. A colour taken from the strip goes on what was touched last, and on the next thing touched.
 * - "Begin with this room" takes the room they made along to Contact.
 */
type Target = Part | "light";
type Said = ColourId | Light;
const START = 700; // the found room is seen for a moment first
const BEATS: readonly [Target, number][] = [["sofa", 0], ["rug", 1150], ["table", 2100], ["wall", 2500], ["light", 4500]];
const DONE = 6100;

const luminance = (hex: string) => {
  const [r, g, b] = [1, 3, 5].map((i) => {
    const v = parseInt(hex.slice(i, i + 2), 16) / 255;
    return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};
/** Ink or ivory, whichever reads better on the wall as lit. */
const toneOn = (wall: ColourId, light: Light): "ink" | "ivory" => {
  if (light === "lamplight") return "ivory";
  const l = luminance(colourOf(wall).paint) * 0.95 + 0.05;
  return (0.88 + 0.05) / l > l / (0.0197 + 0.05) ? "ivory" : "ink";
};
/** The colour of a thing, as its chip shows it. */
const swatchOf = (id: Part, c: ColourId) => {
  const k = colourOf(c);
  return id === "wall" ? k.paint : id === "sofa" ? k.leather : id === "rug" ? k.rug[0] : k.stone;
};
const nextOf = (id: ColourId) => colours[(colours.findIndex((c) => c.id === id) + 1) % colours.length].id;

/** Where the picture sits: the photograph point at the top left, and photograph px per CSS px. */
function framing(w: number, h: number, words: number) {
  if (w >= 760 && w / h >= 1.05) {
    const s = Math.min(h / 1600, ((w / h < 1.5 ? 0.5 : 0.56) * w) / 1792);
    return { plate: "wide" as const, view: [1792 - w / s, 1960 - h / s, 1 / s] as [number, number, number] };
  }
  const s = w / 1690;
  // The lamp's arc rises just under the words; the rug runs off the foot of the screen.
  const foot = Math.min(2320, Math.max(1975, 468 + (h - words) / s));
  return { plate: "tall" as const, view: [62, foot - h / s, 1 / s] as [number, number, number] };
}

/** The word that changes: painted over, left to right, as the thing it names is. */
function Word({ text }: { text: string }) {
  const [pair, setPair] = useState({ now: text, was: null as string | null, n: 0 });
  if (pair.now !== text) setPair({ now: text, was: pair.now, n: pair.n + 1 });
  const ref = useRef<HTMLSpanElement>(null);
  const [em, setEm] = useState<number | null>(null);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const measure = () => setEm(el.offsetWidth / parseFloat(getComputedStyle(el).fontSize));
    measure();
    void document.fonts?.ready.then(measure);
  }, [pair.now]);
  return (
    <span className={styles.word} style={em ? { width: `${em}em` } : undefined}>
      <span key={pair.n} ref={ref} className={cx(styles.now, pair.was !== null && styles.said)}>
        {pair.now}
      </span>
      {pair.was !== null && (
        <span key={`was-${pair.n}`} className={styles.was} aria-hidden="true">
          {pair.was}
        </span>
      )}
    </span>
  );
}

export function AsYouSay({ contactHref = "#consultation" }: { contactHref?: string }) {
  const [room, setRoom] = useState<RoomState>(found);
  const [said, setSaid] = useState<Said>(found.wall);
  const [active, setActive] = useState<Target | null>(null);
  /** The colour last used, and whether it was taken from the strip (and so is still to be put on something). */
  const [hand, setHand] = useState<{ id: ColourId; taken: boolean }>({ id: found.wall, taken: false });
  const [tone, setTone] = useState<"ink" | "ivory">(toneOn(found.wall, found.light));
  const [hung, setHung] = useState<readonly Target[]>([]);
  const [settled, setSettled] = useState(false);
  const [over, setOver] = useState<Surface>(null);
  const [live, setLive] = useState(true);

  const sectionRef = useRef<HTMLElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const brushRef = useRef<HTMLDivElement>(null);
  const stage = useRef<RoomStage | null>(null);
  const roomRef = useRef(room);
  const touched = useRef(false);
  const timers = useRef<number[]>([]);
  const toneTimer = useRef(0);

  /** Change one thing: the room, its chip, the word on the wall and the tone of the lettering, together. */
  const change = useCallback((target: Target, value: Said, at?: [number, number]) => {
    const next = { ...roomRef.current, [target]: value } as RoomState;
    const same = roomRef.current[target] === value;
    roomRef.current = next;
    setHung((h) => (h.includes(target) ? h : [...h, target]));
    if (same) return;
    setRoom(next);
    setSaid(value);
    if (target === "light") stage.current?.light(value as Light);
    else {
      setHand({ id: value as ColourId, taken: false });
      stage.current?.colour(target, colourOf(value as ColourId), at);
    }
    // The lettering turns as the roller goes by it, or as the light goes.
    const s = stage.current;
    const words = s?.toPhoto(240, 0)[0] ?? 0;
    const wait = target === "light" ? 560 : target === "wall" && s ? s.reach(words, at?.[0] ?? words) - 120 : 0;
    window.clearTimeout(toneTimer.current);
    toneTimer.current = window.setTimeout(() => setTone(toneOn(next.wall, next.light)), Math.max(0, wait));
  }, []);

  const takeOver = useCallback(() => {
    touched.current = true;
    timers.current.forEach((t) => window.clearTimeout(t));
    timers.current = [];
    setHung(things.map((t) => t.id));
    setSettled(true);
  }, []);

  /** What a touch leaves on a thing: the colour just taken from the strip, or else the next one along it. */
  const offer = useCallback((part: Part, now: RoomState): ColourId => {
    let c = hand.taken ? hand.id : nextOf(hand.id);
    if (now[part] === c) c = nextOf(c);
    return c;
  }, [hand]);

  const touch = useCallback(
    (target: Target, at?: [number, number]) => {
      takeOver();
      setActive(target);
      if (target === "light") change("light", roomRef.current.light === "daylight" ? "lamplight" : "daylight");
      else change(target, offer(target, roomRef.current), at);
    },
    [change, offer, takeOver],
  );

  const pick = (id: ColourId) => {
    takeOver();
    const part: Part = active && active !== "light" ? active : "wall";
    setActive(part);
    change(part, id);
    setSaid(id);
    setHand({ id, taken: true });
  };

  useEffect(() => {
    const section = sectionRef.current!;
    const canvas = canvasRef.current!;
    const still = prefersReducedMotion();
    let s: RoomStage;
    try {
      const r = roomRef.current;
      s = new RoomStage(canvas, { wall: colourOf(r.wall), sofa: colourOf(r.sofa), rug: colourOf(r.rug), table: colourOf(r.table), light: r.light }, still);
    } catch {
      // No WebGL here: the photograph itself.
      const t = window.setTimeout(() => {
        setLive(false);
        setSaid("daylight");
      });
      return () => window.clearTimeout(t);
    }
    stage.current = s;
    const size = () => {
      const { width, height } = section.getBoundingClientRect();
      const words = section.querySelector("a")!.getBoundingClientRect().bottom - section.getBoundingClientRect().top;
      const f = framing(width, height, words);
      const [x, y, k] = f.view;
      // The chips hang from the picture: its origin and scale, for the stylesheet.
      section.style.setProperty("--ox", `${-x / k}px`);
      section.style.setProperty("--oy", `${-y / k}px`);
      section.style.setProperty("--s", `${1 / k}`);
      s.layout(width, height, f.view, f.plate);
    };
    let loaded = false;
    const near = new IntersectionObserver(
      ([e]) => {
        if (!e.isIntersecting || loaded) return;
        loaded = true;
        size();
        ro.observe(section);
      },
      { rootMargin: "100% 0px" },
    );
    const ro = new ResizeObserver(size);
    near.observe(section);

    let seen = false;
    let begun = false;
    const begin = () => {
      if (!seen || !s.ready || begun || touched.current) return;
      begun = true;
      if (still) {
        for (const [t] of BEATS) change(t, first[t]);
        setSettled(true);
        return;
      }
      for (const [t, ms] of BEATS) timers.current.push(window.setTimeout(() => change(t, first[t]), START + ms));
      timers.current.push(window.setTimeout(() => setSettled(true), START + DONE));
    };
    s.onReady = begin;
    const io = new IntersectionObserver(([e]) => { if (e.intersectionRatio > 0.55) { seen = true; begin(); } }, { threshold: [0.55, 0.6] });
    io.observe(section);
    const pending = timers.current;
    return () => {
      near.disconnect();
      ro.disconnect();
      io.disconnect();
      pending.forEach((t) => window.clearTimeout(t));
      window.clearTimeout(toneTimer.current);
      s.destroy();
      stage.current = null;
    };
  }, [change]);

  const where = (e: { clientX: number; clientY: number }) => {
    const b = canvasRef.current!.getBoundingClientRect();
    return [e.clientX - b.left, e.clientY - b.top] as const;
  };
  const onMove = (e: ReactPointerEvent) => {
    if (e.pointerType !== "mouse" || !stage.current) return;
    const [x, y] = where(e);
    brushRef.current!.style.transform = `translate3d(${x}px, ${y}px, 0)`;
    const on = (e.target as Element).closest("button, a") ? null : stage.current.at(x, y);
    if (on !== over) setOver(on);
  };
  const onClick = (e: ReactMouseEvent) => {
    if ((e.target as Element).closest("button, a") || !stage.current) return;
    const [x, y] = where(e);
    const on = stage.current.at(x, y);
    if (on) touch(on, on === "light" ? undefined : stage.current.toPhoto(x, y));
  };

  const brush = over && over !== "light" ? swatchOf(over, offer(over, room)) : undefined;

  return (
    <section
      ref={sectionRef}
      className={styles.section}
      id="interiors"
      aria-labelledby="interiors-title"
      data-tone={tone}
      data-settled={settled || undefined}
      data-still={live ? undefined : ""}
      style={live ? undefined : { backgroundImage: `url(${withBase("/lab/interiors/as-you-say/wide-room.webp")})` }}
      data-cursor={over ? "none" : undefined}
      onPointerMove={onMove}
      onPointerLeave={() => setOver(null)}
      onClick={onClick}
    >
      <canvas ref={canvasRef} className={styles.canvas} aria-hidden="true" />
      <div className={styles.words}>
        <ChapterLabel label={copy.label} className={styles.label} />
        <h2 id="interiors-title" className={styles.title}>
          <span className={styles.line}>{copy.title[0]} </span>
          <span className={styles.line}>
            {copy.title[1]} <Word text={said} />.
          </span>
        </h2>
        <p className={styles.lead}>{copy.lead}</p>
        <div className={styles.tools}>
          {live && (
            <div className={styles.strip} role="group" aria-label={copy.palette}>
              {colours.map((c) => (
                <button
                  key={c.id}
                  type="button"
                  className={styles.chip}
                  style={{ "--c": c.paint } as CSSProperties}
                  aria-label={c.id}
                  aria-pressed={hand.id === c.id}
                  onClick={() => pick(c.id)}
                />
              ))}
            </div>
          )}
          <RaceLink
            label={copy.cta}
            href={contactHref}
            className={styles.begin}
            onClick={() => {
              try {
                sessionStorage.setItem("fai:room", brief(roomRef.current));
              } catch {}
            }}
          />
        </div>
        <p className={styles.live} aria-live="polite">
          {settled && live ? brief(room) : ""}
        </p>
      </div>
      {live &&
        things.map((t) => (
          <button
            key={t.id}
            type="button"
            className={styles.tag}
            style={{ "--x": t.at[0], "--y": t.at[1], "--c": t.id === "light" ? undefined : swatchOf(t.id, room[t.id]) } as CSSProperties}
            data-thing={t.id}
            data-hung={hung.includes(t.id) || undefined}
            data-lit={(t.id === "light" && room.light === "lamplight") || undefined}
            data-active={(settled && active === t.id) || undefined}
            data-over={over === t.id || undefined}
            aria-label={t.id === "light" ? `Lamps, ${room.light}: switch` : `${t.name}, ${room[t.id]}: next colour`}
            onClick={() => touch(t.id)}
          >
            <i aria-hidden="true" />
            <span>{t.name}</span>
          </button>
        ))}
      <p className={styles.note}>{copy.note}</p>
      <div ref={brushRef} className={styles.brush} data-on={over ?? undefined} style={{ "--c": brush } as CSSProperties} aria-hidden="true">
        <span />
      </div>
    </section>
  );
}
