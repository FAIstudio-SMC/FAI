"use client";

import { useEffect, useRef, useState } from "react";
import type { CSSProperties, MouseEvent as ReactMouseEvent, PointerEvent as ReactPointerEvent } from "react";

import { ArrowLink } from "@/components/ui/ArrowLink";
import { ChapterLabel } from "@/components/ui/ChapterLabel";
import { cx } from "@/lib/cx";

import { chapter, hd, materialAt, plate, rooms } from "../interiors-content";
import type { Pt } from "../interiors-content";
import styles from "./in-hand.module.css";

/*
 * Demo A, "In hand": a room you can look into.
 *
 * The room is a restrained plate. Over it, a sample chip: a window that magnifies the surface it is
 * over, read from the full-resolution image, with the material's name on its tag (a sample card as
 * a designer holds one up to a wall). It follows the hand with a little weight. Left alone, it rests
 * on the material named in the ledger beside the room; choosing a material there carries it across.
 * Below, the four rooms. On a phone, tap the room (or a material) to look closer.
 */
const MAG = 2.8;
const FOLLOW = 0.2;

type Engine = { aim: (p: Pt, jump?: boolean) => void; room: (i: number) => void; named: () => string | null };

const signatureFocus = (i: number): Pt => {
  const r = rooms[i];
  return r.materials.find((m) => m.id === r.signature.id)!.focus;
};

export function InHand() {
  const [ri, setRi] = useState(0);
  const room = rooms[ri];
  const [active, setActive] = useState<string | null>(room.signature.id);
  const [looking, setLooking] = useState(false);
  const [ready, setReady] = useState<Record<string, boolean>>({});

  const frameRef = useRef<HTMLDivElement>(null);
  const lensRef = useRef<HTMLDivElement>(null);
  const pics = useRef<(HTMLDivElement | null)[]>([]);
  const engine = useRef<Engine | null>(null);

  // The chip's engine: it eases toward its target and names what it is over (refs and timers only).
  useEffect(() => {
    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    let index = 0;
    let at = signatureFocus(0);
    let target = at;
    let raf = 0;
    let named: string | null = rooms[0].signature.id;

    // The window is centred on the point, magnifying the image around it.
    const draw = () => {
      const lens = lensRef.current;
      const pic = pics.current[index];
      if (!lens || !pic) return;
      const w = pic.offsetWidth;
      const h = pic.offsetHeight;
      const lw = lens.offsetWidth;
      const lh = lens.offsetHeight;
      const px = (at[0] / 100) * w;
      const py = (at[1] / 100) * h;
      lens.style.transform = `translate3d(${pic.offsetLeft + px - lw / 2}px, ${pic.offsetTop + py - lh / 2}px, 0)`;
      lens.style.backgroundSize = `${w * MAG}px ${h * MAG}px`;
      lens.style.backgroundPosition = `${lw / 2 - px * MAG}px ${lh / 2 - py * MAG}px`;
      const m = materialAt(rooms[index], at);
      const id = m ? m.id : null;
      if (id !== named) {
        named = id;
        setActive(id);
      }
    };

    const step = () => {
      const k = reduce ? 1 : FOLLOW;
      at = [at[0] + (target[0] - at[0]) * k, at[1] + (target[1] - at[1]) * k];
      draw();
      const settled = Math.abs(target[0] - at[0]) < 0.02 && Math.abs(target[1] - at[1]) < 0.02;
      raf = settled ? 0 : requestAnimationFrame(step);
    };

    const aim = (p: Pt, jump = false) => {
      target = [Math.min(100, Math.max(0, p[0])), Math.min(100, Math.max(0, p[1]))];
      if (jump) at = target;
      if (!raf) raf = requestAnimationFrame(step);
    };

    engine.current = {
      aim,
      room: (i) => {
        index = i;
        aim(signatureFocus(i), true);
      },
      named: () => named,
    };
    const onResize = () => draw();
    window.addEventListener("resize", onResize);
    aim(signatureFocus(0), true);
    return () => {
      cancelAnimationFrame(raf);
      window.removeEventListener("resize", onResize);
      engine.current = null;
    };
  }, []);

  useEffect(() => {
    engine.current?.room(ri);
  }, [ri]);

  // Fetch the room's full-resolution copy for the chip (then the others, quietly).
  useEffect(() => {
    const order = [ri, ...rooms.map((_, i) => i).filter((i) => i !== ri)];
    let cancelled = false;
    const load = (i: number) =>
      new Promise<void>((res) => {
        const img = new Image();
        img.onload = img.onerror = () => {
          if (!cancelled && img.complete && img.naturalWidth) setReady((r) => ({ ...r, [rooms[i].key]: true }));
          res();
        };
        img.src = hd(rooms[i].key);
      });
    (async () => {
      for (const i of order) if (!cancelled) await load(i);
    })();
    return () => {
      cancelled = true;
    };
  }, [ri]);

  const toPoint = (e: { clientX: number; clientY: number }): Pt | null => {
    const pic = pics.current[ri];
    const frame = frameRef.current;
    if (!pic || !frame) return null;
    const box = frame.getBoundingClientRect();
    const x = ((e.clientX - box.left - pic.offsetLeft) / pic.offsetWidth) * 100;
    const y = ((e.clientY - box.top - pic.offsetTop) / pic.offsetHeight) * 100;
    return x < 0 || x > 100 || y < 0 || y > 100 ? null : [x, y];
  };

  const onMove = (e: ReactPointerEvent) => {
    if (e.pointerType !== "mouse" && e.pointerType !== "pen") return;
    const p = toPoint(e);
    setLooking(!!p);
    if (p) engine.current?.aim(p);
  };

  const onLeave = () => {
    setLooking(false);
    const named = engine.current?.named();
    const m = room.materials.find((x) => x.id === named) ?? room.materials.find((x) => x.id === room.signature.id)!;
    engine.current?.aim(m.focus);
  };

  // A tap (or a click) moves the chip to the point.
  const onTap = (e: ReactMouseEvent) => {
    const p = toPoint(e);
    if (p) engine.current?.aim(p);
  };

  const choose = (id: string) => {
    const m = room.materials.find((x) => x.id === id)!;
    engine.current?.aim(m.focus);
  };

  const current = room.materials.find((m) => m.id === active);

  return (
    <section className={styles.section} aria-labelledby="interiors-title">
      <div className={styles.head}>
        <ChapterLabel index={chapter.index} label={chapter.label} className={styles.chapter} />
        <h2 id="interiors-title" className={styles.title}>
          {chapter.title}
        </h2>
        <div className={styles.intro}>
          <p className={cx(styles.lead, "type-display-s")}>{chapter.lead}</p>
          <p className={cx(styles.body, "type-body")}>{chapter.body}</p>
        </div>
      </div>

      <div className={styles.stage}>
        <div className={styles.view}>
          <div
            ref={frameRef}
            className={styles.frame}
            data-looking={looking || undefined}
            onPointerMove={onMove}
            onPointerLeave={onLeave}
            onClick={onTap}
          >
            {rooms.map((r, i) => (
              <div
                key={r.key}
                ref={(el) => {
                  pics.current[i] = el;
                }}
                className={styles.picture}
                data-on={i === ri || undefined}
                style={{ "--ar": r.w / r.h } as CSSProperties}
                aria-hidden={i !== ri || undefined}
              >
                {/* eslint-disable-next-line @next/next/no-img-element -- lab demo: prepared web copies */}
                <img src={plate(r.key)} width={r.w} height={r.h} alt={r.alt} decoding="async" loading={i === 0 ? "eager" : "lazy"} />
                <span className={styles.veil} aria-hidden="true" />
              </div>
            ))}

            <div
              ref={lensRef}
              className={styles.lens}
              aria-hidden="true"
              style={{ backgroundImage: `url(${ready[room.key] ? hd(room.key) : plate(room.key)})` }}
            >
              <span className={styles.tag} data-empty={!current || undefined}>
                <span className={styles.tagName}>{current ? current.name : " "}</span>
                <span className={styles.tagMag}>×{MAG}</span>
              </span>
            </div>
          </div>

          <ul className={styles.rooms} aria-label="Rooms">
            {rooms.map((r, i) => (
              <li key={r.key}>
                <button type="button" className={styles.roomButton} aria-pressed={i === ri} onClick={() => setRi(i)}>
                  <span className={styles.thumb}>
                    {/* eslint-disable-next-line @next/next/no-img-element -- lab demo: prepared web copies */}
                    <img src={plate(r.key)} alt="" width={r.w} height={r.h} loading="lazy" decoding="async" />
                  </span>
                  <span className={cx(styles.roomKind, "type-label")}>{r.kind}</span>
                  <span className="sr-only">{r.title}</span>
                </button>
              </li>
            ))}
          </ul>
        </div>

        <div className={styles.side}>
          <p className={cx(styles.kind, "type-label")}>
            {room.kind}
            {room.visual && <span className={styles.visual}>Visualisation</span>}
          </p>
          <h3 className={styles.roomTitle}>{room.title}</h3>
          <p className={cx(styles.roomLine, "type-body")}>{room.line}</p>

          <p className={cx(styles.ledgerLabel, "type-label")}>In this room</p>
          <ul className={styles.ledger}>
            {room.materials.map((m) => (
              <li key={m.id}>
                <button
                  type="button"
                  className={styles.material}
                  aria-pressed={m.id === active}
                  onClick={() => choose(m.id)}
                  onPointerEnter={(e) => e.pointerType === "mouse" && choose(m.id)}
                  onFocus={() => choose(m.id)}
                >
                  <span
                    className={styles.swatch}
                    aria-hidden="true"
                    style={{
                      backgroundImage: `url(${plate(room.key)})`,
                      backgroundPosition: `${m.focus[0]}% ${m.focus[1]}%`,
                    }}
                  />
                  <span className={styles.materialName}>{m.name}</span>
                  <span className={cx(styles.materialNote, "type-small")}>{m.note}</span>
                </button>
              </li>
            ))}
          </ul>

          <p className={cx(styles.hint, "type-small")}>
            <span className={styles.hintFine}>Move across the room to look closer.</span>
            <span className={styles.hintTouch}>Tap the room to look closer.</span>
          </p>
          <ArrowLink href={chapter.link.href} className={styles.cta}>
            {chapter.link.label}
          </ArrowLink>
        </div>
      </div>
    </section>
  );
}
