import { decodePalette, encodePalette } from "@grabient/engine/codec.ts";
import { listedColors } from "@grabient/engine/listed.ts";
import type { Palette } from "@grabient/engine/palette.ts";
import { anchorsFromHexes } from "@grabient/engine/spec.ts";
import { parseView, type Style } from "@grabient/engine/view.ts";
import * as v from "valibot";
import { describe, expect, test } from "vitest";
import { kinStrips, paletteStrips, stripsHtml } from "../../features/collections/strips-draw.ts";
import { CollectionDocumentSchema, type CollectionItem } from "../../features/collections/types.ts";
import { AS_SAVED } from "../../features/list/appearance.ts";
import { collectionJson } from "../files/collection-files.ts";
import { sheetSvgAnswer } from "../images/montages.ts";
import { colorsOf, shown } from "../mcp/cards.ts";
import { collectionMarkdown } from "../seo/markdown.ts";
import { collectionColor, collectionColorAt } from "./color.ts";

/* What a collection's colors are, wherever it says them: its page, its sheet, its Markdown, its JSON and an agent's
   answer read one rule (engine/listed.ts), and a color's kin one place (color.ts). */

const ORIGIN = "https://grabient.com";
const seedOf = (...hexes: string[]) => encodePalette(anchorsFromHexes(hexes) as Palette);
const FOUR = seedOf("#ffd6e0", "#ff70a6", "#3a0ca3", "#4cc9f0");
const EIGHT = seedOf(
  ..."#03071e #370617 #6a040f #9d0208 #d00000 #dc2f02 #e85d04 #ffba08".split(" ")
);
const HELD = seedOf("#ffffff", "#ffffff", "#ffbdd7", "#ff4c9a");

const views: readonly (readonly [string, Style, number])[] = [
  // as many bands as it has colors, more, a fan too fine to list, and a blend of more stops than it has colors
  [FOUR, "linearSwatches", 4],
  [EIGHT, "radialSwatches", 8],
  [seedOf("#c9252c", "#f3c541", "#174a8b"), "linearSwatches", 4],
  [seedOf("#2b2d42", "#8d99ae", "#edf2f4"), "angularSwatches", 13],
  [seedOf("#606c38", "#283618", "#fefae0"), "linearGradient", 32],
  [HELD, "linearGradient", 6]
];
const items: CollectionItem[] = views.map(([kseed, style, steps], position) => ({
  kseed,
  style,
  steps,
  angle: 90,
  likes: 0,
  createdAt: 1,
  position,
  title: `Palette ${position + 1}`
}));
const doc = {
  slug: "pink-gradients",
  title: "Pink gradients",
  description: "",
  tags: [],
  itemCount: items.length,
  owner: "Grabient",
  updatedAt: 1_700_000_000_000,
  items: items.map(({ kseed, style, steps, angle, title }) => ({
    seed: kseed,
    style,
    steps,
    angle,
    title
  }))
};
const HEX = /#[0-9a-f]{6}/g;

describe("a collection's colors", () => {
  test("are the same on its page, its sheet, in its Markdown, its JSON and an agent's answer", async () => {
    const page = paletteStrips(items, null, AS_SAVED).map(strip => strip.hexes);
    // the bands a card draws, and never a color it does not
    expect(page.map(hexes => hexes.length)).toEqual([4, 8, 4, 3, 3, 3]);

    const markdown = collectionMarkdown(doc, ORIGIN)
      .split("\n")
      .filter(line => /^\d+\. /.test(line))
      .map(line => line.slice(line.indexOf("): ")).match(HEX));
    expect(markdown).toEqual(page);

    const json = collectionJson(doc, ORIGIN, null).palettes.map(palette => palette.codes);
    expect(json).toEqual(page);

    const svg = await (
      await sheetSvgAnswer(
        "a collection's colors",
        async () => doc.items,
        async () => doc.title
      )
    ).text();
    const rows = new Map<string, string[]>();
    for (const [, y, hex] of svg.matchAll(/<text x="[^"]+" y="([^"]+)"[^>]*>(#[0-9a-f]{6})</g))
      rows.set(y!, [...(rows.get(y!) ?? []), hex!]);
    expect([...rows.values()]).toEqual(page);

    // an app draws a view from its colors, so it is given each as often as it is drawn
    const agent = doc.items.map(({ seed, ...view }) =>
      colorsOf(shown(seed, decodePalette(seed) as Palette, view)).filter(
        (hex, i, all) => hex !== all[i - 1]
      )
    );
    expect(agent).toEqual(page);
  });

  test("follow the cards when the page draws them in a view of its own, or a palette plays the look it was kept in", () => {
    const as = (view: Partial<typeof AS_SAVED>) =>
      paletteStrips(items, null, { ...AS_SAVED, ...view }).map(strip => strip.hexes.length);
    expect(as({ style: "linearSwatches", steps: 5 })).toEqual([5, 8, 5, 5, 5, 4]);
    expect(as({ style: "linearGradient" })).toEqual([4, 8, 3, 3, 3, 3]);
    const own = ["#c9252c", "#f3c541", "#174a8b"];
    const [glass] = paletteStrips([{ ...items[2]!, look: "style=glass" }], null, AS_SAVED);
    expect(glass!.hexes).toEqual(own);
    expect(glass!.href).toContain("style=glass");
  });

  test("of a palette kept playing an effect are the ones the effect is drawn from, on its sheet and in its files too", async () => {
    const own = ["#c9252c", "#f3c541", "#174a8b"];
    const kept = { ...doc, items: [{ ...doc.items[2]!, look: "style=glass" }] };
    expect(collectionJson(kept, ORIGIN, null).palettes[0]!.codes).toEqual(own);
    expect(collectionMarkdown(kept, ORIGIN)).toContain(own.map(hex => `\`${hex}\``).join(" "));
    const svg = await (
      await sheetSvgAnswer(
        "a palette kept playing an effect",
        async () => kept.items,
        async () => kept.title
      )
    ).text();
    expect(svg.match(/(?<=>)#[0-9a-f]{6}(?=<\/text>)/g)).toEqual(own);
  });

  test("of one color come with its shades and the colors that go with it, the same everywhere, and any other collection's with none", async () => {
    const color = (await collectionColor(doc.slug))!;
    expect([color.name, color.hex, color.hsl]).toEqual([
      "pink",
      "#ffc0cb",
      "hsl(349.5 100% 87.6%)"
    ]);
    expect(color.related.map(({ kind, colors }) => [kind, colors.length])).toEqual([
      ["shades", 7],
      ["complementary", 2],
      ["analogous", 3],
      ["triadic", 3],
      ["split", 3]
    ]);
    const strips = kinStrips(color.related, AS_SAVED);
    expect(strips.map(strip => strip.hexes)).toEqual(color.related.map(kin => kin.colors));
    const answer = (await collectionColorAt(doc.slug, ORIGIN))!;
    // each opens at one address wherever it is linked, as those colors and no other
    expect(answer.related.map(kin => kin.url)).toEqual(strips.map(strip => ORIGIN + strip.href));
    for (const kin of answer.related) {
      const { pathname, searchParams } = new URL(kin.url);
      const palette = decodePalette(pathname.slice(1)) as Palette;
      expect(listedColors(palette, parseView(searchParams))).toEqual(kin.colors);
    }
    const markdown = collectionMarkdown(doc, ORIGIN, answer);
    expect(markdown).toContain("- Color: `#ffc0cb` `rgb(255 192 203)` `hsl(349.5 100% 87.6%)`");
    for (const kin of answer.related)
      expect(markdown).toContain(
        `](${kin.url}): ${kin.colors.map(hex => `\`${hex}\``).join(" ")}\n`
      );
    expect(collectionJson(doc, ORIGIN, null, answer).color).toEqual(answer);

    expect(await collectionColor("sunset-gradients")).toBeNull();
    expect(collectionMarkdown({ ...doc, slug: "sunset-gradients" }, ORIGIN)).not.toContain(
      "Shades"
    );
  });
});

describe("the color a public read brings", () => {
  test("is read where it is whole, and one an older build wrote never fails the page", async () => {
    const { related } = (await collectionColor("pink-gradients"))!;
    const read = (color?: unknown) =>
      v.parse(CollectionDocumentSchema, {
        ...doc,
        visibility: "public",
        owner: { kind: "agent", name: null },
        saves: 0,
        createdAt: 1,
        items,
        ...(color ? { color } : {})
      }).color;
    expect(read({ hex: "#ffc0cb", related })).toEqual({ related });
    // before 28 Dec 2026 an answer gave the color's codes alone
    expect(read({ name: "pink", hex: "#ffc0cb", rgb: "rgb(255 192 203)" })).toEqual({});
    expect(read()).toBeUndefined();
  });
});

describe("the strips' markup", () => {
  const named = (code: string) => `Copy ${code}`;
  const styles = { strip: "strip", name: "name", bars: "bars", bar: "bar" };
  test("says each code as text, named by its press, white where white reads better, from one Tab stop", () => {
    const html = stripsHtml(
      [
        { name: "Dusk", href: "/kA", hexes: ["#ffffff", "#000000"] },
        { name: "Dawn", href: "/kB", rel: "nofollow", hexes: ["#ffc0cb"] }
      ],
      "hex",
      named,
      styles
    );
    expect(html.match(/<li /g)).toHaveLength(2);
    expect(html.match(/tabindex="0"/g)).toHaveLength(1);
    expect(html.indexOf('tabindex="0"')).toBeLessThan(html.indexOf("#ffffff"));
    expect(html).toContain(
      'data-dark style="--c:#000000" aria-label="Copy #000000"><span>#000000</span>'
    );
    expect(html).not.toContain('data-dark style="--c:#ffffff"');
    expect(html).toContain('<a class="name" href="/kB" rel="nofollow">Dawn</a>');
    expect(
      stripsHtml([{ name: "Dawn", href: "/kB", hexes: ["#ffc0cb"] }], "rgb", named, styles)
    ).toContain('aria-label="Copy rgb(255 192 203)"><span>rgb(255 192 203)</span>');
    // the longest spelling alone is set smaller, strip by strip
    expect(html).not.toContain("data-long");
    expect(
      stripsHtml([{ name: "Dawn", href: "/kB", hexes: ["#ffc0cb"] }], "oklch", named, styles)
    ).toMatch(/^<li class="strip" data-long>.*<span>oklch\(86\.77% 0\.0735 7\.09\)<\/span>/);
  });
  test("holds a person's title as words, whatever they typed", () => {
    const html = stripsHtml(
      [{ name: `<img src=x onerror="alert(1)"> & "co"`, href: `/k"><script>`, hexes: ["#ffffff"] }],
      "hex",
      named,
      styles
    );
    expect(html).not.toMatch(/<img|<script/);
    expect(html).toContain("&#60;img src=x onerror=&#34;alert(1)&#34;&#62; &#38; &#34;co&#34;</a>");
    expect(html).toContain('href="/k&#34;&#62;&#60;script&#62;"');
  });
});
