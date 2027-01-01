import { isServer } from "@solidjs/web";
import { createSignal, isHydrating, onCleanup, onSettled } from "solid-js";

/** Whether the calling component may draw what only the browser knows: the window's width, the screen's colors, what
    this browser keeps. The server knows none of it, so a component that takes up what the server drew draws the same
    until it has, and then turns once; one the browser draws itself has it from the start. False on the server. */
export function createLive(): () => boolean {
  const [live, setLive] = createSignal(!isServer && !isHydrating());
  onSettled(() => {
    setLive(true);
  });
  return live;
}

/** Whether the window answers a media query, followed while the calling component is mounted: no until the page is
    live, since the server that drew it knows no window. */
export function createMedia(query: string, live: () => boolean) {
  const media = isServer ? null : matchMedia(query);
  const [matches, setMatches] = createSignal(!!media?.matches);
  const follow = (event: MediaQueryListEvent) => setMatches(event.matches);
  media?.addEventListener("change", follow);
  onCleanup(() => media?.removeEventListener("change", follow));
  return () => live() && matches();
}

/* asked for, then laid out on its paper: the browser tells both, and draws no frame of its own between them */
const [print, setPrint] = createSignal<"asked" | "laid" | null>(null);
if (typeof matchMedia === "function") {
  addEventListener("beforeprint", () => setPrint("asked"));
  addEventListener("afterprint", () => setPrint(null));
  matchMedia("print").addEventListener("change", e => setPrint(e.matches ? "laid" : null));
}
/** The page is being printed. A printer waits for nobody's turn: what comes in one is there at once while this is so. */
export const printing = (): boolean => print() !== null;
/** And stands on its paper, whose width no observer tells in time. */
export const onPaper = (): boolean => print() === "laid";
