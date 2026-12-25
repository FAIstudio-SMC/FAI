"use client";

import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import type { CSSProperties, MouseEvent as ReactMouseEvent, PointerEvent as ReactPointerEvent } from "react";

import { ChapterLabel } from "@/components/ui/ChapterLabel";
import { RaceLink } from "@/components/ui/RaceLink";
import { asFound, brief, colourOf, colours, copy, rooms } from "@/content/colour-rooms";
import type { ColourId, Palette, RoomId, Thing } from "@/content/colour-rooms";
import { withBase } from "@/lib/base-path";
import { cx } from "@/lib/cx";
import { FULL_MOTION, gsap, prefersReducedMotion, ScrollTrigger } from "@/lib/gsap";
import { restRule, settleScroll } from "@/lib/scroll-settle";

import { ColourStage } from "./colour-stage";
import styles from "./ColourRooms.module.css";

/*
 * Interiors: two rooms of one house, in the visitor's colours.
 *
 * - The living room fills the screen, the dining room showing through its doorway. As the visitor
 *   arrives the camera takes a last step in, and the room is redecorated in front of them: the rug, the
 *   painting, the armchairs. Every thing that can change wears a small paint chip.
 * - Then it is theirs. Touch a thing (or its chip) and it takes the next colour on the strip; a colour
 *   taken from the strip goes on what was touched last, and on the next thing touched. The words name
 *   the colour just chosen, and only that.
 * - One scroll walks them on: a few steps towards the doorway, and the dining room takes over and comes
 *   to rest. The page holds for that one scroll; the next goes on. Scrolling back walks back.
 * - What is chosen in one room is seen from the other: it is one house.
 *
 * The passage and the redecoration run on their own clocks, not on the scroll. Left untouched, the
 * rooms return to how they were found once out of sight, so it all happens again on the next visit.
 */

/** The arrival is seen for a moment before anything changes (ms): on entering, and after the passage. */
const FIRST = { living: 1300, dining: 2300 } as const;
/** The walk is over, and the chips may come out (ms). */
const WALKED = { on: 1650, back: 1150 } as const;
/** After the last change, the remaining chips are hung (ms). */
const REST_AFTER = 1100;
/** Within the held scroll (of its length): where the walk begins, going on and coming back, and where it rests. */
const SWITCH = 0.17;
const BACK = 0.42;
const REST = 0.55;

type PerRoom<T> = Record<RoomId, T>;

/** The colour of a thing, as its chip shows it. */
const swatchOf = (t: Thing, c: ColourId) => (c === t.native && t.shows ? t.shows : colourOf(c)[t.matter]);
const nextOf = (id: ColourId) => colours[(colours.findIndex((c) => c.id === id) + 1) % colours.length].id;
const firstSaid = (): PerRoom<ColourId> => ({ living: "oxblood", dining: "cognac" });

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

export function ColourRooms({ contactHref = "#consultation" }: { contactHref?: string }) {
  const [palette, setPalette] = useState<Palette>(asFound);
  const [said, setSaid] = useState<PerRoom<ColourId>>(firstSaid);
  const [here, setHere] = useState<0 | 1>(0);
  /** Whose chips are out: neither room's while the camera walks. */
  const [shown, setShown] = useState<0 | 1 | null>(0);
  const [active, setActive] = useState<string | null>(null);
  /** The colour last used, and whether it was taken from the strip (and so is still to be put on something). */
  const [hand, setHand] = useState<{ id: ColourId; taken: boolean }>({ id: "sage", taken: false });
  const [hung, setHung] = useState<PerRoom<readonly string[]>>({ living: [], dining: [] });
  const [over, setOver] = useState<string | null>(null);
  const [live, setLive] = useState(true);
  const [mine, setMine] = useState(false);
  const [ready, setReady] = useState(false);

  const sectionRef = useRef<HTMLElement>(null);
  const trackRef = useRef<HTMLDivElement>(null);
  const stageRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const brushRef = useRef<HTMLDivElement>(null);
  const chipsRef = useRef<PerRoom<HTMLDivElement | null>>({ living: null, dining: null });
  const engine = useRef<ColourStage | null>(null);
  const paletteRef = useRef(palette);
  const touched = useRef(false);
  const timers = useRef<PerRoom<number[]>>({ living: [], dining: [] });
  const drag = useRef<{ id: number; x: number; far: number } | null>(null);
  const dragged = useRef(false);

  const room = rooms[here];

  const change = useCallback((id: RoomId, thing: Thing, to: ColourId, at?: readonly [number, number]) => {
    setHung((h) => (h[id].includes(thing.id) ? h : { ...h, [id]: [...h[id], thing.id] }));
    if (paletteRef.current[id][thing.id] === to) return;
    paletteRef.current = { ...paletteRef.current, [id]: { ...paletteRef.current[id], [thing.id]: to } };
    setPalette(paletteRef.current);
    setSaid((s) => ({ ...s, [id]: to }));
    setHand({ id: to, taken: false });
    engine.current?.colour(id === "living" ? rooms[0] : rooms[1], thing, to, at);
  }, []);

  const quiet = useCallback((id: RoomId) => {
    timers.current[id].forEach((t) => window.clearTimeout(t));
    timers.current[id] = [];
  }, []);

  /** From the first touch on, the rooms are the visitor's: nothing changes by itself. */
  const takeOver = useCallback(() => {
    if (!touched.current) {
      touched.current = true;
      setMine(true);
    }
    for (const r of rooms) {
      quiet(r.id);
      setHung((h) => ({ ...h, [r.id]: r.things.map((t) => t.id) }));
    }
  }, [quiet]);

  /** What a touch leaves on a thing: the colour just taken from the strip, or else the next one along it. */
  const offer = (t: Thing): ColourId => {
    let c = hand.taken ? hand.id : nextOf(hand.id);
    if (palette[room.id][t.id] === c) c = nextOf(c);
    return c;
  };

  const touch = (t: Thing, at?: readonly [number, number]) => {
    const c = offer(t);
    takeOver();
    setActive(t.id);
    change(room.id, t, c, at);
  };

  const pick = (id: ColourId) => {
    takeOver();
    const t = room.things.find((x) => x.id === active) ?? room.things[room.things.length - 1];
    setActive(t.id);
    change(room.id, t, id);
    setSaid((s) => ({ ...s, [room.id]: id }));
    setHand({ id, taken: true });
  };

  // The stage, the visitor's place in it, and what happens by itself.
  useEffect(() => {
    const section = sectionRef.current!;
    const stage = stageRef.current!;
    const canvas = canvasRef.current!;
    const track = trackRef.current!;
    const still = prefersReducedMotion();
    let s: ColourStage | null = null;
    let inView = false;
    let index: 0 | 1 = 0;
    let lastY = 0;
    let queued = 0;
    let walked = 0;
    const turned: PerRoom<boolean> = { living: false, dining: false };

    const size = () => {
      if (!s) return;
      s.layout(canvas.clientWidth, canvas.clientHeight);
      place();
    };
    // The chips hang from the pictures: each room's origin and scale, for the stylesheet.
    const place = () => {
      if (!s) return;
      for (const r of rooms) {
        const f = s.frame(r.id);
        const el = chipsRef.current[r.id]!;
        el.style.setProperty("--ox", `${(-f.x / f.k).toFixed(1)}px`);
        el.style.setProperty("--oy", `${(-f.y / f.k).toFixed(1)}px`);
        el.style.setProperty("--s", (1 / f.k).toFixed(5));
      }
    };

    /** A room is redecorated, a thing at a time; its chips are hung as they change. */
    const turn = (i: 0 | 1, wait: number) => {
      const r = rooms[i];
      if (touched.current || turned[r.id] || !s?.ready) return;
      turned[r.id] = true;
      const all = () => setHung((h) => ({ ...h, [r.id]: r.things.map((t) => t.id) }));
      if (still) {
        for (const [id, c] of r.turn) change(r.id, r.things.find((t) => t.id === id)!, c);
        all();
        return;
      }
      for (const [id, c, ms] of r.turn)
        timers.current[r.id].push(window.setTimeout(() => change(r.id, r.things.find((t) => t.id === id)!, c), wait + ms));
      timers.current[r.id].push(window.setTimeout(all, wait + r.turn[r.turn.length - 1][2] + REST_AFTER));
    };

    /** Out of sight and untouched: as found, for the next time. */
    const putBack = () => {
      for (const r of rooms) quiet(r.id);
      if (touched.current) return;
      turned.living = turned.dining = false;
      paletteRef.current = asFound();
      setPalette(paletteRef.current);
      setSaid(firstSaid());
      setHung({ living: [], dining: [] });
      setHand({ id: "sage", taken: false });
      s?.reset(paletteRef.current);
    };

    const read = () => {
      queued = 0;
      const vh = window.innerHeight;
      const y = window.scrollY;
      const down = y >= lastY;
      lastY = y;
      const b = stage.getBoundingClientRect();
      const share = (Math.min(b.bottom, vh) - Math.max(b.top, 0)) / Math.min(vh, b.height);
      const t = track.getBoundingClientRect();
      const run = t.height - vh;
      const into = run > 0 ? -t.top / run : 0;
      const want = into > (index === 0 ? SWITCH : down ? SWITCH : BACK) ? 1 : 0;
      if (share <= 0) {
        if (inView) {
          inView = false;
          s?.visible(false);
          putBack();
        }
        // Which room the visitor will come back to, from above or from below.
        if (want !== index) {
          index = want;
          window.clearTimeout(walked);
          setHere(want);
          setShown(want);
          s?.go(want, true);
        }
        return;
      }
      if (!inView) {
        inView = true;
        s?.enter();
        s?.visible(true);
      }
      if (want !== index) {
        index = want;
        setHere(want);
        setOver(null);
        s?.go(want);
        window.clearTimeout(walked);
        setShown(null);
        walked = window.setTimeout(() => setShown(want), still ? 0 : want ? WALKED.on : WALKED.back);
        turn(want, FIRST.dining);
      } else if (share > 0.85) turn(index, s && s.passage === index ? FIRST.living : FIRST.dining);
    };
    const onScroll = () => {
      if (!queued) queued = requestAnimationFrame(read);
    };

    const ro = new ResizeObserver(size);
    const near = new IntersectionObserver(
      ([e]) => {
        if (!e.isIntersecting || s) return;
        near.disconnect();
        try {
          s = new ColourStage(canvas, paletteRef.current, still);
        } catch {
          setLive(false); // no WebGL here: the picture itself
          return;
        }
        engine.current = s;
        s.onFail = () => {
          s?.destroy();
          s = null;
          engine.current = null;
          touched.current = false; // the words go back to what the picture shows
          setMine(false);
          putBack();
          setLive(false);
        };
        s.onReady = () => {
          setReady(true);
          // In view before there was anything to see (a page opened here, a jump): the camera arrives now.
          if (inView) {
            s?.enter();
            s?.visible(true);
          }
          read();
        };
        s.onMove = (x, y) => {
          const { k } = s!.frame("living");
          stage.style.setProperty("--sx", `${(x / k).toFixed(2)}px`);
          stage.style.setProperty("--sy", `${(y / k).toFixed(2)}px`);
          place();
        };
        s.go(index, true);
        size();
        ro.observe(canvas);
        read();
      },
      { rootMargin: "160% 0px" },
    );
    near.observe(section);
    window.addEventListener("scroll", onScroll, { passive: true });

    // One scroll from room to room: the page rests on each, and lets go on the next.
    const mm = gsap.matchMedia();
    mm.add(FULL_MOTION, () => {
      const trigger = ScrollTrigger.create({ trigger: track, start: "top top", end: "bottom bottom" });
      const rest = () => (trigger.end - trigger.start) * REST;
      const screen = () => window.innerHeight;
      const arrive = settleScroll({
        trigger,
        range: () => [trigger.start - 0.5 * screen(), trigger.start],
        toScore: (y) => (y - trigger.start) / screen(),
        toScroll: (t) => trigger.start + t * screen(),
        target: (t, direction) => (t < 0 && (direction > 0 || t > -0.1) ? 0 : null),
        stop: 0,
        dwell: true,
      });
      const walk = settleScroll({
        trigger,
        range: () => [trigger.start, trigger.start + rest()],
        toScore: (y) => (y - trigger.start) / rest(),
        toScroll: (t) => trigger.start + t * rest(),
        target: restRule([0, 1], SWITCH / REST),
        stop: 1,
        dwell: true,
        arriving: () => s?.passage ?? 1,
      });
      return () => {
        arrive();
        walk();
        trigger.kill();
      };
    });

    return () => {
      mm.revert();
      near.disconnect();
      ro.disconnect();
      cancelAnimationFrame(queued);
      window.clearTimeout(walked);
      window.removeEventListener("scroll", onScroll);
      for (const r of rooms) quiet(r.id);
      s?.destroy();
      engine.current = null;
    };
  }, [change, quiet]);

  const where = (e: { clientX: number; clientY: number }) => {
    const b = canvasRef.current!.getBoundingClientRect();
    return [e.clientX - b.left, e.clientY - b.top, b.width, b.height] as const;
  };
  const onControl = (e: { target: EventTarget }) => !!(e.target as Element).closest("button, a");

  const onMove = (e: ReactPointerEvent) => {
    const s = engine.current;
    if (!s) return;
    if (e.pointerType !== "mouse") {
      const d = drag.current;
      if (!d || d.id !== e.pointerId || here !== 0) return;
      const dx = e.clientX - d.x;
      d.x = e.clientX;
      d.far += Math.abs(dx);
      if (d.far > 8) {
        dragged.current = true;
        s.panBy(dx);
      }
      return;
    }
    const [x, y, w, h] = where(e);
    s.lean(-(x / w - 0.5) * 22, -(y / h - 0.5) * 9);
    brushRef.current!.style.transform = `translate3d(${x}px, ${y}px, 0)`;
    const on = onControl(e) ? null : (s.at(room, x, y)?.id ?? null);
    if (on !== over) setOver(on);
  };
  const onDown = (e: ReactPointerEvent) => {
    dragged.current = false;
    if (e.pointerType !== "mouse" && !onControl(e)) drag.current = { id: e.pointerId, x: e.clientX, far: 0 };
  };
  const onUp = () => {
    drag.current = null;
  };
  const onClick = (e: ReactMouseEvent) => {
    const s = engine.current;
    if (onControl(e) || !s || dragged.current) return;
    const [x, y] = where(e);
    const t = s.at(room, x, y);
    if (t) touch(t, s.toPicture(room.id, x, y));
  };

  const under = over ? room.things.find((t) => t.id === over) : undefined;

  return (
    <section ref={sectionRef} id="interiors" className={styles.section} data-tone="dark" aria-labelledby="interiors-title">
      <div ref={trackRef} className={styles.track}>
        <div
          ref={stageRef}
          className={styles.stage}
          data-room={room.id}
          data-cursor={over ? "none" : undefined}
          onPointerMove={onMove}
          onPointerDown={onDown}
          onPointerUp={onUp}
          onPointerCancel={onUp}
          onPointerLeave={() => {
            setOver(null);
            engine.current?.lean(0, 0);
          }}
          onClick={onClick}
        >
          {live ? (
            <canvas ref={canvasRef} className={styles.canvas} data-ready={ready || undefined} role="img" aria-label={room.alt} />
          ) : (
            <div
              className={styles.canvas}
              data-ready
              role="img"
              aria-label={room.alt}
              style={{ backgroundImage: `url(${withBase(`/images/rooms/${room.id}.webp`)})` }}
            />
          )}
          <span className={styles.shade} aria-hidden="true" />

          {live &&
            rooms.map((r, i) => (
              <div
                key={r.id}
                ref={(el) => {
                  chipsRef.current[r.id] = el;
                }}
                className={styles.chips}
                data-on={i === shown || undefined}
              >
                {r.things.map((t, n) => (
                  <button
                    key={t.id}
                    type="button"
                    className={styles.tag}
                    style={
                      {
                        "--x": t.at[0],
                        "--y": t.at[1],
                        "--nx": (t.narrow ?? t.at)[0],
                        "--ny": (t.narrow ?? t.at)[1],
                        "--near": t.near - 0.3,
                        "--n": n,
                        "--c": swatchOf(t, palette[r.id][t.id]),
                      } as CSSProperties
                    }
                    data-hung={hung[r.id].includes(t.id) || undefined}
                    data-active={(mine && i === here && active === t.id) || undefined}
                    data-over={(i === here && over === t.id) || undefined}
                    aria-label={`${t.name}, ${palette[r.id][t.id]}: next colour`}
                    onClick={() => touch(t)}
                  >
                    <i aria-hidden="true" />
                    <span>{t.name}</span>
                  </button>
                ))}
              </div>
            ))}

          <div className={styles.foot}>
            <div className={styles.lines}>
              <h2 id="interiors-title" className={styles.line} data-on={here === 0 || undefined}>
                {rooms[0].line} <Word text={said.living} />.
              </h2>
              <h3 className={styles.line} data-on={here === 1 || undefined}>
                {rooms[1].line} <Word text={said.dining} />.
              </h3>
            </div>
            <div className={styles.about}>
              <ChapterLabel label={copy.label} className={styles.label} />
              <p className={styles.lead}>{copy.lead}</p>
            </div>
            <div className={styles.tools}>
              {live && (
                <div className={styles.strip} role="group" aria-label={copy.palette}>
                  {colours.map((c) => (
                    <button
                      key={c.id}
                      type="button"
                      className={styles.chip}
                      style={{ "--c": c.cloth } as CSSProperties}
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
                    sessionStorage.setItem("fai:room", brief(paletteRef.current));
                  } catch {
                    /* storage refused: nothing is taken along */
                  }
                }}
              />
            </div>
          </div>
          <p className={styles.note}>{copy.note}</p>
          <p className="sr-only" aria-live="polite">
            {mine ? `${room.things.map((t) => `${t.name}: ${palette[room.id][t.id]}`).join(", ")}.` : ""}
          </p>
          <div
            ref={brushRef}
            className={styles.brush}
            data-on={under ? "" : undefined}
            style={under ? ({ "--c": swatchOf(under, offer(under)) } as CSSProperties) : undefined}
            aria-hidden="true"
          >
            <span />
          </div>
        </div>
      </div>
    </section>
  );
}
