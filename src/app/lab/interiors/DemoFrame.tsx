import type { ReactNode } from "react";

import { SmoothScroll } from "@/components/motion/SmoothScroll";
import { cx } from "@/lib/cx";

import { demos } from "./interiors-content";
import styles from "./demo.module.css";

/* A section demo in the page's own setting: Architecture's espresso ending above, the furniture chapter below. */
export function DemoFrame({ current, children }: { current: (typeof demos)[number]["slug"]; children: ReactNode }) {
  const demo = demos.find((d) => d.slug === current)!;
  return (
    <>
      <main id="main" tabIndex={-1}>
        <div className={styles.before}>
          <p className="type-label">Interiors · section demo {demo.letter}</p>
          <p className={cx(styles.beforeName, "type-display-s")}>{demo.name}</p>
          <p className="type-small">Architecture ends above. Scroll.</p>
        </div>
        {children}
        <div className={styles.after}>
          <p className="type-label">Objects to keep follows</p>
        </div>
      </main>
      <SmoothScroll enabledByDefault />
    </>
  );
}
