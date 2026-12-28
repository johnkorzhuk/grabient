import { describe, expect, test } from "vitest";
import { decodePalette, encodePalette } from "./codec.ts";
import { COLOR_KINDS, colorCode } from "./css.ts";
import { sampleStops } from "./curve.ts";
import { LISTED_MAX, listedColors, listedStops } from "./listed.ts";
import type { Palette } from "./palette.ts";
import { anchorsFromHexes } from "./spec.ts";
import { STYLES } from "./view.ts";

const of = (...hexes: string[]): Palette =>
  decodePalette(encodePalette(anchorsFromHexes(hexes) as Palette)) as Palette;
const four = of("#ffd6e0", "#ff70a6", "#3a0ca3", "#4cc9f0");

describe("a palette's colors as a page lists them", () => {
  test("are the bands its picture draws, in their order, whatever it was made of", () => {
    for (const style of STYLES.filter(style => style.endsWith("Swatches")))
      for (const steps of [4, 5, 6, 8]) {
        const drawn = sampleStops(four, steps).map(stop => stop.hex);
        expect(listedColors(four, { style, steps })).toEqual(drawn);
      }
    // as few steps as the palette allows: a view draws every keyframe
    expect(listedColors(four, { style: "linearSwatches", steps: 3 })).toHaveLength(4);
  });
  test("are the colors a blend runs between, however many stops draw it", () => {
    const own = ["#ffd6e0", "#ff70a6", "#3a0ca3", "#4cc9f0"];
    for (const style of STYLES.filter(style => style.endsWith("Gradient")))
      for (const steps of [3, 7, 32, 100])
        expect(listedColors(four, { style, steps })).toEqual(own);
  });
  test("are, of a fan of bands too fine to list, the band nearest each of its own: each one its picture draws", () => {
    for (const steps of [LISTED_MAX + 1, 13, 34, 96]) {
      const drawn = sampleStops(four, steps).map(stop => stop.hex);
      const listed = listedColors(four, { style: "radialSwatches", steps });
      expect(listed).toHaveLength(4);
      for (const hex of listed) expect(drawn).toContain(hex);
      expect([listed[0], listed.at(-1)]).toEqual([drawn[0], drawn.at(-1)]);
    }
    // whoever draws a view from the list is given more of its bands
    expect(listedStops(four, { style: "radialSwatches", steps: 12 }, 12)).toHaveLength(12);
  });
  test("say a color held over neighbors once, and one that comes back each time it does", () => {
    const held = of("#ffffff", "#ffffff", "#ffbdd7", "#ffffff");
    expect(listedColors(held, { style: "linearGradient", steps: 7 })).toEqual([
      "#ffffff",
      "#ffbdd7",
      "#ffffff"
    ]);
    // each as often as it is drawn, for whoever draws from them
    expect(listedStops(held, { style: "linearGradient", steps: 7 })).toHaveLength(4);
  });
});

/* An oklch() read by CSS Color 4's own numbers */
const encoded = (v: number) =>
  Math.abs(v) > 0.0031308 ? Math.sign(v) * (1.055 * Math.abs(v) ** (1 / 2.4) - 0.055) : 12.92 * v;
const cut = (code: string) => {
  const [L, C, H] = code.match(/[\d.]+|none/g)!.map(n => (n === "none" ? 0 : Number(n)));
  const [a, b] = [C! * Math.cos((H! * Math.PI) / 180), C! * Math.sin((H! * Math.PI) / 180)];
  const l = (L! / 100 + 0.3963377773761749 * a + 0.2158037573099136 * b) ** 3;
  const m = (L! / 100 - 0.1055613458156586 * a - 0.0638541728258133 * b) ** 3;
  const s = (L! / 100 - 0.0894841775298119 * a - 1.2914855480194092 * b) ** 3;
  const x = 1.2268798758459243 * l - 0.5578149944602171 * m + 0.2813910456659647 * s;
  const y = -0.0405757452148008 * l + 1.112286803280317 * m - 0.0717110580655164 * s;
  const z = -0.0763729366746601 * l - 0.4214933324022432 * m + 1.5869240198367816 * s;
  return `#${[
    3.2409699419045226 * x - 1.537383177570094 * y - 0.4986107602930034 * z,
    -0.9692436362808796 * x + 1.8759675015077202 * y + 0.04155505740717559 * z,
    0.05563007969699366 * x - 0.20397695888897652 * y + 1.0569715142428786 * z
  ]
    .map(v => Math.round(Math.min(1, Math.max(0, encoded(v))) * 255))
    .map(v => v.toString(16).padStart(2, "0"))
    .join("")}`;
};
/** A color's code read back as a browser reads it, each channel cut at sRGB's edge. */
const readBack = (code: string): string => {
  if (code.startsWith("#")) return code;
  const [x, y, z] = code.match(/[\d.]+|none/g)!.map(n => (n === "none" ? 0 : Number(n))) as [
    number,
    number,
    number
  ];
  const bytes = (...rgb: number[]) =>
    `#${rgb
      .map(v =>
        Math.round(Math.min(255, Math.max(0, v)))
          .toString(16)
          .padStart(2, "0")
      )
      .join("")}`;
  if (code.startsWith("rgb")) return bytes(x, y, z);
  if (code.startsWith("oklch")) return cut(code);
  const [s, l] = [y / 100, z / 100];
  const at = (n: number) => {
    const k = (n + x / 30) % 12;
    return (l - s * Math.min(l, 1 - l) * Math.max(-1, Math.min(k - 3, 9 - k, 1))) * 255;
  };
  return bytes(at(0), at(8), at(4));
};

describe("a color's code", () => {
  test("in every spelling reads back as the color it was written for", () => {
    const hexes = ["#000000", "#ffffff", "#808080", "#ffc0cb", "#ffff00", "#0000ff", "#00b5ba"];
    /* the cube's corners and a walk through it, a prime apart each way */
    for (let i = 0; i < 4000; i++)
      hexes.push(`#${((i * 4_194_301 + 12_345) % 0x1000000).toString(16).padStart(6, "0")}`);
    // at sRGB's edge, where an oklch() at its usual digits lands a step of 255 off
    hexes.push("#00f6d4", "#06cad7");
    const off = hexes.flatMap(hex =>
      COLOR_KINDS.filter(([kind]) => readBack(colorCode(kind, hex)) !== hex).map(
        ([kind]) => `${kind} ${hex}`
      )
    );
    expect(off).toEqual([]);
    expect(colorCode("oklch", "#ffc0cb")).toBe("oklch(86.77% 0.0735 7.09)");
    expect(colorCode("oklch", "#00f6d4")).toMatch(/^oklch\(\d+\.\d{3}% 0\.\d{5} \d+\.\d{3}\)$/);
  });
  test("in oklch() is the color itself in a browser, which cuts what lies past sRGB's edge, by CSS Color 4's own numbers", () => {
    // the last two came back a step off until the edge was cut and the nearly even roundings were given a digit more
    const hexes = ["#ffc0cb", "#ffff00", "#0000ff", "#00f6d4", "#808080", "#01e3ff", "#05f955"];
    expect(hexes.map(hex => cut(colorCode("oklch", hex)))).toEqual(hexes);
    // a hue a hair under a whole turn is written as none of it, not as 360
    expect(colorCode("oklch", "#c15c7f")).toBe("oklch(60.73% 0.1343 0.00)");
  });
  test("of a gray has no hue, as CSS writes it", () => {
    expect(colorCode("oklch", "#808080")).toBe("oklch(59.99% 0 none)");
    expect(colorCode("hsl", "#808080")).toBe("hsl(0 0% 50.2%)");
  });
});
