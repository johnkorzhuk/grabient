import { decodePalette } from "@grabient/engine/codec.ts";
import { blobStillKey, EFFECT_LOOK, fxStillKey } from "@grabient/engine/effect.ts";
import { glassColors, glassStillKey } from "@grabient/engine/glass-colors.ts";
import { describe, expect, test, vi } from "vitest";
import { readOwn, sayOwn } from "../../lib/palette.ts";
import { blobStills } from "../../server/blob-still.ts";
import { fxStills } from "../../server/fx-still.ts";
import { glassStills } from "../../server/glass-still.ts";
import { AS_SAVED, readListView } from "../list/appearance.ts";
import { playsIn, stillRules } from "./reading.ts";

/* What the browser reads out of a page the server drew: the stills its head paints, and what a card says of its palette. */

vi.mock("@tanstack/solid-router", () => ({ redirect: (to: object) => ({ redirect: to }) }));

const SEEDS = ["kS7CQ31Do6asvY-", "kSEiS3qzo6dQvY-", "kWTATrcQ7MeMxv1MwbbLKq84"];
const FX = { angle: 90, shape: null, steps: null, zoom: null, path: null, bg: null };
/** A page whose cards name stills, as a list's do. */
const page = (attribute: string, names: readonly string[]) =>
  `<html><head></head><body>${names.map(name => `<span ${attribute}="${name}"></span>`).join("")}</body></html>`;
const styleOf = (html: string) =>
  /<style id="[^"]*" data-key="([^"]*)">(.*?)<\/style>/s.exec(html)!;

describe("the stills a fetched page's head paints", () => {
  const drawn = {
    glass: glassStills(
      page(
        "data-glass-still",
        SEEDS.map(seed => glassStillKey(glassColors(decodePalette(seed)!), 30))
      )
    ),
    blob: blobStills(
      page(
        "data-blob-still",
        SEEDS.map(seed => blobStillKey(seed, { ...EFFECT_LOOK, shape: 12, bg: "#10203040" }))
      )
    ),
    silk: fxStills(
      page(
        "data-fx-still",
        SEEDS.map(seed => fxStillKey("silk", seed, FX))
      )
    ),
    // a picture inside the still, a ground under it and a second kind in one style
    aurora: fxStills(
      page("data-fx-still", [
        fxStillKey("aurora", SEEDS[0]!, { ...FX, bg: "#102030" }),
        fxStillKey("papercut", SEEDS[1]!, { ...FX, angle: 45, shape: 7 })
      ])
    )
  };
  for (const [kind, html] of Object.entries(drawn))
    test(`are read back whole: ${kind}`, () => {
      const [, names, css] = styleOf(html);
      const read = stillRules(css!);
      expect(read.map(({ name }) => name).join(" ")).toBe(names);
      expect(read.length).toBeGreaterThan(1);
      // the same rules written again are the same style
      const attribute = /^\[([\w-]+)=/.exec(css!)![1];
      expect(
        read.map(({ name, paint }) => `[${attribute}="${name}"]{background:${paint}}`).join("")
      ).toBe(css);
      for (const { paint } of read) expect(paint).not.toMatch(/data-(?:glass|blob|fx)-still/);
    });

  test("are none for a page with no style of them", () => {
    expect(stillRules("")).toEqual([]);
    expect(stillRules("@layer reset, tokens;")).toEqual([]);
  });
});

test("a card's palette is said on its picture and read back, the look its save kept with it", () => {
  const own = { seed: SEEDS[0]!, style: "radialSwatches", steps: 9, angle: 45 } as const;
  expect(sayOwn(own)).toBe("kS7CQ31Do6asvY- radialSwatches 9 45");
  expect(readOwn(sayOwn(own))).toEqual(own);
  const look = "style=blob&frost=0.5&shape=12&bg=%23102030";
  expect(readOwn(sayOwn(own, look))).toEqual({ ...own, look });
  expect(readOwn(sayOwn(own, null))).toEqual(own);
  expect(readOwn(undefined)).toBeNull();
  expect(readOwn("kS7CQ31Do6asvY- radialSwatches")).toBeNull();
});

test("a page is one of gradients in every view of them, and another's for each effect and how it plays", () => {
  const plays = (query: string) =>
    playsIn(readListView(Object.fromEntries(new URLSearchParams(query))));
  expect(playsIn(AS_SAVED)).toBe("");
  for (const query of ["style=radialGradient&steps=5", "soft=40&grain=30&angle=10", "size=800x600"])
    expect(plays(query)).toBe("");
  expect(plays("style=glass")).not.toBe("");
  // the size is its links' alone
  expect(plays("style=glass&size=800x600")).toBe(plays("style=glass"));
  const said = [
    "style=glass",
    "style=glass&angle=30",
    "style=glass&speed=2",
    "style=glass&soft=20"
  ];
  expect(new Set([...said, "style=silk", "style=silk&grain=20"].map(plays)).size).toBe(6);
});
