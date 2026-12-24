/*
 * The house's pictures, fetched once and kept: the first two (the chair and the living room) by the
 * opening, while the logo fills, the rest behind it; or by the house itself when the opening did not play.
 */
import { withBase } from "@/lib/base-path";

import heads from "./loft-heads.json";

export type PictureId = "01" | "02" | "03" | "04" | "05";
/** A picture's parts: itself, its dye, what is what; behind each thing, and the empty room, with what is what there; its layers, three to a sheet; the photograph's own ground round every outline. */
type Part = "" | "-d" | "-t" | "-k" | "-u" | "-r" | "-v" | "-m" | "-n" | "-o" | "-e";
export type LoftFile = `${PictureId}${Part}` | "walk";

/** Whether the large set has been made (scripts/loft/all.sh l). */
const LARGE_IS_THERE: boolean = true;

let chosen: "s" | "l" | null = null;
/** Two sizes: the large one where a large or dense screen shows the difference, and the machine can hold it. */
export function loftSet(): "s" | "l" {
  if (!chosen) {
    const px = Math.max(window.innerWidth, (window.innerHeight * 16) / 9) * Math.min(window.devicePixelRatio || 1, 2);
    const memory = (navigator as Navigator & { deviceMemory?: number }).deviceMemory ?? 8;
    const phone = Math.min(screen.width, screen.height) < 700;
    chosen = LARGE_IS_THERE && px > 1750 && memory >= 8 && !phone ? "l" : "s";
  }
  return chosen;
}

const weights = () => {
  const o: Partial<Record<LoftFile, number>> = { walk: 160 };
  for (const h of Object.values(heads[loftSet()])) Object.assign(o, h.kb);
  return o;
};
const first = () => (Object.keys(weights()) as LoftFile[]).filter((n) => n === "walk" || n.startsWith("01") || n.startsWith("02"));

const kept = new Map<LoftFile, Promise<Blob>>();
const got = new Map<LoftFile, number>();
const listeners = new Set<() => void>();
const arrived = (name: LoftFile, share: number) => {
  got.set(name, share);
  listeners.forEach((tell) => tell());
};

async function read(name: LoftFile): Promise<Blob> {
  // Behind the letters and the first photograph, which the page needs sooner.
  const answer = await fetch(withBase(name === "walk" ? "/images/loft/walk.bin" : `/images/loft/${loftSet()}/${name}.webp`), { priority: "low" });
  if (!answer.ok) throw new Error(`${name}: ${answer.status}`);
  const size = Number(answer.headers.get("content-length")) || (weights()[name] ?? 100) * 1024;
  if (!answer.body) return answer.blob();
  const reader = answer.body.getReader();
  const parts: Uint8Array<ArrayBuffer>[] = [];
  let bytes = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    parts.push(value);
    bytes += value.length;
    arrived(name, Math.min(1, bytes / size));
  }
  arrived(name, 1);
  return new Blob(parts, { type: name === "walk" ? "application/octet-stream" : "image/webp" });
}

export function loftPicture(name: LoftFile): Promise<Blob> {
  let blob = kept.get(name);
  if (!blob) {
    blob = read(name);
    kept.set(name, blob);
    blob.catch(() => kept.delete(name)); // another try, when it is needed again
  }
  return blob;
}

/** The first two; `onShare` hears how much has arrived (0 … 1). Settles even if one never comes; the rest follow. */
export async function loftPictures(onShare?: (share: number) => void): Promise<void> {
  const w = weights();
  const names = first();
  const total = names.reduce((sum, n) => sum + (w[n] ?? 0), 0);
  const tell = () => onShare?.(names.reduce((sum, n) => sum + (w[n] ?? 0) * (got.get(n) ?? 0), 0) / total);
  listeners.add(tell);
  tell();
  await Promise.allSettled(names.map(loftPicture));
  listeners.delete(tell);
  void (async () => {
    for (const n of Object.keys(w) as LoftFile[]) await loftPicture(n).catch(() => undefined);
  })();
}
