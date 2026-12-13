"use client";

import { useCallback, useEffect, useRef, useState, type CSSProperties, type MouseEvent } from "react";

import { BrandLogo } from "@/components/brand/BrandLogo";
import { hero, navItems } from "@/content/site";
import { cx } from "@/lib/cx";

import styles from "./SiteHeader.module.css";

/*
 * The dimension string (2026-12-12). The chapters are laid out like a chain of
 * dimensions on a drawing: a faint construction line with a tick at every
 * chapter. As the visitor moves through the house it is inked in, up to where
 * they stand, and the chapter they are in is named in bronze.
 * Behaviour lives here; layout/visuals in the module CSS.
 * State that changes on scroll is written to the DOM directly, never React state.
 */

/** A chapter begins when its top passes this share of the screen. */
const PROBE = 0.35;

export function SiteHeader() {
  const headerRef = useRef<HTMLElement>(null);
  const listRef = useRef<HTMLUListElement>(null);
  const inkRef = useRef<HTMLSpanElement>(null);
  const penRef = useRef<HTMLSpanElement>(null);
  const phoneInkRef = useRef<HTMLSpanElement>(null);
  const dialogRef = useRef<HTMLDialogElement>(null);
  const buttonRef = useRef<HTMLButtonElement>(null);
  const [open, setOpen] = useState(false);

  useEffect(() => {
    const header = headerRef.current;
    const list = listRef.current;
    if (!header || !list) return;
    let lastY = window.scrollY;
    let frame = 0;

    // Where each chapter begins (in scroll positions), and where its bay sits on the string.
    const sections = navItems.map((item) => document.querySelector<HTMLElement>(item.href));
    let anchors: number[] = [];
    let end = 0;
    let bays: { left: number; width: number }[] = [];
    let stringWidth = 1;
    let current = -2;

    const measure = () => {
      const max = document.documentElement.scrollHeight - window.innerHeight;
      const probe = window.innerHeight * PROBE;
      anchors = sections.map((el) =>
        el ? Math.min(max, el.getBoundingClientRect().top + window.scrollY - probe) : Number.POSITIVE_INFINITY,
      );
      end = max;
      bays = Array.from(list.children, (li) => {
        const el = li as HTMLElement;
        return { left: el.offsetLeft, width: el.offsetWidth };
      });
      stringWidth = Math.max(1, list.offsetWidth);
    };

    const ink = (y: number) => {
      let i = -1;
      for (let k = 0; k < anchors.length; k++) if (y >= anchors[k]) i = k;
      let bay = 0;
      if (i >= 0) {
        const from = anchors[i];
        const to = Math.max(from, anchors[i + 1] ?? end);
        bay = to > from ? Math.min(1, Math.max(0, (y - from) / (to - from))) : 1;
      }
      // Desktop: ink up to the visitor's place within the chapter's bay.
      const b = bays[i];
      const head = b ? b.left + bay * b.width : 0;
      if (inkRef.current) inkRef.current.style.transform = `scaleX(${head / stringWidth})`;
      if (penRef.current) penRef.current.style.transform = `translateX(${head}px)`;
      // Phone: five equal bays along the bar's edge.
      if (phoneInkRef.current) phoneInkRef.current.style.transform = `scaleX(${i < 0 ? 0 : (i + bay) / navItems.length})`;
      header.dataset.inked = String(i >= 0);

      if (i !== current) {
        current = i;
        const href = i >= 0 ? navItems[i].href : null;
        document.querySelectorAll<HTMLAnchorElement>("[data-chapter-link]").forEach((a) => {
          if (a.getAttribute("href") === href) a.setAttribute("aria-current", "location");
          else a.removeAttribute("aria-current");
        });
      }
    };

    const update = () => {
      frame = 0;
      const y = window.scrollY;
      const dy = y - lastY;
      if (Math.abs(dy) > 6) {
        const past = y > window.innerHeight * 0.7;
        header.dataset.hidden = String(dy > 0 && past);
        lastY = y;
      }
      if (y < 8) header.dataset.hidden = "false";
      header.dataset.solid = String(y > 24);

      // Match the chapter beneath the header's centre line.
      const probe = header.offsetHeight / 2;
      let dark = false;
      document.querySelectorAll<HTMLElement>('main [data-tone="dark"], footer[data-tone="dark"]').forEach((el) => {
        const r = el.getBoundingClientRect();
        if (r.top <= probe && r.bottom >= probe) dark = true;
      });
      header.dataset.tone = dark ? "dark" : "light";
      ink(y);
    };

    const onScroll = () => {
      if (!frame) frame = requestAnimationFrame(update);
    };

    // Pinned chapters, late fonts and the intro all change the page's length or the labels' widths.
    const remeasure = () => {
      measure();
      onScroll();
    };
    const resized = new ResizeObserver(remeasure);
    resized.observe(document.body);
    resized.observe(list);
    document.fonts?.ready.then(remeasure);

    measure();
    update();
    window.addEventListener("scroll", onScroll, { passive: true });
    window.addEventListener("resize", remeasure);
    window.addEventListener("fai:intro-complete", remeasure);
    return () => {
      cancelAnimationFrame(frame);
      resized.disconnect();
      window.removeEventListener("scroll", onScroll);
      window.removeEventListener("resize", remeasure);
      window.removeEventListener("fai:intro-complete", remeasure);
    };
  }, []);

  const openMenu = useCallback(() => {
    const dialog = dialogRef.current;
    if (!dialog || dialog.open) return;
    dialog.showModal();
    setOpen(true);
  }, []);

  const closeMenu = useCallback(() => {
    dialogRef.current?.close();
  }, []);

  // Close the menu, then move to the section (the page is inert while open).
  const onMenuLink = useCallback((event: MouseEvent<HTMLAnchorElement>, href: string) => {
    event.preventDefault();
    dialogRef.current?.close();
    requestAnimationFrame(() => {
      const target = document.querySelector<HTMLElement>(href);
      if (!target) return;
      target.scrollIntoView({ block: "start" });
      history.replaceState(null, "", href);
      target.setAttribute("tabindex", "-1");
      target.focus({ preventScroll: true });
    });
  }, []);

  return (
    <>
      <a className="skip-link type-nav" href="#main">
        Skip to content
      </a>
      <header ref={headerRef} className={styles.header} data-intro-el="header">
        <div className={styles.bar}>
          <a href="#top" className={styles.brand} aria-label="FAI STUDIO — back to top">
            <BrandLogo label={null} className={styles.logo} />
          </a>

          <nav className={styles.nav} aria-label="Primary">
            <ul ref={listRef} className={styles.string}>
              {navItems.map((item, i) => (
                <li key={item.href} style={{ "--i": i } as CSSProperties}>
                  <a href={item.href} className={cx(styles.navLink, "type-nav")} data-chapter-link>
                    {item.label}
                  </a>
                </li>
              ))}
            </ul>
            {/* The construction line, the inked part and the pen; drawing only. */}
            <span className={styles.line} aria-hidden="true">
              <span ref={inkRef} className={styles.ink} />
            </span>
            <span ref={penRef} className={styles.pen} aria-hidden="true" />
          </nav>

          <span className={styles.phoneString} aria-hidden="true">
            <span ref={phoneInkRef} className={styles.ink} />
          </span>

          <button
            ref={buttonRef}
            type="button"
            className={cx(styles.menuButton, "type-nav")}
            aria-haspopup="dialog"
            aria-expanded={open}
            aria-controls="site-menu"
            onClick={openMenu}
          >
            Menu
          </button>
        </div>
      </header>

      <dialog
        ref={dialogRef}
        id="site-menu"
        className={styles.menu}
        aria-label="Site menu"
        onClose={() => setOpen(false)}
        onClick={(e) => {
          if (e.target === e.currentTarget) closeMenu();
        }}
      >
        <div className={styles.menuInner}>
          <div className={styles.menuBar}>
            <BrandLogo label="FAI STUDIO" className={styles.logo} />
            <button type="button" className={cx(styles.menuButton, styles.closeButton, "type-nav")} onClick={closeMenu}>
              Close
            </button>
          </div>
          <nav aria-label="Menu">
            <ul className={styles.menuList}>
              {navItems.map((item, i) => (
                <li key={item.href}>
                  <a href={item.href} className={styles.menuLink} data-chapter-link onClick={(e) => onMenuLink(e, item.href)}>
                    <span className={cx(styles.menuIndex, "type-label")}>{String(i + 1).padStart(2, "0")}</span>
                    <span className="type-display-m">{item.label}</span>
                  </a>
                </li>
              ))}
            </ul>
          </nav>
          <div className={styles.menuFoot}>
            {hero.descriptor.map((line) => (
              <p key={line} className="type-label">
                {line}
              </p>
            ))}
          </div>
        </div>
      </dialog>
    </>
  );
}
