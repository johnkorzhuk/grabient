import { cssLine } from "@grabient/engine/css.ts";
import { sampleStops } from "@grabient/engine/curve.ts";
import { listedStops } from "@grabient/engine/listed.ts";
import type { Palette } from "@grabient/engine/palette.ts";
import { drawnStops } from "@grabient/engine/soft.ts";
import {
  DEFAULT_ANGLE,
  DEFAULT_STEPS,
  DEFAULT_STYLE,
  finishOf,
  isSwatchStyle,
  STEPS_MIN,
  type Style,
  viewSearch
} from "@grabient/engine/view.ts";

/* A palette as the account's tools answer it: one card in every list, and a made card for a palette a call made,
   changed or inspected. All of it comes from the seed and the view: no database, no drawing. */

/** A view as a call may name it: any part left out. The soft and the grain are a blur along the gradient's line and
    film grain over it, 1 to 100 each (engine/soft.ts, grain.ts). */
export interface ViewGiven {
  style?: Style;
  steps?: number;
  angle?: number;
  soft?: number;
  grain?: number;
}
/** A palette a call named: its canonical seed, the view the call or its address gave, and the look an address played or
    a call gave, as sent: a save keeps it as keptLook reads it. */
export interface PaletteGiven extends ViewGiven {
  seed: string;
  look?: string;
}
/** A palette in the view an answer draws it in. */
export interface Shown {
  seed: string;
  palette: Palette;
  style: Style;
  steps: number;
  angle: number;
  /** where the view has them */
  soft?: number;
  grain?: number;
}

/** A palette in the view a call names. A field left out is `held`'s, the view Grabient shows the palette in, else the
    default. Held steps stand only for a style of their kind, bands or a blend. Steps nothing gives show every color: a
    band a color, or for a blend the fewest stops from 7 up that land on each (7, 7, 7, 9, 11, 7, 8 for 2 to 8
    colors). A view draws every color a palette has, so fewer steps are raised to that many. */
export function shown(
  seed: string,
  palette: Palette,
  given: ViewGiven,
  held: ViewGiven = {}
): Shown {
  const style = given.style ?? held.style ?? DEFAULT_STYLE;
  const colors = palette.anchors.length;
  const bands = isSwatchStyle(style);
  const heldKind = held.style === undefined ? undefined : isSwatchStyle(held.style);
  const kept = given.steps ?? (heldKind === bands ? held.steps : undefined);
  let steps = kept ?? (bands ? colors : DEFAULT_STEPS);
  if (kept === undefined && !bands) while ((steps - 1) % (colors - 1)) steps++;
  return {
    seed,
    palette,
    style,
    steps: Math.max(STEPS_MIN, colors, steps),
    angle: given.angle ?? held.angle ?? DEFAULT_ANGLE,
    ...finishOf({ soft: given.soft ?? held.soft, grain: given.grain ?? held.grain })
  };
}

/** What an answer says where a view draws more steps than were asked, or than two colors make as bands. */
export function raised(s: Shown, asked?: number): string[] {
  if (s.steps === STEPS_MIN && s.palette.anchors.length < STEPS_MIN && isSwatchStyle(s.style)) {
    return ["A view draws at least three bands, so the middle one is the blend of the two colors."];
  }
  return asked !== undefined && asked < s.steps
    ? [`Steps were raised to ${s.steps}, the number of colors the palette has.`]
    : [];
}

const query = (s: Shown) =>
  viewSearch({ style: s.style, steps: s.steps, angle: s.angle, ...finishOf(s) });
/** A palette's page in a view. */
export const addressOf = (origin: string, s: Shown) => `${origin}/${s.seed}${query(s)}`;
/** One of a palette's files in a view: the seed plus the format, as the Worker serves them. */
export const fileOf = (origin: string, s: Shown, format: "png" | "svg" | "css") =>
  `${origin}/${s.seed}.${format}${query(s)}`;

/* An app draws a Swatches view from a card's colors (the skill says so), so a card lists more bands than a page does,
   each as often as it is drawn. */
const BANDS_MAX = 12;
/** The colors a card lists, by the rule every page and file lists them by (engine/listed.ts): a swatch view's bands,
    past BANDS_MAX the band nearest each of the palette's own colors, so each is one the view draws; else its own
    colors, one a keyframe, which a gradient blends between. */
export const colorsOf = (s: Shown): string[] =>
  listedStops(s.palette, s, BANDS_MAX).map(stop => stop.hex);

/** A palette as every answer shows it. `more` is what a list knows of it besides: its likes, when it was saved. */
export const card = (
  origin: string,
  s: Shown,
  title: string,
  more: Record<string, unknown> = {}
) => ({
  seed: s.seed,
  url: addressOf(origin, s),
  title,
  colors: colorsOf(s),
  style: s.style,
  steps: s.steps,
  angle: s.angle,
  ...finishOf(s),
  ...more
});

/** CSS past this many steps is left to the palette's file. */
const CSS_STEPS_MAX = 32;

/** The CSS a card gives: the view's stops, a soft view's blurred along the line where they stand (engine/soft.ts),
    and the grain's tile at its strength over them, the file the site lays (a speck a CSS pixel), by its address. */
function cardCss(origin: string, s: Shown): string {
  const drawn = drawnStops(sampleStops(s.palette, s.steps), s);
  return cssLine(drawn.stops, drawn.style, s.angle, "hex", {
    ...(drawn.at ? { at: drawn.at } : {}),
    ...(s.grain ? { grain: `url("${origin}${__GRAIN__}/${s.grain}.png")` } : {})
  });
}

/** A palette made, changed or inspected: the card, its CSS, its files in its view (`card` is its share picture), then
    what `more` adds, and `notes` joined as one note. An app that draws the view (`drawn`) is given no file: a model
    handed a picture's address sets it in its reply as a picture, which some apps hold back instead of drawing. */
export const madeCard = (
  origin: string,
  s: Shown,
  title: string,
  notes: readonly string[],
  more: Record<string, unknown> = {},
  drawn = false
) => ({
  ...card(origin, s, title),
  ...(s.steps > CSS_STEPS_MAX ? {} : { css: cardCss(origin, s) }),
  ...(drawn
    ? {}
    : {
        files: {
          png: fileOf(origin, s, "png"),
          svg: fileOf(origin, s, "svg"),
          css: fileOf(origin, s, "css"),
          card: `${origin}/api/og?seed=${s.seed}${query(s).replace("?", "&")}`
        }
      }),
  ...more,
  ...(notes.length ? { note: notes.join(" ") } : {})
});
