import type { ReactNode } from "react";

import { cx } from "@/lib/cx";

import styles from "./ArrowLink.module.css";

interface ArrowLinkProps {
  href: string;
  children: ReactNode;
  className?: string;
  direction?: "right" | "up";
}

/** Understated text link with a fine drawn arrow; underline extends on hover/focus. */
export function ArrowLink({ href, children, className, direction = "right" }: ArrowLinkProps) {
  return (
    <a href={href} className={cx(styles.link, "type-nav", className)}>
      <span className={styles.label}>{children}</span>
      <Arrow direction={direction} />
    </a>
  );
}

export function Arrow({ direction = "right", className }: { direction?: "right" | "up"; className?: string }) {
  return (
    <svg
      className={cx(styles.arrow, direction === "up" && styles.up, className)}
      viewBox="0 0 22 10"
      width="22"
      height="10"
      aria-hidden="true"
      focusable="false"
    >
      <path d="M0 5h20.5M16.5 1l4 4-4 4" fill="none" stroke="currentColor" strokeWidth="1" />
    </svg>
  );
}
