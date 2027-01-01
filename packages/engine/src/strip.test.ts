import { expect, test } from "vitest";
import { golden } from "../test/support.ts";
import { decodePalette } from "./codec.ts";
import { sampleStops } from "./curve.ts";
import type { Palette } from "./palette.ts";
import { curveData, yC, yH, yL } from "./plot.ts";
import { cellAt, layoutStops, placeMark, type StripLayout } from "./strip.ts";

const colors = golden<{
  strips: {
    seed: string;
    n: number;
    width: number;
    oneRow: boolean;
    layout: StripLayout;
    cellAt: unknown[];
    placeMark: unknown[];
  }[];
  curves: { seed: string; srgb: Record<string, unknown>; p3: Record<string, unknown> }[];
}>("colors");

test("the stop strip fuses, breaks into rows and sizes its labels as before", () => {
  for (const s of colors.strips) {
    const stops = sampleStops(decodePalette(s.seed) as Palette, s.n).map(x => ({ hex: x.hex }));
    const layout = layoutStops(stops, s.width, s.oneRow);
    expect(layout).toEqual(s.layout);
    expect([0, 0.37, 1].map(t => cellAt(layout, s.n, t))).toEqual(s.cellAt);
    expect([0, 0.5, 1].map(t => placeMark(layout, s.n, t))).toEqual(s.placeMark);
  }
});

test("a single row laid out at the width it scrolls past sizes its labels for its own height", () => {
  const stops = ["#112233", "#445566", "#778899", "#aabbcc", "#ddeeff", "#ff0000", "#00ff00"].map(
    hex => ({
      hex
    })
  );
  // a phone's row of 52px stands these hexes upright at the least size, and the 72px row of a figure larger
  expect(layoutStops(stops, 308, true)).toMatchObject({
    two: false,
    vertical: true,
    size: 10,
    show: true
  });
  expect(layoutStops(stops, 308, true, false)).toMatchObject({
    two: false,
    vertical: true,
    size: 13,
    show: true
  });
});

test("a strip folded in a narrow panel runs in two rows, where unfolded it keeps one under a phone's width", () => {
  const stops = sampleStops(decodePalette("kEQ86R0rZHUZzBxB9-zYA") as Palette, 32).map(x => ({
    hex: x.hex
  }));
  expect(layoutStops(stops, 420, false, true).two).toBe(false);
  const folded = layoutStops(stops, 420, false, true, true);
  expect(folded.two).toBe(true);
  expect(folded.rows.map(row => row.reduce((n, cell) => n + cell.span, 0))).toEqual([16, 16]);
  // a short run never folds
  expect(layoutStops(stops.slice(0, 7), 420, false, true, true).two).toBe(false);
});

test("the plots' data is as before, worked out once per palette", () => {
  for (const c of colors.curves) {
    const P = decodePalette(c.seed) as Palette;
    const d = curveData(P);
    const w = curveData(P, 96, true);
    expect({
      cTop: d.cTop,
      askVisible: d.askVisible,
      hLo: d.hLo,
      hHi: d.hHi,
      hueSegments: d.hueSegments,
      hexes: d.samples.map(s => s.hex),
      ceil: d.samples.map(s => s.ceil)
    }).toEqual(c.srgb);
    expect({ cTop: w.cTop, askVisible: w.askVisible, hLo: w.hLo, hHi: w.hHi }).toEqual(c.p3);
    expect(curveData(P)).toBe(d);
  }
  expect([yL(0.25, 100), yC(0.1, 0.2, 100), yH(180, 120, 240, 100)]).toEqual([75, 50, 50]);
});

test("seven colors on a phone 360 pixels wide show their codes across their chips, at the least size, and on a narrower one upright", () => {
  const seven = Array.from({ length: 7 }, (_, i) => ({ hex: `#0${i}0${i}0${i}` }));
  const across = { size: 10, show: true, vertical: false };
  expect(layoutStops(seven, 360, false, true)).toMatchObject(across);
  expect(layoutStops(seven, 358.2, false, true)).toMatchObject(across);
  expect(layoutStops(seven, 358, false, true)).toMatchObject({ ...across, vertical: true });
  // where it had room it stands as it did, and a desk's row keeps to its own rule
  expect(layoutStops(seven, 393, false, true)).toMatchObject({ size: 10, show: true });
  expect(layoutStops(seven, 412, false, true)).toMatchObject({ size: 11, show: true });
  expect(layoutStops(seven, 360).vertical).toBe(true);
});

test("a palette of eight colors or more shows every code on a phone, upright, down to the narrowest chip a finger has", () => {
  for (const [count, width] of [
    [8, 390],
    [8, 320],
    [12, 412],
    // sixteen at 24px each, a strip that scrolls
    [16, 384]
  ] as const) {
    const stops = Array.from({ length: count }, (_, i) => ({
      hex: `#${(i * 1118481).toString(16).padStart(6, "0")}`
    }));
    expect(layoutStops(stops, width, false, true)).toMatchObject({
      vertical: true,
      size: 10,
      show: true
    });
  }
});
