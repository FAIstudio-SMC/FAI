import { EditorialImage } from "@/components/media/EditorialImage";
import { hero } from "@/content/site";
import { photos } from "@/content/photos";

import { Masthead } from "./Masthead";
import styles from "./HeroCover.module.css";

/**
 * The editorial cover and its staggered gallery are ONE continuous canvas:
 * the brand masthead overlaps the top of a single central portrait, which runs
 * past the fold; independent crops enter only as the visitor scrolls.
 */
export function HeroCover() {
  return (
    <section className={styles.cover} data-cover aria-labelledby="masthead">
      <div className={styles.descriptor} data-intro-el="fade">
        {hero.descriptor.map((line) => (
          <p key={line} className="type-label">
            {line}
          </p>
        ))}
      </div>

      <Masthead />

      <div className={styles.canvas}>
        <span className={styles.year} data-intro-el="fade">©2016</span>
        {/* Art-directed crop: anchored to the bottom so the plaster wall, not the
            ceiling beams, sits behind the glyphs; overscan never reveals the beams. */}
        <EditorialImage
          photo={photos.heroMain}
          className={styles.central}
          frameClassName={styles.centralFrame}
          ratio="1 / 1.24"
          sizes="(max-aspect-ratio: 1/1) 76vw, 36vw"
          priority
          reveal={false}
          innerParallax={4}
          focus="50% 100%"
          introEl="hero-photo"
        />
        <EditorialImage
          photo={photos.heroLeft}
          className={styles.left}
          ratio="0.68"
          sizes="(max-aspect-ratio: 1/1) 46vw, 22vw"
          reveal="bottom"
          innerParallax={7}
          drift={0.15}
        />
        <EditorialImage
          photo={photos.heroRight}
          className={styles.right}
          ratio="0.78"
          sizes="(max-aspect-ratio: 1/1) 48vw, 21vw"
          reveal="bottom"
          innerParallax={6}
          drift={0.07}
        />
        <EditorialImage
          photo={photos.heroDetail}
          className={styles.detail}
          ratio="0.667"
          sizes="(max-aspect-ratio: 1/1) 34vw, 15vw"
          reveal="bottom"
          innerParallax={6}
          drift={0.24}
        />
      </div>
    </section>
  );
}

