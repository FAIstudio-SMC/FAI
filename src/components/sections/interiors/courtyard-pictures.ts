/*
 * The courtyard house's pictures, fetched once and kept: the marble and the living room by the opening,
 * while the logo fills, the rest behind it; or by the house itself when the opening did not play.
 */
import { withBase } from "@/lib/base-path";

import heads from "./courtyard-heads.json";

/** The marble, closer and close; the living room; turned to the doorway (and that view without its furniture); the threshold; the table (and that view without it). */
export type PictureId = "tx" | "st" | "m1" | "m2" | "m2p" | "mb" | "m3p" | "m3";
/** A photograph's parts: itself; what can be recoloured in it; the pure colour of that; what is where, for the pointer. */
type Part = "" | "-m" | "-d" | "-h";
export type CourtyardFile = `${PictureId}${Part}` | "m2-c" | "m3-c" | "walk";

/** What was packed (scripts/courtyard/pack.py). */
export interface Head {
  size: [number, number];
  tints: Record<string, { id: number; ref: number[]; box: number[] }>;
}
/** The nets: the photographs; the room turned to the doorway, empty, and each piece of its furniture; what is seen through the doorway and what is round it; the dining room behind its table, and the table. */
export type SheetId = "m1" | "m2" | "m2-left" | "m2-table" | "m2-chair" | "m2-sofa" | "m2i" | "mbi" | "mbo" | "m3b" | "m3t" | "m3" | "st" | "tx";
export const courtyard = heads as unknown as {
  kb: Record<string, number>;
  pics: Record<PictureId, Head>;
  walk: { n: number; t: number; draw: Record<SheetId, [number, number]> };
};

const names = Object.keys(courtyard.kb) as CourtyardFile[];
const first = names.filter((n) => n === "walk" || /^(tx|st|m1)(-|$)/.test(n));
const kept = new Map<CourtyardFile, Promise<Blob>>();
const got = new Map<CourtyardFile, number>();
const listeners = new Set<() => void>();
const arrived = (name: CourtyardFile, share: number) => {
  got.set(name, share);
  listeners.forEach((tell) => tell());
};

async function read(name: CourtyardFile): Promise<Blob> {
  // Behind the letters and the first photograph, which the page needs sooner.
  const answer = await fetch(withBase(`/images/courtyard/${name === "walk" ? "walk.bin" : `${name}.webp`}`), { priority: "low" });
  if (!answer.ok) throw new Error(`${name}: ${answer.status}`);
  const size = Number(answer.headers.get("content-length")) || (courtyard.kb[name] ?? 100) * 1024;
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

export function courtyardPicture(name: CourtyardFile): Promise<Blob> {
  let blob = kept.get(name);
  if (!blob) {
    blob = read(name);
    kept.set(name, blob);
    blob.catch(() => kept.delete(name)); // another try, when it is needed again
  }
  return blob;
}

/** The first ones; `onShare` hears how much has arrived (0 … 1). Settles even if one never comes; the rest follow. */
export async function courtyardPictures(onShare?: (share: number) => void): Promise<void> {
  const w = courtyard.kb;
  const total = first.reduce((sum, n) => sum + w[n], 0);
  const tell = () => onShare?.(first.reduce((sum, n) => sum + w[n] * (got.get(n) ?? 0), 0) / total);
  listeners.add(tell);
  tell();
  await Promise.allSettled(first.map(courtyardPicture));
  listeners.delete(tell);
  void (async () => {
    for (const n of names) await courtyardPicture(n).catch(() => undefined);
  })();
}
