"use client";

import Image from "next/image";
import { useEffect, useReducer, useRef } from "react";

import { RaceLink } from "@/components/ui/RaceLink";
import { contact } from "@/content/contact";
import { cx } from "@/lib/cx";
import { FULL_MOTION, gsap, prefersReducedMotion, ScrollTrigger } from "@/lib/gsap";
import { settleScroll } from "@/lib/scroll-settle";

import styles from "./Invitation.module.css";

/*
 * The contact chapter: "Let's make it yours." (chosen from /lab/contact, 2026-12-22), the page's last
 * call before the footer, and a whole screen of its own.
 *
 * The sentence rises on one line; a moment later the word "it" opens like a window: a slit on the
 * baseline beneath it parts upwards and downwards, lifting the word away, and the line makes room until
 * it spans the page. The window then keeps turning, through rooms and pieces (the turn is the site's
 * own: the header's and the buttons' words roll the same way). Pointed at, it rests; tapped, it turns.
 * The few words and the way in come last, under "yours.", ending level with the window's foot.
 *
 * The page comes to rest on it: a scroll that would run on past is caught here once, and the next one
 * lifts the whole screen off the footer (the shared settle). A touch screen, where a flick cannot be
 * caught, holds the scene for a little of the scroll instead (CSS).
 * Without motion the window is open from the start and its picture simply changes.
 */

/** After the sentence starts to rise, "it" opens (ms). */
const BECOME = 1100;
/** How much longer it waits, at most, for its first picture to load (ms). */
const PATIENCE = 2500;
/** After it starts to open, the chevrons of the way in arrive (ms). */
const ARRIVE = 1700;
/** One turn of the picture, kept in step with --roll in the CSS (ms). */
const ROLL = 1400;
/** How long each picture rests before the next turns in (ms). */
const REST = 3200;

const count = contact.its.length;

/** Which picture is shown and which one just turned away. */
type Reel = { shown: number; gone: number | null };
const turn = ({ shown }: Reel): Reel => ({ shown: (shown + 1) % count, gone: shown });

export function Invitation() {
  const root = useRef<HTMLElement>(null);
  const title = useRef<HTMLHeadingElement>(null);
  const [{ shown, gone }, next] = useReducer(turn, { shown: 0, gone: null });

  const inView = useRef(false);
  const held = useRef(false);
  const opened = useRef(false);
  const timer = useRef<number | undefined>(undefined);
  const arrival = useRef<number[]>([]);

  const pause = () => window.clearTimeout(timer.current);

  /** The next turn, unless the chapter is out of sight or the picture is being looked at. */
  const schedule = (ms: number) => {
    pause();
    if (!opened.current || !inView.current || held.current || document.hidden) return;
    timer.current = window.setTimeout(() => {
      next();
      schedule(ROLL + REST);
    }, ms);
  };

  /** "it" opens onto the first picture; then the way in's chevrons arrive. */
  const open = () => {
    const section = root.current;
    if (opened.current || !section) return;
    opened.current = true;
    section.dataset.open = "";
    arrival.current.push(
      window.setTimeout(() => {
        const way = section.querySelector<HTMLElement>("[data-way]");
        if (way) delete way.dataset.await;
      }, ARRIVE),
    );
    schedule(ROLL + REST);
  };

  const turnNow = () => {
    if (!opened.current) return open();
    next();
    schedule(ROLL + REST);
  };

  useEffect(() => {
    const section = root.current;
    const heading = title.current;
    if (!section || !heading) return;
    const still = prefersReducedMotion();

    if (still) {
      opened.current = true;
    } else {
      section.dataset.armed = "";
      const way = section.querySelector<HTMLElement>("[data-way]");
      if (way) way.dataset.await = "";
    }

    let arrived = false;
    const io = new IntersectionObserver(
      ([entry]) => {
        inView.current = entry.isIntersecting;
        if (!entry.isIntersecting) return pause();
        if (!arrived) {
          arrived = true;
          section.dataset.in = "";
          if (!still) {
            // Never onto an empty window: a slow first picture is waited for, a little.
            const first = section.querySelector("img");
            const ready = first ? first.decode().catch(() => {}) : Promise.resolve();
            arrival.current.push(
              window.setTimeout(() => void ready.then(open), BECOME),
              window.setTimeout(open, BECOME + PATIENCE),
            );
            return;
          }
        }
        schedule(REST);
      },
      // Once the sentence is well inside the screen (a margin, not a ratio: robust on short screens).
      { rootMargin: "0px 0px -22% 0px" },
    );
    io.observe(heading);

    const onVisibility = () => (document.hidden ? pause() : schedule(REST));
    document.addEventListener("visibilitychange", onVisibility);

    const timeouts = arrival.current;
    return () => {
      io.disconnect();
      document.removeEventListener("visibilitychange", onVisibility);
      timeouts.forEach((t) => window.clearTimeout(t));
      pause();
    };
    // The handlers read only refs; they are the same on every render.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // The page rests on this screen, and then on the footer: never on a slice of both.
  useEffect(() => {
    const section = root.current;
    if (!section) return;
    const mm = gsap.matchMedia();
    mm.add(FULL_MOTION, () => {
      // Scroll positions: the scene fills the screen (arrive), may be left (leave), the footer is up (end).
      const at = { arrive: 0, leave: 0, end: 0, screen: 1 };
      const trigger = ScrollTrigger.create({
        trigger: section,
        start: "top bottom",
        end: () => `+=${section.offsetHeight + window.innerHeight}`,
        onRefresh: () => {
          const { top, bottom } = section.getBoundingClientRect();
          at.screen = window.innerHeight;
          at.arrive = top + window.scrollY;
          at.leave = Math.max(at.arrive, bottom + window.scrollY - at.screen);
          at.end = Math.min(ScrollTrigger.maxScroll(window), at.leave + at.screen);
        },
      });
      // Where the scene stands when come back to from the footer: inside a touch screen's hold, clear of
      // its end (a phone's own bars change the screen's height).
      const BACK = 1e-4;
      const back = () => Math.max(at.arrive, at.leave - 96);
      // The score: -1 … 0 the screen arrives; 0 it stands; 0 … 1 it lifts off the footer.
      const stopSettling = settleScroll({
        trigger,
        range: () => [at.arrive - 0.6 * at.screen, at.end],
        toScore: (y) => {
          if (y < at.arrive) return (y - at.arrive) / at.screen;
          return y <= at.leave ? 0 : (y - at.leave) / Math.max(1, at.end - at.leave);
        },
        toScroll: (t) => {
          if (t <= 0) return at.arrive + t * at.screen;
          return t <= BACK ? back() : at.leave + t * (at.end - at.leave);
        },
        target: (t, direction) => {
          if (t === 0) return null;
          if (t < 0) return direction > 0 || t > -0.1 ? 0 : null;
          return (direction > 0 ? t > 0.1 : t > 0.9) ? 1 : BACK;
        },
        stop: 0,
        dwell: true,
      });
      return () => {
        stopSettling();
        trigger.kill();
      };
    });
    return () => mm.revert();
  }, []);

  const at = (i: number) => (i === shown ? "on" : i === gone ? "above" : "below");
  const { before, it, after } = contact.title;

  return (
    <section ref={root} id="consultation" className={styles.section} aria-labelledby="contact-title">
      <div className={styles.stage}>
        <div className={styles.scene}>
          <h2 ref={title} id="contact-title" className={styles.title}>
            <span className={styles.line}>
              <span className={styles.rise}>{before} </span>
            </span>
            <span className={styles.slot}>
              <span className={styles.line}>
                <span className={styles.rise}>
                  <span className={styles.word}>{it}</span>
                </span>
              </span>
              <span
                className={styles.window}
                aria-hidden="true"
                data-cursor="interactive"
                onPointerEnter={() => {
                  held.current = true;
                  pause();
                }}
                onPointerLeave={() => {
                  held.current = false;
                  schedule(REST);
                }}
                onClick={turnNow}
              >
                <span className={styles.view}>
                  {contact.its.map((p, i) => (
                    <span key={p.name} className={styles.reel} data-at={at(i)}>
                      <span className={styles.inner}>
                        <Image
                          src={p.src}
                          alt={p.alt}
                          fill
                          quality={80}
                          sizes="(min-width: 800px) 27vw, 92vw"
                          className={styles.photo}
                          style={{ objectPosition: p.focus }}
                        />
                      </span>
                    </span>
                  ))}
                </span>
              </span>
            </span>{" "}
            <span className={styles.line}>
              <span className={styles.rise}>{after}</span>
            </span>
          </h2>

          <div className={styles.aside}>
            <div className={styles.words}>
              <p className={cx(styles.lead, "type-lead")}>{contact.lead}</p>
              <p className={cx(styles.reply, "type-small")}>{contact.reply}</p>
            </div>
            <RaceLink href={contact.link.href} label={contact.link.label} className={styles.way} data-way />
          </div>
        </div>
      </div>
    </section>
  );
}
