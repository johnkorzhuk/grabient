import { expect, test, vi } from "vitest";
import { readOwn, sayOwn, sayPaint } from "../../lib/palette.ts";
import { AS_SAVED } from "../list/appearance.ts";
import { paintOf, placeOf } from "./reading.ts";

/* What the browser reads out of a page the server drew: what a card says of its palette, what the page opens on, and
   which page an address is. */

vi.mock("@tanstack/solid-router", () => ({ redirect: (to: object) => ({ redirect: to }) }));

const own = { seed: "kS7CQ31Do6asvY-", style: "radialSwatches", steps: 9, angle: 45 } as const;
const other = { seed: "kSEiS3qzo6dQvY-", style: "linearGradient", steps: 7, angle: 90 } as const;

test("a card's palette is said on its picture and read back", () => {
  expect(sayOwn(own)).toBe("kS7CQ31Do6asvY- radialSwatches 9 45");
  expect(readOwn(sayOwn(own))).toEqual(own);
  expect(readOwn(undefined)).toBeNull();
  expect(readOwn("kS7CQ31Do6asvY- radialSwatches")).toBeNull();
});

test("the frame paints a page's first pictures in the page's view, or the palettes the page says it opens on", () => {
  const picture = (palette: typeof own | typeof other) => ({ dataset: { own: sayOwn(palette) } });
  const host = (pictures: readonly object[], paint?: string) =>
    ({
      querySelector: () => (paint === undefined ? null : { dataset: { paint } }),
      querySelectorAll: () => pictures
    }) as unknown as ParentNode;
  const page = [picture(own), picture(other)];
  expect(paintOf(host(page), AS_SAVED)).toEqual([own, other]);
  expect(paintOf(host(page), { ...AS_SAVED, style: "angularGradient", angle: 10 })).toEqual([
    { ...own, style: "angularGradient", angle: 10 },
    { ...other, style: "angularGradient", angle: 10 }
  ]);
  expect(paintOf(host(page, sayPaint([other])), AS_SAVED)).toEqual([other]);
  expect(paintOf(host(Array.from({ length: 24 }, () => picture(own))), AS_SAVED)).toHaveLength(8);
  expect(sayPaint([])).toBeUndefined();
});

test("a page is the same in every view of its cards, and another's for other words or another page", () => {
  const at = (search: Record<string, unknown>) => placeOf({ pathname: "/palettes", search });
  expect(at({ style: "radialGradient", steps: 5, angle: 10, size: "800x600" })).toBe("/palettes");
  expect(at({ q: "blue", style: "radialGradient", selection: "" })).toBe("/palettes?q=blue");
  expect(at({ q: "blue", page: 2 })).not.toBe(at({ q: "blue" }));
});
