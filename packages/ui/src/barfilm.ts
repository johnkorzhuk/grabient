import type { Triple } from "@grabient/engine/color.ts";

/* A tween of the wordmark's bar as one picture: the bar's colors across, time down, a row to a moment. Moved up behind
   a window the bar's size it plays the tween, and the browser's compositor moves it alone: no script, style or paint of
   the page runs for its frames, where a tween written stop by stop takes the page's thread for every one. */
export interface Film {
  /** how long it plays, in seconds */
  seconds: number;
  /** the bar at `u` of the way, 0 to 1, as sRGB from 0 to 1 */
  at: (u: number) => readonly Triple[];
}

/** The film's rows: between two of them the compositor blends, so a tween needs few. */
const ROWS = 36;

/** Plays a film in `box`, a window laid over the bar. The picture holds its last row until it is taken away. */
export function playFilm(box: HTMLElement, film: Film): void {
  const rows = Array.from({ length: ROWS }, (_, i) => film.at(i / (ROWS - 1)));
  const n = rows[0].length;
  const strip = document.createElement("canvas");
  strip.width = n;
  strip.height = ROWS;
  const ink = strip.getContext("2d");
  if (!ink) return;
  const pixels = ink.createImageData(n, ROWS);
  let at = 0;
  for (const row of rows)
    for (const [r, g, b] of row) {
      pixels.data[at++] = Math.round(r * 255);
      pixels.data[at++] = Math.round(g * 255);
      pixels.data[at++] = Math.round(b * 255);
      pixels.data[at++] = 255;
    }
  ink.putImageData(pixels, 0, 0);
  /* a pixel's color stands at its middle, and the bar's first and last stops at its ends: half a pixel over each */
  strip.style.width = `${(n / (n - 1)) * 100}%`;
  strip.style.left = `${(-0.5 / (n - 1)) * 100}%`;
  strip.style.height = `${ROWS * 100}%`;
  box.replaceChildren(strip);
  strip.animate(
    [{ transform: "translateY(0)" }, { transform: `translateY(${((1 - ROWS) / ROWS) * 100}%)` }],
    { duration: film.seconds * 1000, fill: "forwards" }
  );
}

/* What else wears the bar's colors and may be lit while a film plays: each says whether it is. */
const wearers = new Set<() => boolean>();
/** Has the bar's stops stepped along a film while `lit` says so, until the returned function is called. */
export function wearBar(lit: () => boolean): () => void {
  wearers.add(lit);
  return () => wearers.delete(lit);
}
/** Whether anything lit wears the bar now. */
export const barWatched = (): boolean => [...wearers].some(lit => lit());
