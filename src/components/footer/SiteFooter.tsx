import { Arrow } from "@/components/ui/ArrowLink";
import { footer, hero } from "@/content/site";
import { cx } from "@/lib/cx";

import { FooterCurtain } from "./FooterCurtain";
import { FooterWordmark } from "./FooterWordmark";
import styles from "./SiteFooter.module.css";

/**
 * Zeggo-derived composition in the FAI palette, one screen tall, closing on the wordmark in the brand gold.
 * closing="signature" (the homepage, with its contact chapter, 2026-12-22): when a contact chapter stands
 * just above, the footer signs off with the studio's own line from the hero instead of a second invitation.
 */
export function SiteFooter({ closing = "invitation" }: { closing?: "invitation" | "signature" }) {
  return (
    <footer id="contact" className={cx(styles.footer, "chapter-dark")} data-tone="dark" aria-labelledby="footer-title">
      {/* Static walnut plate: the footer is uncovered from behind the page (FooterCurtain), not widened. */}
      <span className="chapter-plate" aria-hidden="true" />
      <FooterCurtain className={styles.inner}>
        <div className={cx("page-grid", styles.top)}>
          <div className={styles.cta}>
            <h2 id="footer-title" className={cx(styles.ctaTitle, "type-display-l")}>
              {closing === "signature" ? hero.descriptor[1] : footer.cta}
            </h2>
            <p className={cx(styles.ctaIntro, "type-lead")}>{closing === "signature" ? hero.descriptor[0] : footer.intro}</p>
          </div>

          <nav className={styles.colIndex} aria-label="Footer">
            <h3 className={cx(styles.colTitle, "type-label")}>Index</h3>
            <ul className={styles.links}>
              {footer.index.map((item) => (
                <li key={item.href}>
                  <a href={item.href} className={styles.link}>
                    {item.label}
                  </a>
                </li>
              ))}
            </ul>
          </nav>

          <div className={styles.colContact}>
            <h3 className={cx(styles.colTitle, "type-label")}>Contact</h3>
            <dl className={styles.details}>
              {footer.contact.map((item) => (
                <div key={item.label} className={styles.detail}>
                  <dt className="type-label">{item.label}</dt>
                  <dd>
                    {item.value}
                    {item.placeholder ? <span className="placeholder-tag">Placeholder</span> : null}
                  </dd>
                </div>
              ))}
            </dl>
            <h3 className={cx(styles.colTitle, styles.follow, "type-label")}>Follow</h3>
            <ul className={styles.links}>
              {footer.social.map((item) => (
                <li key={item.label} className={styles.muted}>
                  {item.label}
                  {item.placeholder ? <span className="placeholder-tag">Placeholder</span> : null}
                </li>
              ))}
            </ul>
          </div>
        </div>

        <div className={cx("page-grid", styles.legal)}>
          <p className={cx(styles.copyright, "type-small")}>{footer.legal.copyright}</p>
          <p className={cx(styles.privacy, "type-small")}>
            {footer.legal.privacy}
            <span className="placeholder-tag">Placeholder</span>
          </p>
          <p className={cx(styles.imagery, "type-small")}>{footer.legal.imagery}</p>
          <a href="#top" className={cx(styles.top_link, "type-small")}>
            Back to top
            <Arrow direction="up" className={styles.topArrow} />
          </a>
        </div>

        <FooterWordmark living />
      </FooterCurtain>
    </footer>
  );
}
