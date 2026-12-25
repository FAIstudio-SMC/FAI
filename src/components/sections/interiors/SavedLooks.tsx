"use client";

import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import type { CSSProperties } from "react";

import { colours, copy } from "@/content/courtyard";
import type { ColourId, Palette, Room } from "@/content/courtyard";

import { kept, nameOf, partOf, worn } from "./courtyard-looks";
import type { Look } from "./courtyard-looks";
import styles from "./SavedLooks.module.css";

/*
 * The visitor's own looks, in the corner of the room. A heart keeps the room as it is now: it fills with
 * gold and sends out a few fine lines, with a dot of every colour in the room between them; a small print of
 * the room goes from it to the visitor's looks, and the heart is empty again for the next one.
 *
 * The print is the way back to them: the looks kept in this room so far. Touched, one is put on again, and the
 * other room stays as it is: each has its own looks, and shows only those. They stay with this visit and are sent nowhere (courtyard-looks.ts).
 */

/** How long it says so (ms). */
const SAYS = 2300;
const RAYS = [0, 1, 2, 3, 4, 5, 6, 7];
const HEART = "M12 20.4C5.6 15.9 2.9 12.4 2.9 8.9 2.9 6.2 5 4.1 7.6 4.1 9.4 4.1 11.1 5.1 12 6.8 12.9 5.1 14.6 4.1 16.4 4.1 19 4.1 21.1 6.2 21.1 8.9 21.1 12.4 18.4 15.9 12 20.4Z";

interface Props {
  /** The room whose words are out; null: the camera walks, or the place has none. */
  room: Room | null;
  palette: Palette;
  said: Record<Room, ColourId>;
  /** The visitor has changed something in this room: the heart asks for it, once. */
  asks: boolean;
  picture: (room: Room, palette: Partial<Palette>) => Promise<string | null>;
  onKeep: () => void;
  onWear: (look: Look) => void;
}

export function SavedLooks({ room, palette, said, asks, picture, onKeep, onWear }: Props) {
  const all = useSyncExternalStore(kept.subscribe, kept.get, kept.none);
  const [answer, setAnswer] = useState<{ kind: "saved" | "same"; n: number; tones: string[] } | null>(null);
  const [open, setOpen] = useState(false);
  /** The room last stood in: its looks stay while they go out of sight. */
  const [at, setAt] = useState<Room>("living");
  const looks = useMemo(() => all.filter((l) => l.room === at), [all, at]);
  const [long, setLong] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);
  const albumRef = useRef<HTMLButtonElement>(null);
  const saveRef = useRef<HTMLButtonElement>(null);
  const listRef = useRef<HTMLUListElement>(null);
  const timer = useRef(0);
  const count = useRef(0);
  /** The look whose picture is still being made. */
  const making = useRef<Look | null>(null);

  if (room && room !== at) {
    setAt(room);
    setAnswer(null);
  }
  if (open && (!room || !looks.length)) setOpen(false);

  useEffect(() => () => window.clearTimeout(timer.current), []);

  // While the site's header is out it has the corner: the heart hangs below it.
  useEffect(() => {
    const header = document.querySelector<HTMLElement>("header[data-tone]");
    const root = rootRef.current;
    if (!header || !root) return;
    const read = () => root.toggleAttribute("data-under", header.dataset.hidden !== "true");
    read();
    const watch = new MutationObserver(read);
    watch.observe(header, { attributes: true, attributeFilter: ["data-hidden"] });
    return () => watch.disconnect();
  }, []);

  // A look without its picture: it is made now, one at a time.
  useEffect(() => {
    if (!room) return;
    const bare = looks.find((l) => !l.picture);
    if (!bare) return;
    const later = window.setTimeout(async () => {
      const p = await picture(bare.room, bare.palette);
      if (p) kept.set(kept.get().map((l) => (l.id === bare.id ? { ...l, picture: p } : l)));
    }, 400);
    return () => window.clearTimeout(later);
  }, [looks, room, open, picture]);

  // Open: a touch anywhere else, or Escape, puts the looks away. More of them than there is room for: the list scrolls, not the page.
  useEffect(() => {
    if (!open) return;
    const outside = (e: PointerEvent) => {
      if (!rootRef.current!.contains(e.target as Node)) setOpen(false);
    };
    const key = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      setOpen(false);
      albumRef.current?.focus();
    };
    document.addEventListener("pointerdown", outside);
    document.addEventListener("keydown", key);
    return () => {
      document.removeEventListener("pointerdown", outside);
      document.removeEventListener("keydown", key);
    };
  }, [open]);
  useEffect(() => {
    const list = listRef.current;
    if (!list) return;
    const ro = new ResizeObserver(() => setLong(list.scrollHeight > list.clientHeight + 1));
    ro.observe(list);
    for (const li of list.children) ro.observe(li);
    return () => ro.disconnect();
  }, [looks]);

  // The heart answers at once; the look lies among the others as soon as its picture is made.
  const keep = async () => {
    const look: Look = { id: Date.now().toString(36), room: at, palette: partOf(at, palette), said: said[at] };
    making.current = look;
    const p = await picture(at, look.palette);
    if (making.current === look) making.current = null;
    kept.set([p ? { ...look, picture: p } : look, ...kept.get()]);
  };
  const save = () => {
    const known = looks.some((l) => worn(l, palette)) || (making.current?.room === at && worn(making.current, palette));
    if (!known) void keep();
    onKeep();
    // The colours of the room, each once, in the order of the strip.
    const here = new Set<string>(Object.values(partOf(at, palette)));
    setAnswer({ kind: known ? "same" : "saved", n: ++count.current, tones: colours.filter((c) => here.has(c.id)).map((c) => c.cloth) });
    window.clearTimeout(timer.current);
    timer.current = window.setTimeout(() => setAnswer(null), SAYS);
  };

  const remove = (look: Look) => {
    kept.set(kept.get().filter((l) => l.id !== look.id));
    // The button just pressed is gone: the keyboard goes on from the next one, or from the heart.
    if (looks.length > 1) requestAnimationFrame(() => listRef.current?.querySelector<HTMLElement>("button")?.focus({ preventScroll: true }));
    else saveRef.current?.focus({ preventScroll: true });
  };

  const last = looks[0];

  return (
    <div ref={rootRef} className={styles.looks} data-looks="" data-on={room ? "" : undefined}>
      <div className={styles.bar}>
        {last && (
          <button
            ref={albumRef}
            type="button"
            className={styles.album}
            aria-label={copy.looks.title[at]}
            aria-expanded={open}
            aria-controls="saved-looks"
            data-more={looks.length > 1 || undefined}
            onClick={() => setOpen(!open)}
          >
            <span key={last.id} className={styles.print} data-new={answer?.kind === "saved" || undefined}>
              {/* eslint-disable-next-line @next/next/no-img-element -- made here, from the visitor's own room */}
              {last.picture && <img src={last.picture} alt="" />}
            </span>
            <svg key={`mark-${last.id}`} className={styles.mark} data-new={answer?.kind === "saved" || undefined} viewBox="0 0 24 24" aria-hidden="true">
              <path d={HEART} />
            </svg>
          </button>
        )}
        <button
          ref={saveRef}
          type="button"
          className={styles.save}
          aria-label={copy.looks.save}
          data-says={answer?.kind}
          data-asks={(asks && !looks.length) || undefined}
          onClick={save}
        >
          <span className={styles.words} aria-hidden="true">
            <span data-word="save">{copy.looks.save}</span>
            <span data-word="saved">{copy.looks.saved}</span>
            <span data-word="same">{copy.looks.same}</span>
          </span>
          <svg className={styles.heart} viewBox="0 0 24 24" aria-hidden="true">
            {answer?.kind === "saved" && (
              <g key={answer.n} className={styles.burst}>
                {RAYS.map((i) => (
                  <g key={i} transform={`rotate(${i * 45} 12 12)`}>
                    <path className={styles.ray} d="M12 -3V-10.4" pathLength={1} />
                  </g>
                ))}
                {RAYS.map((i) => (
                  <g key={i} transform={`rotate(${i * 45 + 22.5} 12 12)`}>
                    <circle className={styles.dot} cx="12" cy="-5.8" r="2.2" style={{ "--c": answer.tones[i % answer.tones.length] } as CSSProperties} />
                  </g>
                ))}
              </g>
            )}
            <g key={`heart-${answer?.n ?? 0}`} className={styles.beat}>
              <path className={styles.fill} d={HEART} />
              <path className={styles.line} d={HEART} />
            </g>
          </svg>
        </button>
      </div>

      <div id="saved-looks" className={styles.tray} data-open={open || undefined} role="group" aria-label={copy.looks.title[at]}>
        <div className={styles.head}>
          <p className={styles.title}>{copy.looks.title[at]}</p>
          <p className={styles.note}>{copy.looks.note}</p>
          <button
            type="button"
            className={styles.close}
            aria-label={copy.looks.close}
            onClick={() => {
              setOpen(false);
              albumRef.current?.focus({ preventScroll: true });
            }}
          >
            <Cross />
          </button>
        </div>
        <ul ref={listRef} className={styles.list} data-lenis-prevent={long ? "" : undefined}>
          {looks.map((look, n) => (
            <li key={look.id} className={styles.look} style={{ "--n": Math.min(n, 6) } as CSSProperties}>
              <button type="button" className={styles.wear} aria-pressed={worn(look, palette)} onClick={() => onWear(look)}>
                <span className={styles.sheet}>
                  {/* eslint-disable-next-line @next/next/no-img-element -- made here, from the visitor's own room */}
                  {look.picture && <img src={look.picture} alt="" />}
                </span>
                <span className={styles.name}>{nameOf(look)}</span>
              </button>
              <button type="button" className={styles.remove} aria-label={`Remove ${nameOf(look)}`} onClick={() => remove(look)}>
                <Cross />
              </button>
            </li>
          ))}
        </ul>
      </div>

      <p className="sr-only" role="status">
        {answer ? copy.looks[answer.kind] : ""}
      </p>
    </div>
  );
}

const Cross = () => (
  <svg viewBox="0 0 10 10" aria-hidden="true">
    <path d="M1.5 1.5l7 7M8.5 1.5l-7 7" />
  </svg>
);
