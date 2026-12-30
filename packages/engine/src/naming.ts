/* A palette's name as text the server's database keeps, for the views the site saved palettes in: reading a name off a
   palette's curve takes about a fifth of a millisecond in an isolate long at work and several times that in a new one,
   and a list says two dozen. A card then says its name from here, and its curve is read only where it is drawn in
   another view. The text opens with the palette's keyframes, counted: it is written for a canonical seed alone, so a
   row that comes with one needs neither read. */
import { decodePalette, encodePalette } from "./codec.ts";
import { type Naming, namingView, seedReading, tellNames } from "./name.ts";
import { isSwatchStyle, type Style } from "./view.ts";

/** The number of the naming's rule: raised with any change to what a palette is called, so no name kept from before it
    is said (naming.test.ts). */
export const NAMING_RULE = 1;

/** A palette's name in a view as text, or null for a seed that is no palette's canonical one and for bands fewer than
    the palette's keyframes, which some places draw as many as those. */
export function namingText(seed: string, style: Style, steps: number): string | null {
  const palette = decodePalette(seed);
  if (!palette || encodePalette(palette) !== seed) return null;
  if (isSwatchStyle(style) && steps < palette.anchors.length) return null;
  const { words, colors, rainbow, ends } = seedReading(seed, style, steps)!;
  return `${palette.anchors.length} ${JSON.stringify([words, colors, (rainbow ? 1 : 0) + (ends ? 2 : 0)])}`;
}

/** How many keyframes the palette of a kept name has. */
export const keptKeyframes = (text: string): number => Number.parseInt(text, 10);

const KEEP = 4096;
/** The names this isolate was told, by seed and view, each read from its text when it is first said. */
export const NAMINGS = new Map<string, Naming | string>();
/** Takes a kept name, for seedName to say. */
export function knowNaming(seed: string, style: Style, steps: number, text: string): void {
  const key = `${seed} ${namingView(style, steps)}`;
  if (NAMINGS.has(key)) return;
  if (NAMINGS.size >= KEEP) NAMINGS.delete(NAMINGS.keys().next().value as string);
  NAMINGS.set(key, text);
}
tellNames(view => {
  const kept = NAMINGS.get(view);
  if (typeof kept !== "string") return kept;
  const [words, colors, ways] = JSON.parse(kept.slice(kept.indexOf(" "))) as [
    Naming["words"],
    string[],
    number
  ];
  const naming = { words, colors, rainbow: (ways & 1) > 0, ends: (ways & 2) > 0 };
  NAMINGS.set(view, naming);
  return naming;
});
