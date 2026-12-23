/*
 * The two rooms' pictures, fetched once and kept: by the opening, while the logo fills, or by the rooms
 * themselves when the opening did not play.
 */
import { withBase } from "@/lib/base-path";

/** About how heavy each one is (KB): its share of the wait. */
const WEIGHT = { living: 394, "living-a": 23, "living-b": 16, "living-c": 25, dining: 234, "dining-a": 21, "dining-c": 72 } as const;
export type RoomPicture = keyof typeof WEIGHT;

const names = Object.keys(WEIGHT) as RoomPicture[];
const total = names.reduce((sum, n) => sum + WEIGHT[n], 0);
const kept = new Map<RoomPicture, Promise<Blob>>();
const got = new Map<RoomPicture, number>();
const listeners = new Set<() => void>();

const arrived = (name: RoomPicture, share: number) => {
  got.set(name, share);
  listeners.forEach((tell) => tell());
};

async function read(name: RoomPicture): Promise<Blob> {
  // Behind the letters and the first photograph, which the page needs sooner.
  const answer = await fetch(withBase(`/images/rooms/${name}.webp`), { priority: "low" });
  if (!answer.ok) throw new Error(`${name}: ${answer.status}`);
  const size = Number(answer.headers.get("content-length")) || WEIGHT[name] * 1024;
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
  return new Blob(parts, { type: "image/webp" });
}

export function roomPicture(name: RoomPicture): Promise<Blob> {
  let blob = kept.get(name);
  if (!blob) {
    blob = read(name);
    kept.set(name, blob);
    blob.catch(() => kept.delete(name)); // another try, when it is needed again
  }
  return blob;
}

/** All of them; `onShare` hears how much has arrived (0 … 1). Settles even if one never comes. */
export async function roomPictures(onShare?: (share: number) => void): Promise<void> {
  const tell = () => onShare?.(names.reduce((sum, n) => sum + WEIGHT[n] * (got.get(n) ?? 0), 0) / total);
  listeners.add(tell);
  tell();
  await Promise.allSettled(names.map(roomPicture));
  listeners.delete(tell);
}
