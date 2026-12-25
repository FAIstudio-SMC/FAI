"use client";

import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import type { CSSProperties, MouseEvent as ReactMouseEvent, PointerEvent as ReactPointerEvent } from "react";

import { ChapterLabel } from "@/components/ui/ChapterLabel";
import { RaceLink } from "@/components/ui/RaceLink";
import { asFound, brief, colourOf, colours, copy, plain, RIM, stations, thingOf } from "@/content/courtyard";
import type { ColourId, Palette, Room, Shade, Station, Thing, ThingId } from "@/content/courtyard";
import { withBase } from "@/lib/base-path";
import { cx } from "@/lib/cx";
import { FULL_MOTION, gsap, prefersReducedMotion, ScrollTrigger } from "@/lib/gsap";
import { restRule, settleScroll } from "@/lib/scroll-settle";

import type { Look } from "./courtyard-looks";
import { CourtyardStage } from "./courtyard-stage";
import styles from "./CourtyardWalk.module.css";
import { SavedLooks } from "./SavedLooks";

/*
 * Interiors: one walk through the courtyard house, in the visitor's colours, in a single take.
 *
 * - It begins on the marble itself, edge to edge, without a word. One scroll and the camera draws back along its
 *   dark seam until the whole living room stands round the table; the next walks through the doorway to the long
 *   table under the lamp; the last leaves only the lamp's outline, one fine line on the paper the next chapter
 *   is printed on. Its light falls down the page and the last words stand in it. Then the paper is drawn aside,
 *   the words with it, and on the left the room is still there, in the visitor's colours: where the paper ends,
 *   the drawn lamp goes on as the real one. Going back, the paper is drawn off altogether.
 * - In the room and at the table everything that can change has its legend: a white line, a circle in its
 *   colour, its name. One or two change in front of the visitor. Then it is theirs: touch a thing (or its
 *   circle) and it takes the next colour on the strip; a colour taken from the strip goes on what was touched
 *   last, and on the next thing touched there. Each room has its own colours: what is chosen in one leaves the
 *   other as it is (and is seen from it, through the doorway).
 * - A look the visitor likes is kept with the heart in the corner, for the room it was made in, and can be put on
 *   again (SavedLooks.tsx).
 * - The scroll only says where to: the camera goes there at its own pace, and turns round at any moment.
 *   The page holds at each place for one scroll; the next goes on.
 *
 * Left untouched, the house returns to how it was found once out of sight, so it all happens again.
 * Without motion, or where it cannot be drawn: the marble and the photographs, one under the other.
 */

/** How far is scrolled before the camera goes (px, and at most this much of a leg): less than one notch of a wheel. */
const NOTCH = 70;
const SWITCH = 0.24;
/** How far it leans that way meanwhile. */
const CREEP = 0.13;
/** Arrived: the words and the legends come out. */
const THERE = 0.955;
/** The place is seen for a moment before anything changes, and after the last change the other legends are hung (ms). */
const FIRST = 700;
const REST_AFTER = 1000;
/** The paper: when it is there the words are lit, and are read for a moment (s) before it is drawn aside, leaving this much of the screen. */
const PAPER = 0.5;
const READ = 0.7;
const ASIDE = 0.55;
const LAST = stations.length - 1;
const END = stations[LAST].way;
const ease = (a: number, b: number, v: number) => {
  const t = Math.min(1, Math.max(0, (v - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

const swatchOf = (t: Thing, c: Shade) => (c === "found" || (c === t.native && t.shows) ? t.shows! : colourOf(c)[t.matter]);
const nextOf = (id: ColourId) => colours[(colours.findIndex((c) => c.id === id) + 1) % colours.length].id;
/** The colour each room's line says. */
type Said = Record<Room, ColourId>;
const firstSaid = (): Said => ({ living: "oxblood", dining: "cognac" });
/** The colour last used in a room, and whether it was taken from the strip (and so is still to be put on something). */
type Hand = { id: ColourId; taken: boolean };
const firstHands = (): Record<Room, Hand> => ({ living: { id: "sage", taken: false }, dining: { id: "sage", taken: false } });
const worded = (s: Station): s is Station & { id: Room } => s.id === "living" || s.id === "dining";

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

export function CourtyardWalk({ contactHref = "#consultation" }: { contactHref?: string }) {
  const [palette, setPalette] = useState<Palette>(asFound);
  const [said, setSaid] = useState<Said>(firstSaid);
  /** Where the camera is, or is going to; and whose words and legends are out: nobody's while it walks. */
  const [here, setHere] = useState(0);
  const [shown, setShown] = useState<number | null>(0);
  /** The thing touched last, room by room. */
  const [active, setActive] = useState<Partial<Record<Station["id"], ThingId>>>({});
  const [hands, setHands] = useState(firstHands);
  const [hung, setHung] = useState<readonly string[]>([]);
  const [over, setOver] = useState<ThingId | null>(null);
  const [live, setLive] = useState(true);
  const [mine, setMine] = useState(false);
  const [ready, setReady] = useState(false);

  const sectionRef = useRef<HTMLElement>(null);
  const trackRef = useRef<HTMLDivElement>(null);
  const stageRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const brushRef = useRef<HTMLDivElement>(null);
  const hangers = useRef<(HTMLDivElement | null)[]>([]);
  const sheetRef = useRef<HTMLDivElement>(null);
  const engine = useRef<CourtyardStage | null>(null);
  const paletteRef = useRef(palette);
  const touched = useRef(false);
  const timers = useRef<number[]>([]);
  const drag = useRef<{ id: number; x: number; far: number } | null>(null);
  const dragged = useRef(false);

  const place = stations[here];
  /** What the strip colours: the thing touched last in this room, or else what changed here by itself. */
  const held = active[place.id] ?? place.turn[0]?.[0];

  const change = useCallback((at: Station, id: ThingId, to: ColourId, point?: readonly [number, number]) => {
    const tag = `${at.id}-${id}`;
    setHung((h) => (h.includes(tag) ? h : [...h, tag]));
    if (paletteRef.current[id] === to) return;
    paletteRef.current = { ...paletteRef.current, [id]: to };
    setPalette(paletteRef.current);
    if (worded(at)) {
      setSaid((s) => ({ ...s, [at.id]: to }));
      setHands((h) => ({ ...h, [at.id]: { id: to, taken: false } }));
    }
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
    const hand = hands[thingOf(id).room];
    let c = hand.taken ? hand.id : nextOf(hand.id);
    if (palette[id] === c) c = nextOf(c);
    return c;
  };

  const touch = (id: ThingId, at?: readonly [number, number]) => {
    const c = offer(id);
    takeOver();
    setActive((a) => ({ ...a, [place.id]: id }));
    change(place, id, c, at);
  };

  const pick = (id: ColourId) => {
    if (!held) return;
    takeOver();
    setActive((a) => ({ ...a, [place.id]: held }));
    change(place, held, id);
    if (worded(place)) {
      setSaid((s) => ({ ...s, [place.id]: id }));
      setHands((h) => ({ ...h, [place.id]: { id, taken: true } }));
    }
  };

  /** A look kept earlier is put on: its room at once, each thing from its own place. The other room stays as it is. */
  const wear = (look: Look) => {
    takeOver();
    paletteRef.current = { ...paletteRef.current, ...look.palette };
    setPalette(paletteRef.current);
    setSaid((s) => ({ ...s, [look.room]: look.said }));
    setHands((h) => ({ ...h, [look.room]: { id: look.said, taken: false } }));
    engine.current?.wear(look.palette, place);
  };
  const picture = useCallback(async (room: Room, p: Partial<Palette>) => (await engine.current?.picture(room, { ...paletteRef.current, ...p })) ?? null, []);

  // The stage, the visitor's place in it, and what happens by itself.
  useEffect(() => {
    if (!live) return;
    const section = sectionRef.current!;
    const stage = stageRef.current!;
    const canvas = canvasRef.current!;
    const track = trackRef.current!;
    if (prefersReducedMotion()) return; // the photographs, in the flow of the page
    let s: CourtyardStage | null = null;
    let inView = false;
    let index = 0;
    let arriving = false;
    let queued = 0;
    /** The last place on the walk the scroll was seen at, and which way it was going. */
    let last = 0;
    let down = true;
    const turned = new Set<string>();
    /** The place still being redecorated: left before it is done, it is taken up again on the next visit. */
    let turning: string | null = null;

    const size = () => {
      if (!s) return;
      s.layout(canvas.clientWidth, canvas.clientHeight, !window.matchMedia("(max-aspect-ratio: 135/100)").matches); // as in the stylesheet
      hang();
      lay();
    };

    /** The paper at the end: its edge (share of the screen; 0: it covers all of it, 1: it is gone), and what lies on it. */
    const sheet = sheetRef.current!;
    const [drawing, words] = [sheet.querySelector<HTMLElement>("[data-drawing]")!, sheet.querySelector<HTMLElement>("[data-end]")!];
    const edge = sheet.previousElementSibling as HTMLElement;
    const paper = { edge: 0 };
    let sliding: gsap.core.Tween | null = null;
    const lay = () => {
      if (!s) return;
      const [w, h] = [stage.clientWidth, stage.clientHeight];
      const { narrow } = s;
      const first = s.lies(0);
      s.aside(paper.edge <= ASIDE ? paper.edge / ASIDE : (1 - paper.edge) / (1 - ASIDE), ASIDE);
      const now = s.lies();
      const [x, y] = narrow ? [0, paper.edge * h] : [paper.edge * w, 0];
      sheet.style.transform = `translate3d(${x.toFixed(2)}px, ${y.toFixed(2)}px, 0)`;
      edge.style.transform = narrow ? `translate3d(0, ${y.toFixed(2)}px, 0) translateY(-100%)` : `translate3d(${x.toFixed(2)}px, 0, 0) translateX(-100%)`;
      edge.style.opacity = Math.min(1, paper.edge * 6).toFixed(3);
      // The drawing stays where the lamp is; the words keep to the middle of the paper that is left.
      drawing.style.transform = `translate3d(${(now.x - x).toFixed(2)}px, ${(now.y - y).toFixed(2)}px, 0)`;
      drawing.style.width = `${(1672 * now.s).toFixed(2)}px`;
      const t = Math.min(1, paper.edge / ASIDE);
      // Under the lamp they are as large as the paper there allows; drawn aside, they come to their full size.
      const [tall, air] = [words.offsetHeight, 0.045 * h];
      const small = Math.min(1, (h - (first.y + 318 * first.s) - 2 * air) / tall);
      const under = [first.x + 832 * first.s, Math.min(first.y + 404 * first.s, h - air - tall * small) + (tall * small) / 2];
      const beside = narrow ? [w / 2, ((1 - ASIDE) * h) / 2] : [((1 - ASIDE) * w) / 2, h / 2];
      words.style.transform = `translate3d(${(under[0] + (beside[0] - under[0]) * t).toFixed(2)}px, ${(under[1] + (beside[1] - under[1]) * t).toFixed(2)}px, 0) translate(-50%, -50%) scale(${(small + (1 - small) * t).toFixed(4)})`;
    };
    const slide = (to: number, duration: number, delay = 0, done?: () => void) => {
      sliding?.kill();
      sliding = gsap.to(paper, {
        edge: to,
        duration,
        delay,
        ease: "power3.inOut",
        onUpdate: () => {
          lay();
          leave();
        },
        onComplete: done,
      });
    };
    /** As it is found: covering everything and without a word, or drawn aside already. */
    const put = (aside: boolean) => {
      sliding?.kill();
      paper.edge = aside ? ASIDE : 0;
      sheet.setAttribute("data-now", "");
      sheet.toggleAttribute("data-on", aside);
      leave();
      lay();
    };
    const go = (now = false) => {
      if (!s) return;
      if (now) {
        s.go(stations[index].way, true);
        put(index === LAST);
      } else if (index === LAST) {
        // Turned round before it was gone: it comes back.
        if (paper.edge > 0.01) slide(ASIDE, 0.7);
        else s.go(END);
      } else if (paper.edge > 0.01) {
        // The room is there behind the paper: the paper is drawn off it.
        slide(1, 0.75, 0, () => {
          s!.go(stations[LAST - 1].way, true);
          put(false);
          s!.go(stations[index].way);
        });
      } else {
        sliding?.kill();
        sheet.removeAttribute("data-on");
        s.go(stations[index].way);
      }
    };
    // The legends hang from the pictures: each place's origin and scale, for the stylesheet.
    let hungAt = NaN;
    const hang = () => {
      if (!s) return;
      hungAt = s.frame(stations[index]).x;
      stations.forEach((r, i) => {
        const f = s!.frame(r);
        const el = hangers.current[i];
        if (!el) return;
        el.style.setProperty("--ox", `${(-f.x / f.k).toFixed(1)}px`);
        el.style.setProperty("--oy", `${(-f.y / f.k).toFixed(1)}px`);
        el.style.setProperty("--s", (1 / f.k).toFixed(5));
      });
    };

    /** The last leg: the room goes into the paper, and the lamp's line stays. */
    let left = NaN;
    const leave = () => {
      if (!s) return;
      const far = Math.max(0, s.far - (END - 1));
      const cover = ease(0.06, 0.74, far);
      if (far !== left) {
        if (far > 0 && !(left > 0)) lay(); // the camera is at the table: this is where the lamp lies
        left = far;
        sheet.style.setProperty("--paper", cover.toFixed(3));
        sheet.style.setProperty("--rim", (0.87 * ease(0.02, 0.4, far)).toFixed(3));
      }
      const tone = cover > 0.5 && paper.edge < 0.8 ? "light" : "dark";
      if (section.dataset.tone === tone) return;
      section.dataset.tone = tone;
      // The header reads the tone as the page scrolls; here the page stands still while the camera goes.
      const header = document.querySelector<HTMLElement>("header[data-tone]");
      if (header && inView) header.dataset.tone = tone;
    };

    /** A place is redecorated, a thing at a time; its legends are hung as they change. */
    const turn = (i: number) => {
      const r = stations[i];
      if (!r.chips.length || touched.current || turned.has(r.id) || !s?.ready) return;
      turned.add(r.id);
      turning = r.id;
      const all = () => {
        turning = null;
        setHung((h) => [...new Set([...h, ...r.chips.map((c) => `${r.id}-${c.id}`)])]);
      };
      for (const [id, c, ms] of r.turn) timers.current.push(window.setTimeout(() => change(r, id, c), FIRST + ms));
      timers.current.push(window.setTimeout(all, FIRST + (r.turn[r.turn.length - 1]?.[2] ?? 0) + REST_AFTER));
    };

    /** Out of sight and untouched: as found, for the next time. */
    const putBack = () => {
      quiet();
      if (touched.current) return;
      turned.clear();
      turning = null;
      paletteRef.current = asFound();
      setPalette(paletteRef.current);
      setSaid(firstSaid());
      setHung([]);
      setHands(firstHands());
      s?.reset(paletteRef.current);
    };

    /** The camera is there: the place may speak. */
    const arrive = () => {
      if (!arriving || (s && s.arrived(stations[index].way) < (index === LAST ? PAPER : THERE))) return;
      arriving = false;
      setShown(index);
      if (index === LAST && s && paper.edge < 0.01) {
        sheet.removeAttribute("data-now");
        void sheet.offsetWidth; // from the dark
        sheet.setAttribute("data-on", "");
        slide(ASIDE, 1, READ);
      }
      if (inView) turn(index);
    };

    const read = () => {
      queued = 0;
      const vh = window.innerHeight;
      const b = stage.getBoundingClientRect();
      const share = (Math.min(b.bottom, vh) - Math.max(b.top, 0)) / Math.min(vh, b.height);
      const t = track.getBoundingClientRect();
      const leg = (t.height - b.height) / LAST;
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
          s?.visible(false);
          putBack();
        }
        // Where the visitor will come back to, from above or from below.
        if (want !== index) {
          index = want;
          arriving = false;
          setHere(want);
          setShown(want);
          go(true);
        }
        return;
      }
      inView = true;
      s?.visible(true);
      if (want !== index) {
        index = want;
        arriving = true;
        setHere(want);
        setOver(null);
        setShown(null);
        quiet(); // what was still to change here waits for another visit
        if (turning) turned.delete(turning);
        turning = null;
        s?.nudge(0);
        go();
      } else {
        // The page comes to rest a pixel or two beside the place; the camera, on it: there the photograph is exact.
        const off = leg > 0 ? far - index : 0;
        const still = 4 / Math.max(1, leg);
        s?.nudge(Math.max(-CREEP, Math.min(CREEP, Math.sign(off) * Math.max(0, Math.abs(off) - still) * 0.45)));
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
          s = new CourtyardStage(canvas, paletteRef.current, stations[index]);
        } catch {
          setLive(false); // no WebGL here: the photographs themselves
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
          put(index === LAST);
          size();
          read();
        };
        s.onMove = () => {
          leave();
          // Looked along sideways (a narrow screen): the legends go with the room.
          if (s!.frame(stations[index]).x !== hungAt) hang();
          if (arriving) arrive();
        };
        size();
        ro.observe(canvas);
        ro.observe(words);
        read();
      },
      { rootMargin: "160% 0px" },
    );
    near.observe(section);
    window.addEventListener("scroll", onScroll, { passive: true });

    // One scroll from place to place: the page rests at each, and lets go on the next.
    const mm = gsap.matchMedia();
    mm.add(FULL_MOTION, () => {
      // (As far as the stage is held, which on a phone is not always the height of the screen.)
      const trigger = ScrollTrigger.create({ trigger: track, start: "top top", end: () => `+=${track.offsetHeight - stage.offsetHeight}` });
      const leg = () => (trigger.end - trigger.start) / LAST;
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
            arriving: (way) => {
              if (!s) return 1;
              if (way < 0) return s.arrived(stations[i].way);
              return i + 1 < LAST ? s.arrived(station.way) : 0.3 * s.arrived(END) + 0.7 * Math.min(1, paper.edge / ASIDE);
            },
            // The end always comes to a stand, however fast the scroll: only the next one takes it away.
            ...(i + 1 === LAST && { patience: 4.2, stands: 0.3 }),
          }),
        ),
        // From the end the page scrolls freely, as anywhere; come back to from below, it stops at the last place first.
        settleScroll({
          trigger,
          range: () => [trigger.end, trigger.end + stage.offsetHeight],
          toScore: (y) => (y - trigger.end) / stage.offsetHeight,
          toScroll: (t) => trigger.end + t * stage.offsetHeight,
          target: () => null,
          back: 0,
          within: () => [trigger.end, trigger.end + screen()],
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
      sliding?.kill();
      s?.destroy();
      engine.current = null;
    };
  }, [change, quiet, live]);

  const where = (e: { clientX: number; clientY: number }) => {
    const b = canvasRef.current!.getBoundingClientRect();
    return [e.clientX - b.left, e.clientY - b.top] as const;
  };
  const onControl = (e: { target: EventTarget }) => !!(e.target as Element).closest("button, a, [data-looks]");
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
    const [x, y] = where(e);
    brushRef.current!.style.transform = `translate3d(${x}px, ${y}px, 0)`;
    const found = !out || onControl(e) ? null : s.at(place, x, y);
    const on = found && place.chips.some((c) => c.id === found) ? found : null;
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
    if (onControl(e) || !s || dragged.current || !out) return;
    const [x, y] = where(e);
    const id = s.at(place, x, y);
    if (id && place.chips.some((c) => c.id === id)) touch(id, s.toPicture(place, x, y));
  };

  const under = over ? thingOf(over) : undefined;
  const [living, dining] = [stations[1], stations[2]];
  /** The one circle with a ring round it: what is pointed at, or else what the strip colours. */
  const invites = over ?? held;

  return (
    <section ref={sectionRef} id="interiors" className={styles.section} data-tone="dark" data-plain={!live || undefined} aria-labelledby="interiors-title">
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
          }}
          onClick={onClick}
        >
          <canvas ref={canvasRef} className={styles.canvas} data-ready={(live && ready) || undefined} role="img" aria-label={place.alt} />
          <span className={styles.shade} aria-hidden="true" />

          {stations.map((r, i) =>
            r.chips.length ? (
              <div
                key={r.id}
                ref={(el) => {
                  hangers.current[i] = el;
                }}
                className={styles.chips}
                data-on={i === shown || undefined}
              >
                {r.chips.map((c, n) => {
                    const t = thingOf(c.id);
                    const next = offer(c.id);
                    return (
                      <div
                        key={c.id}
                        className={styles.legend}
                        style={
                          {
                            "--x": c.at[0],
                            "--y": c.at[1],
                            "--tx": c.to[0],
                            "--ty": c.to[1],
                            "--nx": (c.narrow ?? c).at[0],
                            "--ny": (c.narrow ?? c).at[1],
                            "--ntx": (c.narrow ?? c).to[0],
                            "--nty": (c.narrow ?? c).to[1],
                            "--n": n,
                            "--c": swatchOf(t, palette[c.id]),
                          } as CSSProperties
                        }
                        data-hung={hung.includes(`${r.id}-${c.id}`) || undefined}
                        data-open={(i === here && invites === c.id) || undefined}
                        data-calls={!mine || undefined}
                        data-wide={c.narrow === null || undefined}
                      >
                        <svg className={styles.leader} viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">
                          <path d="M0 100 L62 0 H100" vectorEffect="non-scaling-stroke" />
                        </svg>
                        <button
                          type="button"
                          className={styles.tag}
                          aria-label={`${t.name}, ${palette[c.id] === "found" ? "as found" : palette[c.id]}. Change to ${next}`}
                          onClick={() => touch(c.id)}
                        >
                          <span className={styles.disc} aria-hidden="true" />
                          <span className={styles.name}>{t.name}</span>
                        </button>
                      </div>
                    );
                  })}
              </div>
            ) : null,
          )}

          <div className={styles.foot}>
            <div className={styles.lines}>
              <h2 id="interiors-title" className={styles.line} data-on={shown === 1 || undefined}>
                {living.line} <Word text={said.living} />.
              </h2>
              <h3 className={styles.line} data-on={shown === 2 || undefined}>
                {dining.line} <Word text={said.dining} />.
              </h3>
            </div>
            <div className={styles.about}>
              <ChapterLabel label={copy.label} className={styles.label} />
              <p className={styles.lead}>{copy.lead}</p>
            </div>
            <div className={styles.tools}>
              <div className={styles.strip} role="group" aria-label={copy.palette}>
                {colours.map((c) => (
                  <button
                    key={c.id}
                    type="button"
                    className={styles.chip}
                    style={{ "--c": c.cloth } as CSSProperties}
                    aria-label={c.id}
                    aria-pressed={held !== undefined && palette[held] === c.id}
                    onClick={() => pick(c.id)}
                  />
                ))}
              </div>
            </div>
          </div>

          <span className={styles.edge} aria-hidden="true" />
          <div ref={sheetRef} className={styles.sheet}>
            <span className={styles.paper} aria-hidden="true" />
            <svg className={styles.rim} data-drawing="" viewBox="0 0 1672 941" aria-hidden="true">
              <path d={RIM} vectorEffect="non-scaling-stroke" />
            </svg>
            <div className={styles.end} data-end="">
              <h3 className={styles.last}>
                {copy.close.map((line) => (
                  <span key={line}>{line} </span>
                ))}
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
          </div>

          <SavedLooks
            room={out && worded(place) ? place.id : null}
            palette={palette}
            said={said}
            asks={active[place.id] !== undefined}
            picture={picture}
            onKeep={takeOver}
            onWear={wear}
          />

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

      <div className={styles.plain}>
        {plain.map((p) => (
          <figure key={p.file} className={styles[p.file]}>
            {/* eslint-disable-next-line @next/next/no-img-element -- the kit's own file, as it is */}
            <img src={withBase(`/images/courtyard/${p.file}.webp`)} width={p.size[0]} height={p.size[1]} alt={p.alt} loading="lazy" decoding="async" />
          </figure>
        ))}
        <div className={styles.plainEnd}>
          <h3 className={styles.last}>
            {copy.close.map((line) => (
              <span key={line}>{line} </span>
            ))}
          </h3>
          <RaceLink label={copy.cta} href={contactHref} className={styles.begin} />
        </div>
      </div>
    </section>
  );
}
