"use client";

import { useCallback, useEffect, useRef, useState, type MouseEvent } from "react";

import { BrandLogo } from "@/components/brand/BrandLogo";
import { hero, navItems } from "@/content/site";
import { cx } from "@/lib/cx";

import styles from "./SiteHeader.module.css";

/*
 * Two voices (2026-12-17). The chapters are named in GT America capitals; pointed at, a name
 * turns over into Ivar, the studio's own hand. The chapter the visitor is in is named in gold,
 * underlined.
 * Behaviour lives here; layout/visuals in the module CSS.
 * State that changes on scroll is written to the DOM directly, never React state.
 */

/** A chapter begins when its top passes this share of the screen. */
const PROBE = 0.35;

export function SiteHeader() {
  const headerRef = useRef<HTMLElement>(null);
  const listRef = useRef<HTMLUListElement>(null);
  const dialogRef = useRef<HTMLDialogElement>(null);
  const buttonRef = useRef<HTMLButtonElement>(null);
  const [open, setOpen] = useState(false);

  useEffect(() => {
    const header = headerRef.current;
    const list = listRef.current;
    if (!header || !list) return;
    let lastY = window.scrollY;
    let frame = 0;

    // Where each chapter begins (in scroll positions); a chapter may begin before the place its link leads to.
    const sections = navItems.map((item) => document.querySelector<HTMLElement>("from" in item ? item.from : item.href));
    let anchors: number[] = [];
    let current = -2;

    const measure = () => {
      const max = document.documentElement.scrollHeight - window.innerHeight;
      const probe = window.innerHeight * PROBE;
      anchors = sections.map((el) =>
        el ? Math.min(max, el.getBoundingClientRect().top + window.scrollY - probe) : Number.POSITIVE_INFINITY,
      );
    };

    // The chapter the visitor is in: named in gold, underlined (aria-current).
    const mark = (y: number) => {
      let i = -1;
      for (let k = 0; k < anchors.length; k++) if (y >= anchors[k]) i = k;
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
      mark(y);
    };

    const onScroll = () => {
      if (!frame) frame = requestAnimationFrame(update);
    };

    // Pinned chapters, late fonts and the intro all change the page's length.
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
            <ul ref={listRef} className={styles.list}>
              {navItems.map((item) => (
                <li key={item.href}>
                  <a href={item.href} className={cx(styles.navLink, "type-nav")} data-chapter-link>
                    {/* The name in both voices, one over the other; the Ivar one is for the eye only. */}
                    <span className={styles.voices}>
                      <span className={styles.sans}>{item.label}</span>
                      <span className={styles.serif} aria-hidden="true">
                        {item.label}
                      </span>
                    </span>
                  </a>
                </li>
              ))}
            </ul>
          </nav>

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
              {navItems.map((item) => (
                <li key={item.href}>
                  <a href={item.href} className={styles.menuLink} data-chapter-link onClick={(e) => onMenuLink(e, item.href)}>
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
