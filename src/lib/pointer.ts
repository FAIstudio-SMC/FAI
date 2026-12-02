/*
 * One shared pointer source for the custom cursor and the footer wordmark.
 * Listeners are notified on events; consumers read the mutable snapshot inside
 * their own frame callbacks. No React state is touched per pointer event.
 */

export type PointerKind = "move" | "leave" | "blur" | "hidden" | "scroll" | "down";

export interface PointerSnapshot {
  /** Client (viewport) coordinates of the last known position. */
  x: number;
  y: number;
  type: string;
  /** True once a real position has been received from a pointer event. */
  hasPosition: boolean;
  /** False after the pointer leaves the window, the window blurs or the tab hides. */
  inside: boolean;
  /** Element under the pointer at the last move (overlays use pointer-events: none). */
  target: Element | null;
  /** Increments on every movement, letting frame loops detect change cheaply. */
  version: number;
  time: number;
}

type Listener = (kind: PointerKind, event: Event | null) => void;

const state: PointerSnapshot = {
  x: 0,
  y: 0,
  type: "",
  hasPosition: false,
  inside: false,
  target: null,
  version: 0,
  time: 0,
};

const listeners = new Set<Listener>();
let attached = false;

function emit(kind: PointerKind, event: Event | null) {
  listeners.forEach((fn) => fn(kind, event));
}

function onMove(e: PointerEvent) {
  state.x = e.clientX;
  state.y = e.clientY;
  state.type = e.pointerType;
  state.hasPosition = true;
  state.inside = true;
  state.target = e.target instanceof Element ? e.target : null;
  state.version++;
  state.time = e.timeStamp;
  emit("move", e);
}

function onDown(e: PointerEvent) {
  state.type = e.pointerType;
  emit("down", e);
}

function onOut(e: PointerEvent) {
  // relatedTarget is null only when the pointer leaves the document entirely.
  if (e.relatedTarget === null) {
    state.inside = false;
    emit("leave", e);
  }
}

function onBlur() {
  state.inside = false;
  emit("blur", null);
}

function onVisibility() {
  if (document.visibilityState === "hidden") {
    state.inside = false;
    emit("hidden", null);
  }
}

function onScroll() {
  emit("scroll", null);
}

function attach() {
  if (attached || typeof window === "undefined") return;
  attached = true;
  window.addEventListener("pointermove", onMove, { passive: true });
  window.addEventListener("pointerdown", onDown, { passive: true });
  document.addEventListener("pointerout", onOut, { passive: true });
  window.addEventListener("blur", onBlur);
  document.addEventListener("visibilitychange", onVisibility);
  window.addEventListener("scroll", onScroll, { passive: true });
}

function detach() {
  if (!attached) return;
  attached = false;
  window.removeEventListener("pointermove", onMove);
  window.removeEventListener("pointerdown", onDown);
  document.removeEventListener("pointerout", onOut);
  window.removeEventListener("blur", onBlur);
  document.removeEventListener("visibilitychange", onVisibility);
  window.removeEventListener("scroll", onScroll);
}

export function subscribePointer(listener: Listener): () => void {
  listeners.add(listener);
  attach();
  return () => {
    listeners.delete(listener);
    if (listeners.size === 0) detach();
  };
}

export function getPointer(): Readonly<PointerSnapshot> {
  return state;
}
