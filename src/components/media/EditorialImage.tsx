import Image from "next/image";
import type { CSSProperties, ReactNode } from "react";

import type { Photo } from "@/content/photos";
import { cx } from "@/lib/cx";

import styles from "./EditorialImage.module.css";

export type RevealFrom = "bottom" | "top" | "left" | "right";

interface EditorialImageProps {
  photo: Photo;
  /** Responsive `sizes` hint matching the layout width at each breakpoint. */
  sizes: string;
  /** CSS aspect-ratio of the crop, e.g. "4 / 5". */
  ratio: string;
  className?: string;
  /** Extra class on the cropping frame (e.g. a layout-driven height). */
  frameClassName?: string;
  caption?: ReactNode;
  captionClassName?: string;
  /** Rectangular mask reveal on scroll, opening from the given edge. */
  reveal?: RevealFrom | false;
  /** Low-amplitude parallax of the photograph inside its frame (percent). */
  innerParallax?: number;
  /** Independent drift of the whole figure while scrolling (fraction of viewport). */
  drift?: number;
  /** Critical above-the-fold image: fetched with high priority. */
  priority?: boolean;
  focus?: string;
  /** Marks the element for the opening choreography. */
  introEl?: string;
}

export function EditorialImage({
  photo,
  sizes,
  ratio,
  className,
  frameClassName,
  caption,
  captionClassName,
  reveal = "bottom",
  innerParallax = 0,
  drift,
  priority = false,
  focus,
  introEl,
}: EditorialImageProps) {
  const style = {
    "--ratio": ratio,
    "--tone": photo.tone,
    "--focus": focus ?? photo.focus ?? "50% 50%",
    "--overscan": `${innerParallax}%`,
  } as CSSProperties;

  return (
    <figure
      className={cx(styles.figure, className)}
      style={style}
      data-drift={drift ?? undefined}
      data-intro-el={introEl}
    >
      <div
        className={cx(styles.frame, frameClassName)}
        data-reveal={reveal ? "image" : undefined}
        data-reveal-from={reveal || undefined}
      >
        <div className={styles.inner} data-parallax-inner={innerParallax || undefined}>
          <Image
            src={photo.src}
            alt={photo.alt}
            fill
            sizes={sizes}
            quality={80}
            className={styles.img}
            {...(priority ? { preload: true } : {})}
          />
        </div>
      </div>
      {caption ? <figcaption className={cx(styles.caption, "type-caption", captionClassName)}>{caption}</figcaption> : null}
    </figure>
  );
}
