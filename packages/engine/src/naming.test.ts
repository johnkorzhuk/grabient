import { afterEach, expect, test } from "vitest";
import { golden } from "../test/support.ts";
import { decodePalette } from "./codec.ts";
import { COLOR_WORDS } from "./colornames.data.ts";
import { namingView, paletteTitle, readPalette, seedName, titleFaults } from "./name.ts";
import { keptKeyframes, knowNaming, NAMING_RULE, NAMINGS, namingText } from "./naming.ts";
import type { Palette } from "./palette.ts";
import { STYLES, type Style } from "./view.ts";

const { entries } = golden<{
  entries: { seed: string; steps: number; readings: Record<Style, { name: string }> }[];
}>("names");

afterEach(() => NAMINGS.clear());

test("a kept name is said as the palette's own, in every style, without its curve being read", () => {
  for (const e of entries)
    for (const style of STYLES) {
      const text = namingText(e.seed, style, e.steps);
      const bands = (decodePalette(e.seed) as Palette).anchors.length;
      if (text === null) {
        // bands fewer than the keyframes are drawn by some places as many as those, so no name is kept for them
        expect([style.endsWith("Swatches"), e.steps < bands]).toEqual([true, true]);
        continue;
      }
      expect(keptKeyframes(text)).toBe(bands);
      NAMINGS.clear();
      knowNaming(e.seed, style, e.steps, text);
      expect(NAMINGS.get(`${e.seed} ${namingView(style, e.steps)}`)).toBeTypeOf("string");
      expect(seedName(e.seed, style, e.steps), `${e.seed} ${style}`).toBe(e.readings[style].name);
    }
  expect(namingText("no palette", "linearGradient", 7)).toBeNull();
});

test("a kept name is said for its own view alone", () => {
  const { seed } = entries[0]!;
  knowNaming(seed, "linearSwatches", 9, `2 ${JSON.stringify([[], ["black"], 0])}`);
  expect(seedName(seed, "linearSwatches", 9)).toBe("Black");
  for (const [style, steps] of [
    ["linearSwatches", 8],
    ["linearGradient", 9]
  ] as const)
    expect(seedName(seed, style, steps)).toBe(
      paletteTitle(readPalette(decodePalette(seed) as Palette, style, steps), style).replace(
        / (?:gradient|color palette)$/,
        ""
      )
    );
});

/* The database keeps names and title checks by these rules' numbers. When this fails, a rule changed: raise NAMING_RULE
   (naming.ts), or TITLE_RULE (apps/web/src/server/drawn/read.ts) where only the checks moved, and write the new marks. */
test("the rules the kept names and checks were made by", () => {
  const mark = (text: string) => {
    let hash = 0x811c9dc5;
    for (let i = 0; i < text.length; i++) hash = Math.imul(hash ^ text.charCodeAt(i), 0x01000193);
    return (hash >>> 0).toString(36);
  };
  const said = entries.map(e => STYLES.map(style => namingText(e.seed, style, e.steps)));
  /* every word a title is checked by: each color's, each quality's by itself, and a shade of each kind before a few
     colors */
  const words = [
    ...Object.keys(COLOR_WORDS),
    ..."gray off-white near-black multicolored neutrals pastels sky snow".split(" "),
    ..."pastel soft muted vivid neon bright dark deep pale warm cool monochrome rainbow multicolor neutral".split(
      " "
    ),
    ...["dusty", "pale", "deep", "dark", "bright", "warm"].flatMap(shade =>
      ["red", "green", "blue", "gray"].map(color => `${shade} ${color}`)
    ),
    ..."sky blue, forest green, blue gray, red and black".split(", ")
  ].join(", ");
  const faults = entries.map(e => titleFaults(words, decodePalette(e.seed) as Palette));
  expect([NAMING_RULE, mark(JSON.stringify(said)), mark(JSON.stringify(faults))]).toEqual([
    1,
    "h374ss",
    "1jfl2jj"
  ]);
});
