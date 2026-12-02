import type { CSSProperties } from "react";

import logo from "@/assets/brand/fai-studio-logo-640.png";
import { cx } from "@/lib/cx";

import styles from "./BrandLogo.module.css";

interface BrandLogoProps {
  className?: string;
  /** Accessible name. Pass `null` when a parent element already names the link. */
  label?: string | null;
}

/**
 * The owner-supplied stacked FAI STUDIO® artwork, used as an alpha mask so it
 * can take any theme colour via `color`. The artwork itself is never redrawn,
 * stretched or rearranged; its intrinsic aspect ratio is always preserved.
 */
export function BrandLogo({ className, label = "FAI STUDIO" }: BrandLogoProps) {
  const style = {
    "--logo-src": `url("${logo.src}")`,
    aspectRatio: `${logo.width} / ${logo.height}`,
  } as CSSProperties;

  return (
    <span
      className={cx(styles.logo, className)}
      style={style}
      {...(label ? { role: "img", "aria-label": label } : { "aria-hidden": true })}
    />
  );
}

export const logoAsset = logo;
