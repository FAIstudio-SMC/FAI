import type { Metadata } from "next";
import Link from "next/link";

import { demos } from "./interiors-content";
import styles from "./demo.module.css";

export const metadata: Metadata = {
  title: "Interiors — section demos · FAI STUDIO",
  robots: { index: false, follow: false },
};

const lines: Record<(typeof demos)[number]["slug"], string> = {
  "in-hand": "Look into a room with a sample chip: the surface beneath it, magnified and named.",
  "room-to-hand": "The scroll carries you from the whole room to the material it is remembered by.",
  margins: "Monograph spreads: each room with two details, crop marks showing where they were taken.",
};

export default function InteriorsDemos() {
  return (
    <main id="main" className={styles.index}>
      <p className="type-label">Interiors · section demos</p>
      <ul className={styles.indexList}>
        {demos.map((d) => (
          <li key={d.slug}>
            <Link href={`/lab/interiors/${d.slug}`} className={styles.indexLink}>
              <span className="type-label">{d.letter}</span>
              <span className={styles.indexName}>{d.name}</span>
              <span className="type-body">{lines[d.slug]}</span>
            </Link>
          </li>
        ))}
      </ul>
    </main>
  );
}
