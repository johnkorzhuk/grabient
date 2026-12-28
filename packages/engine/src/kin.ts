/* The kinds of a color's kin (color-kin.ts works them out), by name: what a page checks, words and links them by without
   the math. */
import { DEFAULT_ANGLE, DEFAULT_STEPS, DEFAULT_STYLE, STEPS_MIN, type View } from "./view.ts";

export const KIN_KINDS = ["shades", "complementary", "analogous", "triadic", "split"] as const;
export type KinKind = (typeof KIN_KINDS)[number];
/** Each kind as a file and an agent's answer write it, in English. */
export const KIN_WORDS: Readonly<Record<KinKind, string>> = {
  shades: "Shades",
  complementary: "Complementary",
  analogous: "Analogous",
  triadic: "Triadic",
  split: "Split complementary"
};
/** One of a color's kin: its colors in order, and the seed of the palette they make. */
export interface ColorKin {
  kind: KinKind;
  colors: string[];
  seed: string;
}
/** Where a kin's palette of `count` colors opens, so that its page shows those colors and no other: as bands, a band a
    color, and two colors, which bands would draw a third between, as the blend from one to the other. */
export const kinView = (count: number): Pick<View, "style" | "steps" | "angle"> =>
  count < STEPS_MIN
    ? { style: DEFAULT_STYLE, steps: DEFAULT_STEPS, angle: DEFAULT_ANGLE }
    : { style: "linearSwatches", steps: count, angle: DEFAULT_ANGLE };
