/* A color's kin: its shades, and the colors that go with it by where their hues stand around the wheel from its own.
   Each is a palette of hex colors, so a page that names one color can show them as it shows any palette's codes, and
   open each in the editor. Hues are OKLCH's.

   The shades step evenly from light to dark on each side of the color, by the lightness an eye steps through (okhsv.ts
   toe), so none is skipped and no two read alike. A tint keeps the color's chroma as far as its lightness shows it; a
   shade deeper than the color takes more, towards as vivid as the color itself is for its lightness, since a pale color
   darkened at its own chroma is mud: pink's shades were browns.

   The colors that go with it are as vivid and as deep as it is, turned in Okhsv, the picker's own space. Turned at its
   exact lightness instead, as they were until 28 Dec 2026, a hue that lightness cannot show came out as mud or as
   nothing: blue's opposite was a brown, yellow's a white. */
import { encodePalette } from "./codec.ts";
import { fitChroma, hexToSrgb, lchToSrgb, srgbToLch, type Triple, toHex } from "./color.ts";
import type { ColorKin, KinKind } from "./kin.ts";
import { lerp } from "./math.ts";
import { okhsvToSrgb, srgbToOkhsv, toe, toeInv } from "./okhsv.ts";
import { C_MAX } from "./palette.ts";
import { anchorsFromHexes } from "./spec.ts";

/** How many shades a color has, the color itself among them, and the lightnesses they run between, where it is neither
    lighter nor darker than those. */
const SHADES = 7;
const LIGHTEST = 0.955;
const DARKEST = 0.28;
/** Nearer an end than this, the color is that end; else a tint stands over it and a shade under it. */
const ROOM = 0.03;
/** How far a shade deeper than the color goes from the color's own chroma to the color's vividness. */
const VIVID = 0.6;
/** How far around the wheel each kind's colors stand from the color's hue. */
const TURNS: readonly (readonly [KinKind, readonly number[]])[] = [
  ["complementary", [0, 180]],
  ["analogous", [-30, 0, 30]],
  ["triadic", [0, 120, 240]],
  ["split", [0, 150, 210]]
];
/** Below this chroma a color is a gray, and no hue stands across from it. */
const GRAY = 0.02;

function shadesOf(own: string, [l, c, h]: Triple): string[] {
  const last = SHADES - 1;
  const [top, here, foot] = [Math.max(l, LIGHTEST), l, Math.min(l, DARKEST)].map(toe);
  const place = Math.round(((top - here) / (top - foot)) * last);
  const at = Math.min(
    l > DARKEST + ROOM ? last - 1 : last,
    Math.max(l < LIGHTEST - ROOM ? 1 : 0, place)
  );
  const vivid = c / (fitChroma(l, C_MAX, h) || 1);
  return Array.from({ length: SHADES }, (_, i) => {
    if (i === at) return own;
    const L = toeInv(i < at ? lerp(top, here, i / at) : lerp(here, foot, (i - at) / (last - at)));
    const flat = c * (1 - Math.abs(L - l) * 0.6);
    const lively = vivid * fitChroma(L, C_MAX, h);
    const C = i < at ? flat : Math.max(flat, flat ** (1 - VIVID) * lively ** VIVID);
    return toHex(lchToSrgb(L, C, h));
  });
}

const made = (kind: KinKind, colors: string[]): ColorKin | null => {
  const palette = anchorsFromHexes(colors);
  return palette ? { kind, colors, seed: encodePalette(palette) } : null;
};

/** A color's shades, light to dark with the color itself in its place among them, then its complementary, analogous,
    triadic and split complementary colors; a gray has shades alone. Empty for anything that is no hex color. */
export function colorKin(hex: string): ColorKin[] {
  const rgb = hexToSrgb(hex);
  if (!rgb) return [];
  const own = toHex(rgb);
  const lch = srgbToLch(rgb);
  const [hue, s, v] = srgbToOkhsv(rgb);
  const kin = [made("shades", shadesOf(own, lch))];
  if (lch[1] >= GRAY)
    for (const [kind, turns] of TURNS)
      kin.push(
        made(
          kind,
          turns.map(turn => (turn ? toHex(okhsvToSrgb(hue + turn, s, v)) : own))
        )
      );
  return kin.filter(k => k !== null);
}
