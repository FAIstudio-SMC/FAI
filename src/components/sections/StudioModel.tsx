import Image from "next/image";

import { withBase } from "@/lib/base-path";

import styles from "./StudioStatement.module.css";

export function StudioModel() {
  return (
    <div className={styles.plates} role="img"
      aria-label="Low-angle architectural study of a three-bay graphite tower over a stepped limestone podium with two courtyard trees.">
      <svg width="0" height="0" className={styles.inkMask} aria-hidden="true">
        <defs>
          <clipPath id="studio-ink-reveal" clipPathUnits="objectBoundingBox">
            <path data-ink-edge d="M0 0H1V1H0Z" clipRule="evenodd" />
          </clipPath>
        </defs>
      </svg>
      <Image src={withBase("/images/studio-tower/drawing.webp")} alt="" width={2048} height={2304}
        sizes="(max-width: 680px) 100vw, 52vw" unoptimized />
      <div className={styles.inkPlate} data-ink-front>
        <i className={styles.sun} aria-hidden="true" />
        <Image src={withBase("/images/studio-tower/tower.webp")} alt="" width={2048} height={2304}
          sizes="(max-width: 680px) 100vw, 52vw" unoptimized />
      </div>
    </div>
  );
}



