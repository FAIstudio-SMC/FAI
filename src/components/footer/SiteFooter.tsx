import { Arrow } from "@/components/ui/ArrowLink";
import { footer } from "@/content/site";
import { cx } from "@/lib/cx";

import { FooterWordmark } from "./FooterWordmark";
import styles from "./SiteFooter.module.css";

/** Zeggo-derived composition in the FAI palette, closing on the living wordmark. */
export function SiteFooter() {
  return (
    <footer id="contact" className={styles.footer} data-tone="dark" aria-labelledby="footer-title">
      <div className={cx("page-grid", styles.top)}>
        <div className={styles.cta}>
          <h2 id="footer-title" className={cx(styles.ctaTitle, "type-display-m")}>
            {footer.cta}
          </h2>
          <p className={cx(styles.ctaIntro, "type-lead")}>{footer.intro}</p>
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

      <FooterWordmark />
    </footer>
  );
}
