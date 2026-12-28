import { describe, expect, test } from "vitest";
import { decodePalette } from "./codec.ts";
import { deltaE, hexToSrgb, srgbToLch, type Triple } from "./color.ts";
import { colorKin } from "./color-kin.ts";
import { sampleStops } from "./curve.ts";
import { shortTurn } from "./math.ts";
import { namedColors } from "./named-colors.ts";
import { toe } from "./okhsv.ts";

describe("a color's kin", () => {
  test("are its shades, light to dark with the color among them, then the colors that go with it, each a palette that draws those colors", () => {
    const kin = colorKin("#ff00ff");
    expect(kin.map(k => k.kind)).toEqual([
      "shades",
      "complementary",
      "analogous",
      "triadic",
      "split"
    ]);
    const [shades, complementary, analogous, triadic, split] = kin;
    expect(shades!.colors).toHaveLength(7);
    expect(shades!.colors).toContain("#ff00ff");
    const light = (hex: string) => parseInt(hex.slice(1, 3), 16) + parseInt(hex.slice(3, 5), 16);
    expect([...shades!.colors].sort((a, b) => light(b) - light(a))).toEqual(shades!.colors);
    expect(complementary!.colors).toHaveLength(2);
    for (const three of [analogous, triadic, split]) expect(three!.colors).toHaveLength(3);
    expect(analogous!.colors[1]).toBe("#ff00ff");
    for (const three of [complementary, triadic, split]) expect(three!.colors[0]).toBe("#ff00ff");
    // each is a palette whose own colors are the ones listed
    for (const k of kin) {
      const palette = decodePalette(k.seed);
      expect(palette).not.toBeNull();
      expect(sampleStops(palette!, k.colors.length).map(stop => stop.hex)).toEqual(k.colors);
    }
  });
  test("of a gray are its shades alone, and of no color none", () => {
    for (const gray of ["#808080", "#000000", "#ffffff"])
      expect(colorKin(gray).map(k => k.kind)).toEqual(["shades"]);
    expect(colorKin("magenta")).toEqual([]);
  });

  const lch = (hex: string) => srgbToLch(hexToSrgb(hex) as Triple);
  /* every color a page can be about, once */
  const named = [...new Set(namedColors().map(color => color.hex))];
  const kinOf = (hex: string, kind: string) =>
    colorKin(hex).find(kin => kin.kind === kind)?.colors ?? [];

  test("shades step evenly down from a tint to a deep shade: none skipped, no two alike, the color's hue throughout", () => {
    for (const hex of named) {
      const shades = kinOf(hex, "shades");
      expect([hex, shades.length, shades.filter(shade => shade === hex).length]).toEqual([
        hex,
        7,
        1
      ]);
      const colors = shades.map(lch);
      const gaps = colors.slice(1).map((shade, i) => toe(colors[i]![0]) - toe(shade[0]));
      expect(Math.min(...gaps), hex).toBeGreaterThan(0.03);
      expect(Math.max(...gaps), hex).toBeLessThan(0.2);
      for (const [i, shade] of colors.slice(1).entries())
        expect(deltaE(colors[i]!, shade), hex).toBeGreaterThan(0.03);
      const [, own, hue] = lch(hex);
      if (own > 0.05)
        for (const [, c, h] of colors)
          if (c > 0.03) expect(Math.abs(shortTurn(h - hue)), `${hex} ${c}`).toBeLessThan(4);
    }
  });
  test("a pale color's deeper shades are more colorful than it is: pink's are roses, never browns", () => {
    for (const hex of ["#ffc0cb", "#e6e6fa", "#e0b0ff", "#ffb07c", "#ffffc2"]) {
      const shades = kinOf(hex, "shades");
      const deeper = shades.slice(shades.indexOf(hex) + 1).slice(0, 2);
      expect(deeper).toHaveLength(2);
      for (const shade of deeper)
        expect(lch(shade)[1], `${hex} ${shade}`).toBeGreaterThan(lch(hex)[1]);
    }
  });
  test("each color that goes with it stands at its own turn from the color's hue, as colorful as sRGB has it there", () => {
    const TURNS = {
      complementary: [180],
      analogous: [-30, 30],
      triadic: [120, -120],
      split: [150, -150]
    };
    for (const hex of named) {
      const [, own, hue] = lch(hex);
      for (const [kind, turns] of Object.entries(TURNS)) {
        const others = kinOf(hex, kind).filter(color => color !== hex);
        if (own < 0.02) expect(others).toEqual([]);
        else
          for (const [i, color] of others.map(lch).entries())
            if (color[1] > 0.02)
              expect(
                Math.abs(shortTurn(color[2] - hue - turns[i]!)),
                `${hex} ${kind}`
              ).toBeLessThan(4);
      }
    }
    // turned at its exact lightness, blue's opposite was a brown and yellow's a white
    expect(kinOf("#0000ff", "complementary")).toEqual(["#0000ff", "#ffbf00"]);
    expect(lch(kinOf("#ffff00", "complementary")[1]!)[1]).toBeGreaterThan(0.2);
  });
});
