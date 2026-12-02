"use client";

import { useCallback, useEffect, useRef, useState, type MouseEvent } from "react";

import { BrandLogo } from "@/components/brand/BrandLogo";
import { hero, navItems } from "@/content/site";
import { cx } from "@/lib/cx";

import styles from "./SiteHeader.module.css";

/*
 * PROVISIONAL HEADER — isolated for replacement when the final navigation
 * reference is supplied. Behaviour lives here; layout/visuals in the module CSS.
 * State that changes on scroll is written to data attributes, never React state.
 */
export function SiteHeader() {
  const headerRef = useRef<HTMLElement>(null);
  const dialogRef = useRef<HTMLDialogElement>(null);
  const buttonRef = useRef<HTMLButtonElement>(null);
  const [open, setOpen] = useState(false);

  useEffect(() => {
    const header = headerRef.current;
    if (!header) return;
    let lastY = window.scrollY;
    let frame = 0;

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
    };

    const onScroll = () => {
      if (!frame) frame = requestAnimationFrame(update);
    };

    update();
    window.addEventListener("scroll", onScroll, { passive: true });
    window.addEventListener("resize", onScroll);
    return () => {
      cancelAnimationFrame(frame);
      window.removeEventListener("scroll", onScroll);
      window.removeEventListener("resize", onScroll);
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
            <ul>
              {navItems.map((item) => (
                <li key={item.href}>
                  <a href={item.href} className={cx(styles.navLink, "type-nav")}>
                    {item.label}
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
              {navItems.map((item, i) => (
                <li key={item.href}>
                  <a href={item.href} className={styles.menuLink} onClick={(e) => onMenuLink(e, item.href)}>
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
