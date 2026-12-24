"use client";

import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import type { CSSProperties, MouseEvent as ReactMouseEvent, PointerEvent as ReactPointerEvent } from "react";

import { ChapterLabel } from "@/components/ui/ChapterLabel";
import { RaceLink } from "@/components/ui/RaceLink";
import { asFound, brief, colourOf, colours, copy, stations, thingOf } from "@/content/loft";
import type { ColourId, Palette, Shade, Station, Thing, ThingId } from "@/content/loft";
import { withBase } from "@/lib/base-path";
import { cx } from "@/lib/cx";
import { FULL_MOTION, gsap, prefersReducedMotion, ScrollTrigger } from "@/lib/gsap";
import { restRule, settleScroll } from "@/lib/scroll-settle";

import { LoftStage } from "./loft-stage";
import styles from "./LoftWalk.module.css";

/*
 * Interiors: one walk through one house, in the visitor's colours, in a single take.
 *
 * - It begins on the leather of a chair, close enough to touch, without a word. One scroll and the camera
 *   draws back until the whole room stands there; the next walks through it, past the flowers, to the
 *   table; the last leans in under the stairs, where the end of the story lies on the dark timber.
 * - In the room and at the table every thing that can change wears a small tag: its colour, with the next ones
 *   of the strip showing behind it. One or two change in front of the visitor, and the tag of the last one
 *   stands open: "try midnight". Then it is theirs: touch a thing (or its chip) and it takes the next colour on
 *   the strip; a colour taken from the strip goes on what was touched last, and on the next thing touched.
 *   It is one house: what is chosen in one place is seen from every other.
 * - The scroll only says where to: the camera walks there at its own pace, and turns round at any moment.
 *   The page holds at each place for one scroll; the next goes on.
 *
 * Left untouched, the house returns to how it was found once out of sight, so it all happens again.
 */

/** The hold (screens): one leg of the walk, and what is left after the last. The same numbers as in the stylesheet. */
const LEG = 0.62;
const TAIL = 0.3;
/** How far is scrolled before the camera goes (px, and at most this much of a leg): less than one notch of a wheel. */
const NOTCH = 70;
const SWITCH = 0.24;
/** How far it leans that way meanwhile. */
const CREEP = 0.13;
/** Arrived: the words and the chips come out. */
const THERE = 0.955;
/** The place is seen for a moment before anything changes, and after the last change the other chips are hung (ms). */
const FIRST = 700;
const REST_AFTER = 1000;
const LAST = stations.length - 1;

const swatchOf = (t: Thing, c: Shade) => (c === "found" || (c === t.native && t.shows) ? t.shows! : colourOf(c)[t.matter]);
const nextOf = (id: ColourId) => colours[(colours.findIndex((c) => c.id === id) + 1) % colours.length].id;
type Said = Record<"loft" | "dining", ColourId>;
const firstSaid = (): Said => ({ loft: "cognac", dining: "cognac" });
const worded = (s: Station): s is Station & { id: keyof Said } => s.id === "loft" || s.id === "dining";

/** The word that changes: painted over, left to right, as the thing it names is. */
function Word({ text }: { text: string }) {
  const [pair, setPair] = useState({ now: text, was: null as string | null, n: 0 });
  if (pair.now !== text) setPair({ now: text, was: pair.now, n: pair.n + 1 });
  const ref = useRef<HTMLSpanElement>(null);
  const [em, setEm] = useState<number | null>(null);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const measure = () => setEm(el.offsetWidth / parseFloat(getComputedStyle(el).fontSize) || null);
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    void document.fonts?.ready.then(measure);
    return () => ro.disconnect();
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

export function LoftWalk({ contactHref = "#consultation" }: { contactHref?: string }) {
  const [palette, setPalette] = useState<Palette>(asFound);
  const [said, setSaid] = useState<Said>(firstSaid);
  /** Where the camera is, or is going to; and whose words and chips are out: nobody's while it walks. */
  const [here, setHere] = useState(0);
  const [shown, setShown] = useState<number | null>(0);
  const [active, setActive] = useState<ThingId | null>(null);
  /** The colour last used, and whether it was taken from the strip (and so is still to be put on something). */
  const [hand, setHand] = useState<{ id: ColourId; taken: boolean }>({ id: "sage", taken: false });
  const [hung, setHung] = useState<readonly string[]>([]);
  const [over, setOver] = useState<ThingId | null>(null);
  /** The thing whose tag the pointer is on: a tag may open under it, and must not close again for that. */
  const [tagged, setTagged] = useState<ThingId | null>(null);
  const [live, setLive] = useState(true);
  const [mine, setMine] = useState(false);
  const [ready, setReady] = useState(false);

  const sectionRef = useRef<HTMLElement>(null);
  const trackRef = useRef<HTMLDivElement>(null);
  const stageRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const brushRef = useRef<HTMLDivElement>(null);
  const hangers = useRef<(HTMLDivElement | null)[]>([]);
  const engine = useRef<LoftStage | null>(null);
  const paletteRef = useRef(palette);
  const touched = useRef(false);
  const timers = useRef<number[]>([]);
  const drag = useRef<{ id: number; x: number; far: number } | null>(null);
  const dragged = useRef(false);

  const place = stations[here];

  const change = useCallback((at: Station, id: ThingId, to: ColourId, point?: readonly [number, number]) => {
    const tag = `${at.id}-${id}`;
    setHung((h) => (h.includes(tag) ? h : [...h, tag]));
    if (paletteRef.current[id] === to) return;
    paletteRef.current = { ...paletteRef.current, [id]: to };
    setPalette(paletteRef.current);
    if (worded(at)) setSaid((s) => ({ ...s, [at.id]: to }));
    setHand({ id: to, taken: false });
    engine.current?.colour(id, to, at, point);
  }, []);

  const quiet = useCallback(() => {
    timers.current.forEach((t) => window.clearTimeout(t));
    timers.current = [];
  }, []);

  /** From the first touch on, the house is the visitor's: nothing changes by itself. */
  const takeOver = useCallback(() => {
    if (!touched.current) {
      touched.current = true;
      setMine(true);
    }
    quiet();
    setHung(stations.flatMap((s) => s.chips.map((c) => `${s.id}-${c.id}`)));
  }, [quiet]);

  /** What a touch leaves on a thing: the colour just taken from the strip, or else the next one along it. */
  const offer = (id: ThingId): ColourId => {
    let c = hand.taken ? hand.id : nextOf(hand.id);
    if (palette[id] === c) c = nextOf(c);
    return c;
  };

  const touch = (id: ThingId, at?: readonly [number, number]) => {
    const c = offer(id);
    takeOver();
    setActive(id);
    change(place, id, c, at);
  };

  const pick = (id: ColourId) => {
    if (!place.chips.length) return;
    takeOver();
    const t = place.chips.find((x) => x.id === active) ?? place.chips[place.chips.length > 4 ? 4 : 1];
    setActive(t.id);
    change(place, t.id, id);
    if (worded(place)) setSaid((s) => ({ ...s, [place.id]: id }));
    setHand({ id, taken: true });
  };

  // The stage, the visitor's place in it, and what happens by itself.
  useEffect(() => {
    const section = sectionRef.current!;
    const stage = stageRef.current!;
    const canvas = canvasRef.current!;
    const track = trackRef.current!;
    const still = prefersReducedMotion();
    let s: LoftStage | null = null;
    let inView = false;
    let index = 0;
    let arriving = false;
    let queued = 0;
    /** The last place on the walk the scroll was seen at, and which way it was going. */
    let last = 0;
    let down = true;
    const turned = new Set<string>();

    const size = () => {
      if (!s) return;
      s.layout(canvas.clientWidth, canvas.clientHeight);
      hang();
    };
    // The chips hang from the pictures: each place's origin and scale, for the stylesheet.
    const hang = () => {
      if (!s) return;
      stations.forEach((r, i) => {
        const f = s!.frame(r);
        const el = hangers.current[i];
        if (!el) return;
        el.style.setProperty("--ox", `${(-f.x / f.k).toFixed(1)}px`);
        el.style.setProperty("--oy", `${(-f.y / f.k).toFixed(1)}px`);
        el.style.setProperty("--s", (1 / f.k).toFixed(5));
      });
    };

    /** A place is redecorated, a thing at a time; its chips are hung as they change. */
    const turn = (i: number) => {
      const r = stations[i];
      if (!r.chips.length || touched.current || turned.has(r.id) || !s?.ready) return;
      turned.add(r.id);
      const all = () => setHung((h) => [...new Set([...h, ...r.chips.map((c) => `${r.id}-${c.id}`)])]);
      if (still) {
        for (const [id, c] of r.turn) change(r, id, c);
        all();
        return;
      }
      for (const [id, c, ms] of r.turn) timers.current.push(window.setTimeout(() => change(r, id, c), FIRST + ms));
      timers.current.push(window.setTimeout(all, FIRST + (r.turn[r.turn.length - 1]?.[2] ?? 0) + REST_AFTER));
    };

    /** Out of sight and untouched: as found, for the next time. */
    const putBack = () => {
      quiet();
      if (touched.current) return;
      turned.clear();
      paletteRef.current = asFound();
      setPalette(paletteRef.current);
      setSaid(firstSaid());
      setHung([]);
      setHand({ id: "sage", taken: false });
      s?.reset(paletteRef.current);
    };

    /** The camera is there: the place may speak. */
    const arrive = () => {
      if (!arriving || (s && s.arrived(stations[index].way) < THERE)) return;
      arriving = false;
      setShown(index);
      if (inView) turn(index);
    };

    const read = () => {
      queued = 0;
      const vh = window.innerHeight;
      const b = stage.getBoundingClientRect();
      const share = (Math.min(b.bottom, vh) - Math.max(b.top, 0)) / Math.min(vh, b.height);
      const t = track.getBoundingClientRect();
      const leg = ((t.height - b.height) * LEG) / (LEG * LAST + TAIL);
      const far = leg > 0 ? Math.min(LAST, Math.max(0, -t.top / leg)) : 0;
      if (Math.abs(far - last) * leg > 0.5) {
        down = far > last;
        last = far;
      }
      // The way the scroll goes decides: on to the next place once it has left one, back at once when it turns.
      const goes = Math.min(SWITCH, NOTCH / Math.max(1, leg));
      const want = down ? Math.max(index, Math.ceil(far - goes)) : Math.min(index, Math.floor(far + goes));
      if (share <= 0) {
        if (inView) {
          inView = false;
          putBack();
        }
        // Where the visitor will come back to, from above or from below.
        if (want !== index) {
          index = want;
          arriving = false;
          setHere(want);
          setShown(want);
          s?.go(stations[want].way, true);
        }
        return;
      }
      inView = true;
      if (want !== index) {
        index = want;
        arriving = true;
        setHere(want);
        setOver(null);
        setTagged(null);
        setShown(null);
        quiet(); // what was still to change here waits for another visit
        s?.nudge(0);
        s?.go(stations[want].way);
      } else {
        s?.nudge(Math.max(-CREEP, Math.min(CREEP, (far - index) * 0.45)));
        if (share > 0.85 && !arriving) turn(index);
      }
      arrive();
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
          s = new LoftStage(canvas, paletteRef.current, still, stations[index]);
        } catch {
          setLive(false); // no WebGL here: the pictures themselves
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
          setShown(index);
        };
        s.onReady = () => {
          setReady(true);
          size();
          read();
        };
        s.onMove = () => {
          const [x, y] = s!.leaning();
          stage.style.setProperty("--sx", `${x.toFixed(2)}px`);
          stage.style.setProperty("--sy", `${y.toFixed(2)}px`);
          if (arriving) arrive();
        };
        size();
        ro.observe(canvas);
        read();
      },
      { rootMargin: "160% 0px" },
    );
    near.observe(section);
    window.addEventListener("scroll", onScroll, { passive: true });

    // One scroll from place to place: the page rests at each, and lets go on the next.
    const mm = gsap.matchMedia();
    mm.add(FULL_MOTION, () => {
      const trigger = ScrollTrigger.create({ trigger: track, start: "top top", end: "bottom bottom" });
      const leg = () => ((trigger.end - trigger.start) * LEG) / (LEG * LAST + TAIL);
      const screen = () => window.innerHeight;
      const ends = [
        settleScroll({
          trigger,
          range: () => [trigger.start - 0.5 * screen(), trigger.start],
          toScore: (y) => (y - trigger.start) / screen(),
          toScroll: (t) => trigger.start + t * screen(),
          target: (t, direction) => (t < 0 && (direction > 0 || t > -0.1) ? 0 : null),
          stop: 0,
          dwell: true,
        }),
        ...stations.slice(1).map((station, i) =>
          settleScroll({
            trigger,
            range: () => [trigger.start + i * leg(), trigger.start + (i + 1) * leg()],
            toScore: (y) => (y - trigger.start) / leg() - i,
            toScroll: (t) => trigger.start + (i + t) * leg(),
            target: (t, direction) => restRule([0, 1], Math.min(SWITCH, NOTCH / leg()))(t, direction),
            // The same place by place on the way back: however hard the scroll, it ends at the next one.
            stop: 1,
            back: 0,
            within: () => [trigger.start + i * leg(), trigger.start + (i + 1) * leg()],
            dwell: true,
            arriving: (way) => s?.arrived(way > 0 ? station.way : stations[i].way) ?? 1,
          }),
        ),
        // Come back to from below: the last place first.
        settleScroll({
          trigger,
          range: () => [trigger.start + LAST * leg(), trigger.end],
          toScore: (y) => (y - trigger.start) / leg() - LAST,
          toScroll: (t) => trigger.start + (LAST + t) * leg(),
          target: () => null,
          back: 0,
          within: () => [trigger.start + LAST * leg(), trigger.end + screen()],
          dwell: true,
        }),
      ];
      return () => {
        ends.forEach((end) => end());
        trigger.kill();
      };
    });

    return () => {
      mm.revert();
      near.disconnect();
      ro.disconnect();
      cancelAnimationFrame(queued);
      window.removeEventListener("scroll", onScroll);
      quiet();
      s?.destroy();
      engine.current = null;
    };
  }, [change, quiet]);

  const where = (e: { clientX: number; clientY: number }) => {
    const b = canvasRef.current!.getBoundingClientRect();
    return [e.clientX - b.left, e.clientY - b.top, b.width, b.height] as const;
  };
  const onControl = (e: { target: EventTarget }) => !!(e.target as Element).closest("button, a");
  const out = shown === here;

  const onMove = (e: ReactPointerEvent) => {
    const s = engine.current;
    if (!s) return;
    if (e.pointerType !== "mouse") {
      const d = drag.current;
      if (!d || d.id !== e.pointerId || !place.chips.length) return;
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
    s.lean(-(x / w - 0.5) * 20, -(y / h - 0.5) * 9);
    brushRef.current!.style.transform = `translate3d(${x}px, ${y}px, 0)`;
    const found = !out || onControl(e) ? null : s.at(place, x, y);
    const on = found && place.chips.some((c) => c.id === found) ? found : null;
    if (on !== over) setOver(on);
    const tag = ((e.target as Element).closest<HTMLElement>("[data-thing]")?.dataset.thing as ThingId | undefined) ?? null;
    if (tag !== tagged) setTagged(tag);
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
    if (onControl(e) || !s || dragged.current || !out) return;
    const [x, y] = where(e);
    const id = s.at(place, x, y);
    if (id && place.chips.some((c) => c.id === id)) touch(id, s.toPicture(place, x, y));
  };

  const under = over ? thingOf(over) : undefined;
  const [loft, dining] = [stations[1], stations[2]];
  /** The one tag that stands open: what is pointed at, or was touched last here, or else what changed here by itself. */
  const invites = over ?? tagged ?? (place.chips.some((c) => c.id === active) ? active : place.turn[0]?.[0]);
  const lounge = palette.lounge === "found" ? "cognac" : palette.lounge;

  return (
    <section ref={sectionRef} id="interiors" className={styles.section} data-tone="dark" aria-labelledby="interiors-title">
      <div ref={trackRef} className={styles.track}>
        <div
          ref={stageRef}
          className={styles.stage}
          data-at={place.id}
          data-words={(out && worded(place)) || undefined}
          data-cursor={over ? "none" : undefined}
          onPointerMove={onMove}
          onPointerDown={onDown}
          onPointerUp={onUp}
          onPointerCancel={onUp}
          onPointerLeave={() => {
            setOver(null);
            setTagged(null);
            engine.current?.lean(0, 0);
          }}
          onClick={onClick}
        >
          <canvas ref={canvasRef} className={styles.canvas} data-ready={(live && ready) || undefined} role="img" aria-label={place.alt} hidden={!live} />
          {!live &&
            stations.map((r, i) => (
              <div
                key={r.id}
                className={cx(styles.canvas, styles.still)}
                data-on={i === here || undefined}
                role="img"
                aria-label={r.alt}
                aria-hidden={i !== here}
                style={{ backgroundImage: `url(${withBase(`/images/loft/${r.id}.webp`)})`, backgroundPosition: `${(r.gaze / 1672) * 100}% ${r.rise * 100}%` }}
              />
            ))}
          <span className={styles.shade} aria-hidden="true" />

          {stations.map((r, i) =>
            r.chips.length ? (
              <div
                key={r.id}
                ref={(el) => {
                  hangers.current[i] = el;
                }}
                className={styles.chips}
                data-on={(live && i === shown) || undefined}
              >
                {live &&
                  r.chips.map((c, n) => {
                    const t = thingOf(c.id);
                    const next = offer(c.id);
                    return (
                      <button
                        key={c.id}
                        type="button"
                        className={styles.tag}
                        data-thing={c.id}
                        style={
                          {
                            "--x": c.at[0],
                            "--y": c.at[1],
                            "--nx": (c.narrow ?? c.at)[0],
                            "--ny": (c.narrow ?? c.at)[1],
                            "--near": 0.25,
                            "--n": n,
                            "--half": `${Math.round(t.name.length * 3.1 + 21)}px`,
                            "--c": swatchOf(t, palette[c.id]),
                            "--c2": swatchOf(t, next),
                            "--c3": swatchOf(t, nextOf(next)),
                          } as CSSProperties
                        }
                        data-hung={hung.includes(`${r.id}-${c.id}`) || undefined}
                        data-open={(i === here && invites === c.id) || undefined}
                        data-calls={!mine || undefined}
                        data-left={c.at[0] > 1200 || undefined}
                        aria-label={`${t.name}, ${palette[c.id] === "found" ? "as found" : palette[c.id]}. Try ${next}`}
                        onClick={() => touch(c.id)}
                      >
                        <span className={styles.swatch} aria-hidden="true">
                          <i />
                          <i />
                        </span>
                        <span>{t.name}</span>
                        <span className={styles.offer}>
                          <span>try {next}</span>
                        </span>
                      </button>
                    );
                  })}
              </div>
            ) : null,
          )}

          <div className={styles.foot}>
            <div className={styles.lines}>
              <h2 id="interiors-title" className={styles.line} data-on={shown === 1 || undefined}>
                {loft.line} <Word text={said.loft} />.
              </h2>
              <h3 className={styles.line} data-on={shown === 2 || undefined}>
                {dining.line} <Word text={said.dining} />.
              </h3>
            </div>
            <div className={styles.about}>
              <ChapterLabel label={copy.label} className={styles.label} />
              <p className={styles.lead}>{copy.lead}</p>
            </div>
            {live && (
              <div className={styles.tools}>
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
              </div>
            )}
          </div>

          <div
            ref={(el) => {
              hangers.current[LAST] = el;
            }}
            className={styles.close}
            data-on={shown === LAST || undefined}
          >
            <h3 className={styles.last}>
              <span>{copy.close[0]} </span>
              <span>
                {copy.close[1]} <Word text={lounge} />.
              </span>
            </h3>
            <div className={styles.way}>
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
            {mine && place.chips.length ? `${place.chips.map((c) => `${thingOf(c.id).name}: ${palette[c.id] === "found" ? "as found" : palette[c.id]}`).join(", ")}.` : ""}
          </p>
          <div
            ref={brushRef}
            className={styles.brush}
            data-on={under ? "" : undefined}
            style={under ? ({ "--c": swatchOf(under, offer(under.id)) } as CSSProperties) : undefined}
            aria-hidden="true"
          >
            <span />
          </div>
        </div>
      </div>
    </section>
  );
}
