/*
 * The house's pictures, fetched once and kept: the first two (the vase and the living room) by the
 * opening, while the logo fills, the rest behind it; or by the house itself when the opening did not play.
 */
import { withBase } from "@/lib/base-path";

import heads from "./residence-heads.json";

export type PictureId = "01" | "02" | "03" | "04";
/** A picture's parts: all it holds, laid side by side in full; the outlines, and what can be recoloured; the pure colour of that; what is where, for the pointer. */
type Part = "" | "-m" | "-d" | "-h";
export type ResidenceFile = `${PictureId}${Part}` | "house";

/** Whether the large set has been made (scripts/house/all.sh l). */
const LARGE_IS_THERE: boolean = true;

let chosen: "s" | "l" | null = null;
/** Two sizes: the large one where a large or dense screen shows the difference, and the machine can hold it. */
export function residenceSet(): "s" | "l" {
  if (!chosen) {
    const px = Math.max(window.innerWidth, (window.innerHeight * 16) / 9) * Math.min(window.devicePixelRatio || 1, 2);
    const memory = (navigator as Navigator & { deviceMemory?: number }).deviceMemory ?? 8;
    const phone = Math.min(screen.width, screen.height) < 700;
    chosen = LARGE_IS_THERE && px > 1750 && memory >= 8 && !phone ? "l" : "s";
  }
  return chosen;
}

/** What was packed (scripts/house/scene.py): each picture's sheet, its size, what lies where on it and what can change. */
export interface Head {
  size: [number, number];
  scale: number;
  /** On the sheet: x, y, width, height, and where the picture's own origin would lie. */
  parts: number[][];
  tints: Record<string, { id: number; ref: number[]; box: number[] }>;
  kb: Record<string, number>;
}
export const residenceHeads = () => (heads as unknown as Record<string, { kb: number; pics: Record<PictureId, Head> }>)[residenceSet()];

const weights = () => {
  const set = residenceHeads();
  const o: Partial<Record<ResidenceFile, number>> = { house: set.kb };
  for (const h of Object.values(set.pics)) Object.assign(o, h.kb);
  return o;
};
const first = () => (Object.keys(weights()) as ResidenceFile[]).filter((n) => n === "house" || n.startsWith("01") || n.startsWith("02"));

const kept = new Map<ResidenceFile, Promise<Blob>>();
const got = new Map<ResidenceFile, number>();
const listeners = new Set<() => void>();
const arrived = (name: ResidenceFile, share: number) => {
  got.set(name, share);
  listeners.forEach((tell) => tell());
};

async function read(name: ResidenceFile): Promise<Blob> {
  // Behind the letters and the first photograph, which the page needs sooner.
  const answer = await fetch(withBase(name === "house" ? `/images/residence/${residenceSet()}/house.bin` : `/images/residence/${residenceSet()}/${name}.webp`), { priority: "low" });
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
  return new Blob(parts, { type: name === "house" ? "application/octet-stream" : "image/webp" });
}

export function residencePicture(name: ResidenceFile): Promise<Blob> {
  let blob = kept.get(name);
  if (!blob) {
    blob = read(name);
    kept.set(name, blob);
    blob.catch(() => kept.delete(name)); // another try, when it is needed again
  }
  return blob;
}

/** The first two; `onShare` hears how much has arrived (0 … 1). Settles even if one never comes; the rest follow. */
export async function residencePictures(onShare?: (share: number) => void): Promise<void> {
  const w = weights();
  const names = first();
  const total = names.reduce((sum, n) => sum + (w[n] ?? 0), 0);
  const tell = () => onShare?.(names.reduce((sum, n) => sum + (w[n] ?? 0) * (got.get(n) ?? 0), 0) / total);
  listeners.add(tell);
  tell();
  await Promise.allSettled(names.map(residencePicture));
  listeners.delete(tell);
  void (async () => {
    for (const n of Object.keys(w) as ResidenceFile[]) await residencePicture(n).catch(() => undefined);
  })();
}
