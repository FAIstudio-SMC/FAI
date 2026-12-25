/*
 * The looks a visitor keeps: a room in their colours, with a small picture of it. Each belongs to the room it was
 * made in. They stay in the browser for as long as its tab is open (also when the page is loaded again), and are
 * sent nowhere: no account, nothing to fill in.
 */
import { colours, things } from "@/content/courtyard";
import type { ColourId, Palette, Room, Shade } from "@/content/courtyard";

export interface Look {
  id: string;
  room: Room;
  /** What stands in the room, and nothing else. */
  palette: Partial<Palette>;
  /** The colour the room's line says. */
  said: ColourId;
  /** Made later where it could not be made (or stored) at once. */
  picture?: string;
}

const KEY = "fai:looks";
const NONE: readonly Look[] = [];

const isColour = (c: unknown): c is ColourId => colours.some((x) => x.id === c);
const isShade = (c: unknown): c is Shade => c === "found" || isColour(c);
const inRoom = (room: Room) => things.filter((t) => t.room === room).map((t) => t.id);

/** A room's part of the house. */
export const partOf = (room: Room, p: Palette): Partial<Palette> => Object.fromEntries(inRoom(room).map((t) => [t, p[t]]));

/** What was stored, as far as it is still a look of a room here. */
function reread(v: unknown): Look | null {
  const { id, room, palette, said, picture } = (v ?? {}) as Record<string, unknown>;
  if (typeof id !== "string" || (room !== "living" && room !== "dining") || !isColour(said) || typeof palette !== "object" || !palette) return null;
  const p = palette as Palette;
  if (!inRoom(room).every((t) => isShade(p[t]))) return null;
  return { id, room, palette: partOf(room, p), said, ...(typeof picture === "string" && picture.startsWith("data:image/jpeg;base64,") && { picture }) };
}

let looks: readonly Look[] | null = null;
const listeners = new Set<() => void>();

const write = (v: readonly Look[]) => {
  try {
    sessionStorage.setItem(KEY, JSON.stringify(v));
    return true;
  } catch {
    return false; // full, or refused
  }
};
/** Written when the heart has had its moment, or at once if the page is left before. */
let waits = 0;
const store = () => {
  if (!waits || !looks) return;
  window.clearTimeout(waits);
  waits = 0;
  // Where there is no room for the pictures the colours alone are stored: the pictures can be made again.
  if (!write(looks)) write(looks.map((l) => ({ ...l, picture: undefined })));
};
if (typeof window !== "undefined") window.addEventListener("pagehide", store);

/** Newest first. */
export const kept = {
  subscribe(f: () => void) {
    listeners.add(f);
    return () => void listeners.delete(f);
  },
  get(): readonly Look[] {
    if (looks) return looks;
    try {
      const v: unknown = JSON.parse(sessionStorage.getItem(KEY) ?? "[]");
      looks = Array.isArray(v) ? v.map(reread).filter((l): l is Look => l !== null) : NONE;
    } catch {
      looks = NONE;
    }
    return looks;
  },
  none: () => NONE,
  set(next: readonly Look[]) {
    looks = next;
    window.clearTimeout(waits);
    waits = window.setTimeout(store, 1200);
    listeners.forEach((f) => f());
  },
};

/** The look's room is in the look's colours. */
export const worn = (look: Look, p: Palette) => inRoom(look.room).every((t) => look.palette[t] === p[t]);

/** A look is called by the colour its room is said to be in. */
export const nameOf = ({ said }: Look) => said[0].toUpperCase() + said.slice(1);
