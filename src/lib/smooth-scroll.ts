import type Lenis from "lenis";

/*
 * The page's Lenis instance while smooth scrolling is on (SmoothScroll registers it), so a
 * section that steers the scroll (a settle, a jump) can do it through Lenis rather than
 * against it. Null with native scrolling (touch, reduced motion, ?smooth=0).
 */
let current: Lenis | null = null;
const watchers = new Set<(lenis: Lenis | null) => void>();

export function setSmoothScroll(lenis: Lenis | null) {
  current = lenis;
  watchers.forEach((watch) => watch(lenis));
}

/**
 * Calls `watch` with the instance now and whenever it changes (a section may be set up before
 * Lenis starts: layout effects run first). Returns the unsubscribe.
 */
export function watchSmoothScroll(watch: (lenis: Lenis | null) => void) {
  watchers.add(watch);
  watch(current);
  return () => {
    watchers.delete(watch);
  };
}

export function getSmoothScroll() {
  return current;
}
