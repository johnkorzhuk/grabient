/* What a palette's colors are, wherever they are listed: under a collection's cards, on its sheet, in its Markdown and
   its JSON, and on the cards an agent reads. A view of bands shows its bands, so those are its colors, and a reader who
   takes one takes a color they see; past `most`, a fan of bands too fine to list, the band nearest each of the
   palette's own colors. A blend shows no color of its own but the ones it runs between, the palette's keyframes.
   Until 28 Dec 2026 a page listed the keyframes of every view: one palette of bands in seven listed colors its card
   never showed and left out bands it did. */
import { type Stop, sampleStops } from "./curve.ts";
import { K_MAX, type Palette } from "./palette.ts";
import { isSwatchStyle, type View } from "./view.ts";

/** The most bands a page lists one by one: as many as a palette has colors of its own at most, so no list of them is
    longer than a palette's can be. */
export const LISTED_MAX = K_MAX;

/** A palette's colors in a view as its picture shows them, in order, each as often as it is drawn. */
export function listedStops(
  P: Palette,
  view: Pick<View, "style" | "steps">,
  most = LISTED_MAX
): Stop[] {
  const own = P.anchors.length;
  const stops = sampleStops(P, isSwatchStyle(view.style) ? Math.max(view.steps, own) : own);
  return stops.length > most
    ? Array.from({ length: own }, (_, i) => stops[Math.round((i * (stops.length - 1)) / (own - 1))])
    : stops;
}

/** The same as #rrggbb, a color held over neighbors said once: a picture shows them as one. */
export const listedColors = (P: Palette, view: Pick<View, "style" | "steps">): string[] =>
  listedStops(P, view)
    .map(stop => stop.hex)
    .filter((hex, i, all) => hex !== all[i - 1]);
