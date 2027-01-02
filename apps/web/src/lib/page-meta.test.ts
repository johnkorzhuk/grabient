import { decodePalette } from "@grabient/engine";
import { COLOR_NAMES } from "@grabient/engine/colornames.data.ts";
import { EFFECTS, type Effect, type EffectKind, parseEffect } from "@grabient/engine/effect.ts";
import { KIT_WORDS } from "@grabient/engine/kit/names.ts";
import { linkWidth, TITLE_LINK } from "@grabient/engine/name.ts";
import { namedColor } from "@grabient/engine/named-colors.ts";
import { parseView, type View } from "@grabient/engine/view.ts";
import {
  addCatalog,
  type Catalog,
  delocalizePath,
  LOCALES,
  type Locale,
  setLocaleSource,
  translate
} from "@grabient/i18n";
import { buildCatalogs } from "@grabient/i18n/vite.ts";
import { afterAll, beforeAll, beforeEach, describe, expect, test, vi } from "vitest";
import golden from "./fixtures/page-meta.json" with { type: "json" };
import type { RisingFrame } from "./orders.ts";
import {
  ABOUT_CARDS,
  aboutCard,
  clipWords,
  DESCRIPTION_MAX,
  examplesPath,
  heading,
  headOf,
  type Page,
  type PageMeta,
  type PaletteView,
  PRODUCTION_ORIGIN,
  pageMeta,
  paletteAddress,
  paletteFacts,
  relTo,
  setOriginSource,
  siteOrigin
} from "./page-meta.ts";

for (const [locale, file] of buildCatalogs())
  addCatalog(locale, JSON.parse(file.source) as Catalog);
let current: Locale = "en";
setLocaleSource(() => current);
beforeEach(() => {
  current = "en";
});

type Facts = {
  /** each in the view its card links: the default unless named */
  items?: ({ seed: string } & Partial<PaletteView>)[];
  collections?: { slug: string; title: string }[];
  collection?: Extract<Page, { kind: "collection" }>["collection"];
  title?: string;
  description?: string;
  /** the view a palette was saved in, which its written words describe: the address's own where words are written
      and none is named */
  saved?: PaletteView;
  heldBy?: { slug: string; title: string }[];
  staticOg?: boolean;
  robots?: string;
  path?: string;
};
const FIXED: Record<string, Page["kind"]> = {
  "/gradient-generator": "generator",
  "/about": "about",
  "/bindings": "bindings",
  "/mcp-server": "mcp",
  "/newsletter": "newsletter",
  "/privacy": "privacy",
  "/terms": "terms",
  "/contact": "contact",
  "/login": "login",
  "/connect": "connect",
  "/settings": "settings"
};

/** A page as its route would describe it, from an address and the facts its data brought. */
function pageOf(address: string, facts: Facts = {}): Page {
  const url = new URL(address, PRODUCTION_ORIGIN);
  const query = url.searchParams.get("q") ?? undefined;
  const page = Number(url.searchParams.get("page") ?? 1);
  const limit = url.searchParams.has("limit") ? Number(url.searchParams.get("limit")) : undefined;
  const [first, second, third] = url.pathname.split("/").slice(1);
  const common = {
    robots: facts.robots,
    palettes: facts.items?.map(item => paletteAddress(item.seed, item)),
    collections: facts.collections
  };
  const order = second === "rising" ? "rising" : "popular";
  const frame = third as RisingFrame | undefined;
  if (url.pathname === "/") return { kind: "home", query, page, ...common };
  if (first === "palettes" && second === "saved") return { kind: "saved", query, ...common };
  if (first === "palettes") {
    return query
      ? { kind: "search", query, order, frame, page, limit, ...common }
      : { kind: "list", order, frame, page, limit, ...common };
  }
  if (first === "collections" && second === "saved") {
    return { kind: "own-collections", query, page, limit, ...common };
  }
  if (first === "collections") {
    return { kind: "collections", order, frame, query, page, limit, ...common };
  }
  if (url.pathname in FIXED) return { kind: FIXED[url.pathname], ...common } as Page;
  if (first === "unsubscribe") return { kind: "unsubscribe" };
  const palette = decodePalette(first);
  if (palette && !second) {
    const parsed = parseView(url.searchParams);
    const view = { ...parsed, steps: Math.max(parsed.steps, palette.anchors.length) };
    const effect = parseEffect(url.searchParams);
    const words = !!(facts.title || facts.description);
    // words are written only for a palette something saved
    const saved = facts.saved ?? (words ? view : undefined);
    const written =
      words && saved
        ? {
            title: facts.title?.replace(/ \| Grabient$/, "") ?? "",
            description: facts.description,
            view: saved
          }
        : undefined;
    return {
      kind: "palette",
      seed: first,
      palette,
      view,
      ...(saved ? { saved } : {}),
      ...(effect ? { effect } : {}),
      written,
      heldBy: facts.heldBy,
      ...common
    };
  }
  if (/^[a-z0-9-]+$/.test(first) && (!second || second === "rising") && !third) {
    return { kind: "collection", slug: first, order, collection: facts.collection, ...common };
  }
  return { kind: "notfound", path: facts.path ?? address };
}

const summary = (meta: PageMeta) => ({
  title: meta.title,
  description: meta.description,
  canonical: meta.canonical,
  robots: meta.robots,
  image: meta.image,
  imageAlt: meta.imageAlt,
  ...(meta.themeColor ? { themeColor: meta.themeColor } : {}),
  ...(meta.markdown ? { markdown: meta.markdown } : {}),
  alternates: meta.alternates
    ? `${meta.alternates.length} (${meta.alternates.map(alt => alt.hreflang).join(" ")})`
    : null,
  structuredData: meta.structuredData.map(data => data["@type"])
});

describe("every page's metadata, as grabient.com serves it", () => {
  /* the day the golden file was read on, for the one picture that turns with the day: About's card */
  beforeAll(() => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(Date.UTC(2026, 9, 25, 12));
  });
  afterAll(() => {
    vi.useRealTimers();
  });
  test.each(golden.map(row => [`${row.locale} ${row.path}`, row] as const))("%s", (_, row) => {
    current = row.locale as Locale;
    const { locale, path, facts, descriptionLength, stagingRobots, factsSent, icon, ...expected } =
      row as typeof row & { themeColor?: string; markdown?: string };
    const meta = pageMeta(pageOf(path, facts as Facts), PRODUCTION_ORIGIN);
    // the title says what the page says: an address that is no page is a page that isn't found
    if (expected.title === "Palette not found | Grabient")
      expected.title = "Page not found | Grabient";
    // no build draws cards ahead now: every palette's card is drawn once at /api/og and kept
    if ((facts as Facts).staticOg)
      expected.image = expected.image.replace(/\/og\/k4\/(\w+)\.png$/, "/api/og?seed=$1&v=k4");
    expect(summary(meta)).toEqual(expected);
    expect(meta.description.length).toBe(descriptionLength);
  });
});

describe("About's share card", () => {
  const DAY = 86_400_000;
  const midnight = Date.UTC(2026, 9, 25);
  test("turns at midnight UTC, a new card each day until it comes round again", () => {
    const week = Array.from({ length: ABOUT_CARDS + 1 }, (_, i) => aboutCard(midnight + i * DAY));
    expect(new Set(week.slice(0, ABOUT_CARDS)).size).toBe(ABOUT_CARDS);
    expect(week[ABOUT_CARDS]).toBe(week[0]);
    expect(aboutCard(midnight + DAY - 1)).toBe(week[0]);
    expect(week.every(card => /^\/about-[1-9]\d*\.png\?v=\d+$/.test(card))).toBe(true);
  });
  test("is the page's picture on the day it is asked for", () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    try {
      vi.setSystemTime(midnight + 3 * DAY);
      const meta = pageMeta(pageOf("/about"), PRODUCTION_ORIGIN);
      expect(meta.image).toBe(`${PRODUCTION_ORIGIN}${aboutCard(midnight + 3 * DAY)}`);
    } finally {
      vi.useRealTimers();
    }
  });
});

describe("only grabient.com is indexed", () => {
  const hosts = [
    "https://staging.grabient.com",
    "https://seo-grabient-staging.jkorzhuk.workers.dev",
    "http://localhost:5173"
  ];
  test.each(hosts)("%s says noindex,nofollow on every page and names no other language", origin => {
    for (const row of golden) {
      current = row.locale as Locale;
      const meta = pageMeta(pageOf(row.path, row.facts as Facts), origin);
      expect([row.path, meta.robots]).toEqual([row.path, "noindex,nofollow"]);
      expect(meta.alternates).toBeUndefined();
      expect(meta.canonical.startsWith(`${origin}/`)).toBe(true);
    }
  });
});

describe("descriptions", () => {
  /* the site's own pages, and the later pages of its lists */
  const own = [
    "/",
    "/palettes",
    "/palettes/rising",
    "/collections",
    "/collections/rising",
    "/gradient-generator",
    "/about",
    "/bindings",
    "/mcp-server",
    "/newsletter",
    "/contact",
    "/privacy",
    "/terms"
  ];
  const later = [
    "/?page=2",
    "/?page=3",
    "/palettes?page=2",
    "/palettes?page=12",
    "/palettes/rising?page=2",
    "/collections?page=2",
    "/collections/rising?page=2",
    "/palettes?q=blue&page=2"
  ];
  /* palettes as agents wrote them on staging: short, two sentences, one long sentence, and two given the same words */
  const twin =
    "This palette moves from dark gray to gray. It steadily lightens across a narrow lightness range, combining near-neutral color with gentle contrast.";
  const palettes: [string, Facts][] = [
    ["/kS7Q8Yy5S_SChv0", {}],
    [
      "/kUVWLxQ8zCNfDRHtP8cA",
      {
        description:
          "The Plum, crimson and ochre neon palette brings together magenta, red, and gold."
      }
    ],
    [
      "/kUYS-nyUXCl-3PT1NLqg",
      {
        description:
          "The Teal and cobalt blue color palette brings together blue and teal. The colors span a broad lightness range, combining strong color with clear contrast."
      }
    ],
    [
      "/kW8DU9dAhDG8NTZrIEFZyg_Y",
      {
        description:
          "The Cream, near-black and teal color palette brings together pale yellow, light yellow, orange, red, dark red, black, teal, and green tones."
      }
    ],
    ["/kSMQbGJYI_q4CwC", { description: twin }],
    ["/kSLAXFowI_6oDQA", { description: twin }]
  ];
  const collection = (description: string, count = 25, title = "Ocean gradients"): Facts => ({
    collection: { title, description, tags: [], count, createdAt: 0, updatedAt: 0 }
  });
  const collections: [string, Facts][] = [
    ["/ocean-gradients", collection("")],
    ["/ocean-gradients-2", collection("", 1, "Ocean gradients 2")],
    [
      "/cyan-gradients",
      collection(
        "Cyan-centered ramps combine turquoise water, clear sky blue, cool mist, and deeper blue endpoints.",
        16
      )
    ],
    [
      "/navy-and-gold",
      collection(
        "Deep navy and midnight blue run through muted teal and plum into amber, ochre, and pale gold highlights.",
        18
      )
    ],
    [
      "/liminal-hours",
      collection(
        "Twenty gradients for the in-between moments: blue hour, fog lifting, the last light on a lake, neon rain. Ordered loosely from before dawn through the deepest night.",
        21
      )
    ],
    [
      "/theater",
      collection(
        "Crimson drapery, red roses, burnished gilt, candlelit cream, jewel-toned costumes, and cabaret-dark shadows shape opulent vintage-theater palettes for dramatic gatherings."
      )
    ]
  ];
  const pages: [string, Facts][] = [
    ...own.map(path => [path, {}] as [string, Facts]),
    ...later.map(path => [path, {}] as [string, Facts]),
    ["/palettes?q=blue", {}],
    ["/palettes?q=warm+sunset", {}],
    ...palettes,
    ...collections
  ];
  const describe = (path: string, facts: Facts = {}) =>
    pageMeta(pageOf(path, facts), PRODUCTION_ORIGIN).description;

  test("every page in every language fits 160 characters and says what no other page says; in English at least 120", () => {
    for (const locale of LOCALES) {
      current = locale;
      const seen = new Map<string, string>();
      for (const [path, facts] of pages) {
        const text = describe(path, facts);
        expect(text.length, `${locale} ${path}: ${text}`).toBeLessThanOrEqual(DESCRIPTION_MAX);
        expect(seen.get(text), `${locale}: ${path} says what another page says`).toBeUndefined();
        seen.set(text, path);
        if (locale === "en") expect(text.length, `${path}: ${text}`).toBeGreaterThanOrEqual(120);
      }
    }
  });

  test("every language says each of the site's own pages whole", () => {
    for (const path of own) {
      const english = describe(path);
      for (const locale of LOCALES) {
        const text = translate(locale, english);
        expect(text.length, `${locale} ${path}: ${text}`).toBeLessThanOrEqual(DESCRIPTION_MAX);
      }
    }
  });

  test("a palette says its words, then its colors from end to end", () => {
    const [first, second] = ["/kSMQbGJYI_q4CwC", "/kSLAXFowI_6oDQA"].map(path =>
      describe(path, { description: twin })
    );
    for (const text of [first, second]) {
      expect(text.startsWith("This palette moves from dark gray to gray. #")).toBe(true);
    }
    expect(first).not.toBe(second);
    expect(describe(...palettes[1])).toMatch(
      /^The Plum, crimson and ochre neon palette brings together magenta, red, and gold\. (#[0-9a-f]{6}, )+#[0-9a-f]{6}\. Edit and export CSS, SVG, PNG or a shader\.$/
    );
    const own = describe("/kS7Q8Yy5S_SChv0");
    expect(own).toMatch(
      /^.+ palette with 7 colors\. (#[0-9a-f]{6}, )+#[0-9a-f]{6}\. Edit and export CSS, SVG, PNG or a shader\.$/
    );
    const hexes = own.match(/#[0-9a-f]{6}/g)!;
    expect([hexes[0], hexes.at(-1)]).toEqual(["#f6e4e0", "#46070b"]);
  });

  test("a collection says its words, then what it holds while that fits; one with none, its title", () => {
    const by = (path: string) => describe(...collections.find(([at]) => at === path)!);
    /* a collection of one color leads with its codes */
    expect(by("/cyan-gradients")).toBe(
      "#00ffff, rgb(0 255 255). Cyan-centered ramps combine turquoise water, clear sky blue, cool mist, and deeper blue endpoints. 16 color palettes and CSS gradients."
    );
    /* a public collection's description says its palettes come with their hex codes, which its page
       lists, in the sentence that says its gradients; where that has no room it says what it said, and a collection
       of gradients goes on saying so; its own words alone where they leave no room for either */
    expect(by("/liminal-hours")).toBe(
      "Twenty gradients for the in-between moments: blue hour, fog lifting, the last light on a lake, neon rain. 21 color palettes with hex codes and CSS gradients."
    );
    const told = (words: string, count = 25) =>
      describe("/cyber-monday-gradients", collection(words, count, "Cyber Monday gradients"));
    const short = "Electric blue and violet deals.";
    expect(told(short)).toBe(
      `${short} 25 color palettes with hex codes and CSS gradients. Open any palette to edit and export it.`
    );
    const long = `${"Neon blue, violet and magenta run into black, ".repeat(2)}with teal and lime stops.`;
    expect(long.length).toBeGreaterThan(108);
    expect(told(long)).toBe(`${long} 25 color palettes and CSS gradients.`);
    const whole = `${"Neon blue, violet and magenta run into black, ".repeat(3)}and stop.`;
    expect(told(whole)).toBe(whole);
    expect(by("/ocean-gradients")).toBe(
      "Ocean gradients: 25 color palettes and CSS gradients on Grabient. Open any palette to edit it, then copy CSS or export SVG and PNG."
    );
    expect(by("/theater").endsWith("…")).toBe(true);
  });

  test("a search for one color names its hex after the name and leads with its codes", () => {
    const meta = (address: string) => pageMeta(pageOf(address), PRODUCTION_ORIGIN);
    const burgundy = meta("/palettes?q=burgundy");
    expect(burgundy.title).toBe("Burgundy (#900020) gradients and color palettes | Grabient");
    expect(burgundy.description).toBe(
      "#900020, rgb(144 0 32). Explore burgundy gradients and color palettes, matched by color and mood. Edit any of them, then copy CSS or export SVG and PNG."
    );
    /* a hex alone is its own name */
    expect(meta("/palettes?q=%23800020").title).toBe(
      "#800020 gradients and color palettes | Grabient"
    );
    expect(
      meta("/palettes?q=%23800020").description.startsWith("#800020, rgb(128 0 32). Explore")
    ).toBe(true);
    /* so is a color in any other form, which keeps its case */
    const rgb = meta(`/palettes?q=${encodeURIComponent("rgb(128 0 32)")}`);
    expect(rgb.title).toBe("rgb(128 0 32) gradients and color palettes | Grabient");
    expect(rgb.description.startsWith("#800020, rgb(128 0 32). Explore rgb(128 0 32)")).toBe(true);
    expect(meta("/palettes?q=ff6600").title).toBe("ff6600 gradients and color palettes | Grabient");
    expect(meta("/palettes?q=sunset").title).toBe("Sunset gradients and color palettes | Grabient");
    expect(meta("/palettes?q=y2k").title).toBe("Y2k gradients and color palettes | Grabient");
  });

  test("a title of typed words is cut at a word to the room, its page and the site's name kept", () => {
    const words = "dreamy+pastel+sunset+over+the+ocean+with+soft+pink+clouds+and+gold";
    const title = (address: string) => pageMeta(pageOf(address), PRODUCTION_ORIGIN).title;
    expect(title(`/palettes?q=${words}`)).toBe(
      "Dreamy pastel sunset over the ocean with soft pink clouds… | Grabient"
    );
    expect(title(`/palettes?q=${words}&page=2`)).toBe(
      "Dreamy pastel sunset over the ocean with soft pink…, page 2 | Grabient"
    );
    for (const address of [
      `/palettes?q=${words}`,
      `/palettes?q=${words}&page=2`,
      `/collections?q=${words}`
    ]) {
      expect([address, title(address).length <= 70]).toEqual([address, true]);
    }
  });

  test("a public collection's title says its palettes come with their hex codes, after its own words, in every language", () => {
    const title = (slug: string, name: string, count = 15, more: Record<string, unknown> = {}) =>
      pageMeta(
        pageOf(`/${slug}`, {
          collection: { ...collection("", count, name).collection!, ...more }
        }),
        PRODUCTION_ORIGIN
      ).title;
    /* the collection's own words first, as its page ranks under them, then what the page holds */
    expect(title("gta-6-gradients", "GTA 6 gradients")).toBe(
      "GTA 6 gradients: 15 color palettes with hex codes | Grabient"
    );
    expect(title("ocean-gradients", "Ocean gradients", 1)).toBe(
      "Ocean gradients: 1 color palette with hex codes | Grabient"
    );
    /* a title that says palette itself is not told so twice */
    expect(title("soft-summer-color-palette", "Soft summer color palette", 18)).toBe(
      "Soft summer color palette: 18 palettes with hex codes | Grabient"
    );
    expect(title("wedding-color-palettes", "Wedding color palettes", 20)).toBe(
      "Wedding color palettes: 20 palettes with hex codes | Grabient"
    );
    /* where the count has no room, the codes alone; where neither has, the title as it was */
    expect(title("mid-century-modern-color-palette", "Mid century modern color palette", 16)).toBe(
      "Mid century modern color palette with hex codes | Grabient"
    );
    expect(title("colors-that-go-with-navy-blue", "Colors that go with navy blue", 17)).toBe(
      "Colors that go with navy blue: 17 color palettes | Grabient"
    );
    const long = "Sun bleached pool tiles of a motel in the high desert at noon";
    expect(title("sun-bleached", long)).toBe(
      "Sun bleached pool tiles of a motel in the high desert at… | Grabient"
    );
    /* a result's title link shows every one of them whole: each is measured as the link draws it, digits and all,
       so a title of wide letters keeps the form that fits ("Gummy candy swatches: 25 color palettes with hex codes"
       is 65 characters and 607px) */
    expect(title("gummy-candy-swatches", "Gummy candy swatches", 25)).toBe(
      "Gummy candy swatches: 25 color palettes | Grabient"
    );
    expect(title("dark-academia-color-palette", "Dark academia color palette", 24)).toBe(
      "Dark academia color palette with hex codes | Grabient"
    );
    for (const [slug, name] of [
      ["gta-6-gradients", "GTA 6 gradients"],
      ["soft-summer-color-palette", "Soft summer color palette"],
      ["dark-academia-color-palette", "Dark academia color palette"],
      ["gummy-candy-swatches", "Gummy candy swatches"],
      ["loden-wool-and-amber", "Loden wool and amber"],
      ["hunger-games-color-palette", "Hunger Games color palette"],
      ["wgsn-2027-swatches", "WGSN 2027 swatches"],
      ["shades-of-blue", "Shades of blue"]
    ])
      for (const count of [1, 9, 15, 24, 25, 100])
        expect(linkWidth(title(slug, name, count)), `${name} ${count}`).toBeLessThanOrEqual(
          TITLE_LINK
        );
    /* a title that says hex codes itself is not told so again */
    expect(title("gta-6-hex-codes", "GTA 6 hex codes")).toBe(
      "GTA 6 hex codes: 15 color palettes | Grabient"
    );
    expect(title("sunset-palettes-with-hex-codes", "Sunset palettes with hex codes")).toBe(
      "Sunset palettes with hex codes: 15 color palettes | Grabient"
    );
    /* a collection of one color says the color's own hex after its title, which leaves the count no room; a private
       collection's page lists no codes; an empty one has none to list; and another language keeps the title it has */
    expect(title("burgundy-swatches", "Burgundy swatches", 11)).toBe(
      "Burgundy swatches (#900020): 11 color palettes | Grabient"
    );
    expect(title("burgundy-swatches", "Burgundy color palette", 11)).toBe(
      "Burgundy color palette (#900020) with hex codes | Grabient"
    );
    expect(title("mine", "Mine", 15, { unlisted: true })).toBe(
      "Mine: 15 color palettes | Grabient"
    );
    expect(title("ocean-gradients", "Ocean gradients", 0)).toBe("Ocean gradients | Grabient");
    /* every language's title says so, in its own words: the fullest form that fits, then its shorter count, which a
       language of longer words or wider letters falls to, then the title it had */
    current = "de";
    expect(title("gta-6-gradients", "GTA 6 gradients")).toBe(
      "GTA 6 gradients: 15 Farbpaletten mit Hex-Codes | Grabient"
    );
    expect(title("fruehling", "Frühlings-Farbverläufe", 29)).toBe(
      "Frühlings-Farbverläufe: 29 Paletten mit Hex-Codes | Grabient"
    );
    expect(title("control", "Control-Resonant-Farbfelder", 21)).toBe(
      "Control-Resonant-Farbfelder: 21 Farbpaletten | Grabient"
    );
    current = "es";
    expect(title("gta-6-gradients", "Degradados de GTA 6")).toBe(
      "Degradados de GTA 6: 15 paletas con códigos hex | Grabient"
    );
    /* kana and Han draw an em wide in a result's title link, and are measured so */
    current = "ja";
    expect(title("gta-6-gradients", "GTA 6 グラデーション")).toBe(
      "GTA 6 グラデーション：15配色・カラーコード付き | Grabient"
    );
    expect(title("control", "Control Resonant のスウォッチ", 21)).toBe(
      "Control Resonant のスウォッチ：カラーパレット21件 | Grabient"
    );
    current = "zh-Hans";
    expect(title("spring", "春季渐变", 29)).toBe(
      "春季渐变：29 个配色方案（含十六进制色值） | Grabient"
    );
  });

  test("a collection of one color is titled in Spanish as Spanish searches ask for the color, with its shades", () => {
    const title = (slug: string, name: string, count: number, more: Record<string, unknown> = {}) =>
      pageMeta(
        pageOf(`/${slug}`, {
          collection: {
            title: name,
            description: "",
            tags: [],
            count,
            createdAt: 0,
            updatedAt: 0,
            ...more
          }
        }),
        PRODUCTION_ORIGIN
      ).title;
    current = "es";
    /* the word for color and the color's name lead, then its hex, the shades its page lists and its count, which says
       gradients for a collection of gradients */
    expect(title("gold-gradients", "Degradados dorados", 11)).toBe(
      "Color dorado (#ffd700): tonos y 11 degradados | Grabient"
    );
    expect(title("gold-swatches", "Muestras doradas", 8)).toBe(
      "Color dorado (#ffd700): tonos y 8 paletas | Grabient"
    );
    expect(title("navy", "Azul marino", 17)).toBe(
      "Color azul marino (#000080): tonos y 17 paletas | Grabient"
    );
    expect(title("red-gradients", "Degradados rojos", 1)).toBe(
      "Color rojo (#ff0000): tonos y 1 degradado | Grabient"
    );
    /* a long name leaves the shades no room, so the count follows the hex alone */
    expect(title("teal-gradients", "Degradados verde azulado", 14)).toBe(
      "Color verde azulado (#008080): 14 degradados | Grabient"
    );
    /* every color the site names, at any count, has the room to lead */
    const named = [
      ...COLOR_NAMES,
      "bronze",
      "burgundy",
      "copper",
      "coral",
      "cream",
      "emerald",
      "gold",
      "indigo",
      "jade",
      "mint",
      "orchid",
      "rose gold",
      "sage",
      "silver",
      "terracotta",
      "turquoise",
      "violet"
    ];
    for (const name of named)
      for (const kind of ["gradients", "swatches"]) {
        const slug = `${name.replace(/ /g, "-")}-${kind}`;
        if (namedColor(slug)?.name !== name) continue;
        for (const count of [1, 9, 25, 100])
          expect(title(slug, name, count), `${slug} ${count}`).toMatch(/^Color /);
      }
    /* a color the site has no name for, a private collection, an empty one and a collection of no one color keep the
       titles they had */
    expect(title("amber-gradients", "Degradados ámbar", 12)).not.toMatch(/^Color /);
    expect(title("gold-gradients", "Degradados dorados", 11, { unlisted: true })).toBe(
      "Degradados dorados (#ffd700): 11 paletas de colores | Grabient"
    );
    expect(title("gold-gradients", "Degradados dorados", 0)).toBe(
      "Degradados dorados (#ffd700) | Grabient"
    );
    expect(title("gta-6-gradients", "Degradados de GTA 6", 15)).toBe(
      "Degradados de GTA 6: 15 paletas con códigos hex | Grabient"
    );
    /* other languages keep the collection's own words first, as their searches ask */
    current = "zh-Hans";
    expect(title("gold-gradients", "金色渐变", 11)).toBe(
      "金色渐变 (#ffd700)：11 个配色（含 HEX 色值） | Grabient"
    );
    current = "en";
    expect(title("teal-gradients", "Teal gradients", 14)).toBe(
      "Teal gradients (#008080): 14 color palettes | Grabient"
    );
  });

  test("a list's later pages each say which page they are", () => {
    expect(describe("/palettes?page=2")).toBe(`${describe("/palettes")} Page 2.`);
    expect(describe("/collections/rising")).not.toBe(describe("/collections"));
  });

  test("words are cut after a sentence or a word, never inside one", () => {
    const words = "One sentence that is long enough to stand on its own. ".repeat(4);
    expect(clipWords(words)).toBe(
      "One sentence that is long enough to stand on its own. One sentence that is long enough to stand on its own."
    );
    const run = "word ".repeat(40);
    expect(clipWords(run)).toBe(`${"word ".repeat(32).trim()}…`);
    expect(clipWords("x".repeat(200))).toBe(`${"x".repeat(159)}…`);
  });
});

describe("a palette's written words", () => {
  const facts: Facts = {
    title: "Pastel candy shop | Grabient",
    description:
      "Soft candy colors stand in vertical bands, from blush through lilac to a pale mint.",
    saved: { style: "linearSwatches", steps: 9, angle: 90 }
  };
  const named = (address: string, of: Facts = facts) => {
    const page = pageOf(address, of);
    const meta = pageMeta(page, PRODUCTION_ORIGIN);
    const work = meta.structuredData.find(data => data["@type"] === "CreativeWork");
    return {
      heading: heading(page),
      title: meta.title,
      description: meta.description,
      name: work?.name,
      alternateName: work?.alternateName
    };
  };

  test("name its page as it was saved, what it is drawn as after the title and what its colors call it beside them, and describe it there", () => {
    expect(named("/kS7Q8Yy5S_SChv0?style=linearSwatches&steps=9&angle=45").heading).toBe(
      "Pastel candy shop color palette"
    );
    const own = named("/kS7Q8Yy5S_SChv0?style=linearSwatches&steps=9");
    expect(own).toMatchObject({
      heading: "Pastel candy shop color palette",
      title: "Pastel candy shop color palette | Grabient",
      name: "Pastel candy shop color palette",
      alternateName: expect.stringMatching(/^\S.* color palette$/)
    });
    expect(own.alternateName).not.toMatch(/candy/i);
    expect(own.description).toMatch(/^Soft candy colors stand in vertical bands/);
  });

  // John, 12 Nov 2026: "palettes with an ai generated title use that title"
  test.each([
    ["another style", "/kS7Q8Yy5S_SChv0?style=radialSwatches&steps=9", "radial palette"],
    ["other steps", "/kS7Q8Yy5S_SChv0?style=linearSwatches&steps=10", "color palette"],
    ["the default view", "/kS7Q8Yy5S_SChv0", "gradient"]
  ])(
    "name its page in %s too, by what it is drawn as there, and leave its description to its colors",
    (_, address, drawn) => {
      const other = named(address);
      expect(other.heading).toBe(`Pastel candy shop ${drawn}`);
      expect(other.title).toBe(`${other.heading} | Grabient`);
      expect(other.name).toBe(other.heading);
      expect(other.alternateName).toMatch(new RegExp(` ${drawn}$`));
      expect(other.alternateName).not.toMatch(/candy/i);
      expect(other.description).toMatch(/^.+ palette with \d+ colors\. #/);
    }
  );

  test("a title that ends by saying a form leaves the form to the view", () => {
    const old: Facts = { ...facts, title: "Pastel candy gradient | Grabient" };
    expect(named("/kS7Q8Yy5S_SChv0?style=linearSwatches&steps=9", old).heading).toBe(
      "Pastel candy color palette"
    );
    expect(named("/kS7Q8Yy5S_SChv0", old).heading).toBe("Pastel candy gradient");
    const said: Facts = { ...facts, title: "Candy shop color palette | Grabient" };
    expect(named("/kS7Q8Yy5S_SChv0?style=radialGradient", said).heading).toBe(
      "Candy shop radial gradient"
    );
  });

  test("stand at the one address its page names from every view: the view it was saved in", () => {
    const own = "https://grabient.com/kS7Q8Yy5S_SChv0?style=linearSwatches&steps=9";
    for (const address of [
      "/kS7Q8Yy5S_SChv0",
      "/kS7Q8Yy5S_SChv0?style=radialSwatches&steps=9&angle=30",
      "/kS7Q8Yy5S_SChv0?style=linearSwatches&steps=9&angle=45",
      "/kS7Q8Yy5S_SChv0?style=linearSwatches&steps=9"
    ]) {
      const meta = pageMeta(pageOf(address, facts), PRODUCTION_ORIGIN);
      const work = meta.structuredData.find(data => data["@type"] === "CreativeWork");
      expect([address, meta.canonical, work?.url]).toEqual([address, own, own]);
    }
    const there = pageOf("/kS7Q8Yy5S_SChv0?style=linearSwatches&steps=9", facts);
    expect(pageMeta(there, PRODUCTION_ORIGIN).title).toBe(
      "Pastel candy shop color palette | Grabient"
    );
  });

  test("name its page in English alone", () => {
    current = "fr";
    expect(named("/kS7Q8Yy5S_SChv0?style=linearSwatches&steps=9").heading).not.toMatch(/candy/i);
    expect(named("/kS7Q8Yy5S_SChv0").heading).not.toMatch(/candy/i);
  });
});

describe("the line under a palette's name", () => {
  const said = (address: string, facts: Facts = {}) =>
    paletteFacts(pageOf(address, facts) as Extract<Page, { kind: "palette" }>);
  const hex = "#[0-9a-f]{6}";
  const tail = String.raw`\. Edit and export CSS, SVG, PNG or a shader\.$`;

  test("says its style, its colors and the angle a linear or angular one turns to, then its colors from end to end", () => {
    expect(said("/kS7Q8Yy5S_SChv0")).toMatch(
      new RegExp(`^Linear gradient, 7 colors at 90°: (${hex}, ){6}${hex}${tail}`)
    );
    expect(said("/kS7Q8Yy5S_SChv0?style=angularSwatches&steps=13&angle=45")).toMatch(
      new RegExp(`^Angular swatches, 13 colors at 45°: (${hex}, ){4}${hex}${tail}`)
    );
    const radial = said("/kS7Q8Yy5S_SChv0?style=radialGradient&steps=8&angle=45");
    expect(radial).toMatch(new RegExp(`^Radial gradient, 8 colors: (${hex}, ){7}${hex}${tail}`));
    const hexes = said("/kS7Q8Yy5S_SChv0?steps=13").match(/#[0-9a-f]{6}/g) ?? [];
    expect([hexes[0], hexes.at(-1)]).toEqual(["#f6e4e0", "#46070b"]);
  });

  test("leads with its written words while it is drawn as it was saved, in English alone", () => {
    const facts: Facts = {
      description: "Soft candy colors stand in vertical bands.",
      saved: { style: "linearSwatches", steps: 9, angle: 90 }
    };
    expect(said("/kS7Q8Yy5S_SChv0?style=linearSwatches&steps=9&angle=45", facts)).toMatch(
      /^Soft candy colors stand in vertical bands\. Linear swatches, 9 colors at 45°: #/
    );
    expect(said("/kS7Q8Yy5S_SChv0?style=linearSwatches&steps=10", facts)).toMatch(
      /^Linear swatches, 10 colors at 90°: #/
    );
    const long = said("/kS7Q8Yy5S_SChv0?style=linearSwatches&steps=9", {
      ...facts,
      description:
        "Soft candy colors stand in vertical bands, from blush through lilac to a pale mint. Their light and quiet character suits packaging, invitations and a nursery's walls."
    });
    expect(long).toMatch(
      /^Soft candy colors stand in vertical bands, from blush through lilac to a pale mint\. Linear swatches, 9 colors at 90°: #/
    );
    current = "fr";
    expect(said("/kS7Q8Yy5S_SChv0?style=linearSwatches&steps=9", facts)).toMatch(
      /^Aplats linéaires, 9 couleurs à 90°\u202f: #/
    );
  });

  test("starts with a capital in every language that has them, and names the angle and the colors in each", () => {
    for (const locale of LOCALES) {
      current = locale;
      const text = said("/kS7Q8Yy5S_SChv0?style=angularSwatches&angle=45");
      expect(text[0], `${locale}: ${text}`).toBe(text[0].toLocaleUpperCase(locale));
      expect(text, locale).toMatch(/45°/);
      expect(text.match(/#[0-9a-f]{6}/g), locale).toHaveLength(7);
    }
  });
});

describe("a palette that plays an effect", () => {
  const SEED_PAGE = "/kS7Q8Yy5S_SChv0";
  /* the words each effect stands by in a title: the field effects' as the kit names them (kit/names.ts), so a field
     effect added there is titled by its own words here too */
  const WORDS: Record<EffectKind, string> = {
    glass: "fluted glass",
    blob: "blob",
    silk: "silk",
    rosette: "rosette",
    papercut: "papercut",
    strings: "strings",
    dimple: "dimple",
    aurora: "aurora",
    ...KIT_WORDS
  };
  /* the effects whose picture blends the palette's colors (engine/name.ts) */
  const BLENDS: readonly EffectKind[] = ["glass", "blob", "silk", "aurora"];
  const named = (address: string, facts: Facts = {}) => {
    const page = pageOf(address, facts);
    const meta = pageMeta(page, PRODUCTION_ORIGIN);
    const work = meta.structuredData.find(data => data["@type"] === "CreativeWork");
    return {
      heading: heading(page),
      title: meta.title,
      imageAlt: meta.imageAlt,
      line: paletteFacts(page as Extract<Page, { kind: "palette" }>),
      description: work?.description as string | undefined,
      alternateName: work?.alternateName as string | undefined
    };
  };

  test.each(EFFECTS)("is titled as the %s it plays, never by its palette's own style", kind => {
    const page = named(`${SEED_PAGE}?style=${kind}&angle=30`);
    const plain = named(SEED_PAGE).heading.replace(/ gradient$/, "");
    /* the effect in the style's place: one that blends the palette's colors as the gradient a search for such a
         look calls it, one that draws it as shapes of one color each by its own word alone */
    const words = BLENDS.includes(kind) ? `${WORDS[kind]} gradient` : WORDS[kind];
    expect(page.heading).toBe(`${plain} ${words}`);
    expect(page.title).toBe(`${page.heading} | Grabient`);
    /* its share card shows the effect, and its words say so, as the heading does; a gradient's card is its palette */
    expect(page.imageAlt).toBe(page.heading);
    expect(named(SEED_PAGE).imageAlt).toBe(`${plain} color palette`);
    expect(page.description).toMatch(new RegExp(`^${plain} ${words} with 7 colors: `));
    /* the style its editor keeps under the effect is never said, and the line under its name says the effect alone */
    for (const said of [page.heading, page.description])
      expect(said).not.toMatch(/linear|angular|radial|swatches|color palette/i);
    expect(page.line).not.toMatch(/gradient|swatches/i);
  });

  test("says the effect in the line under its name, with the angle that turns it, the blob's none", () => {
    const hex = "#[0-9a-f]{6}";
    expect(named(`${SEED_PAGE}?style=rosette&angle=23`).line).toMatch(
      new RegExp(`^Rosette, 7 colors at 23°: (${hex}, ){6}${hex}\\. Edit and export`)
    );
    expect(named(`${SEED_PAGE}?style=glass&angle=135`).line).toMatch(
      /^Fluted glass, 7 colors at 135°: /
    );
    expect(named(`${SEED_PAGE}?style=blob&shape=51`).line).toMatch(
      new RegExp(`^Blob, 7 colors: (${hex}, ){6}${hex}\\. Edit and export`)
    );
  });

  test("names an effect's page by the palette's written title, the effect after it, and by its colors beside it", () => {
    const facts: Facts = {
      title: "Pastel candy shop | Grabient",
      saved: { style: "linearGradient", steps: 7, angle: 90 }
    };
    expect(named(`${SEED_PAGE}?angle=90`, facts).heading).toBe("Pastel candy shop gradient");
    const silk = named(`${SEED_PAGE}?style=silk&angle=90`, facts);
    expect(silk.heading).toBe("Pastel candy shop silk gradient");
    expect(silk.title).toBe("Pastel candy shop silk gradient | Grabient");
    expect(silk.alternateName).toMatch(/ silk gradient$/);
    expect(silk.alternateName).not.toMatch(/candy/i);
    // an effect that blends nothing says its own word alone
    expect(named(`${SEED_PAGE}?style=rosette`, facts).heading).toBe("Pastel candy shop rosette");
  });

  test("reads its colors as the effect's own address does, whatever gradient its view keeps under it", () => {
    const BANDS = "/kWip242Lq_i9tQBYszteSW_Y";
    const page = pageOf(`${BANDS}?style=rosette`) as Extract<Page, { kind: "palette" }>;
    const kept = { ...page, view: { ...page.view, style: "angularSwatches" as const } };
    // the gradient the editor keeps reads its colors otherwise
    expect(heading(pageOf(`${BANDS}?style=angularSwatches`))).toBe(
      "Monochrome blue and light blue angular palette"
    );
    expect(heading(page)).toBe("Monochrome blue to light blue rosette");
    expect(heading(kept)).toBe(heading(page));
    expect(paletteFacts(kept)).toBe(paletteFacts(page));
    expect(pageMeta(kept, PRODUCTION_ORIGIN).title).toBe(pageMeta(page, PRODUCTION_ORIGIN).title);
  });

  test("links the effect's own Markdown, which names the effect", () => {
    expect(
      pageMeta(pageOf(`${SEED_PAGE}?style=rosette&angle=23&soft=12`), PRODUCTION_ORIGIN).markdown
    ).toBe(`${PRODUCTION_ORIGIN}${SEED_PAGE}.md?style=rosette&angle=23&soft=12`);
    expect(pageMeta(pageOf(`${SEED_PAGE}?angle=23`), PRODUCTION_ORIGIN).markdown).toBe(
      `${PRODUCTION_ORIGIN}${SEED_PAGE}.md?angle=23`
    );
  });

  test("says the effect in the reader's language", () => {
    current = "fr";
    expect(named(`${SEED_PAGE}?style=rosette`).heading).toMatch(/ en rosace$/);
    expect(named(`${SEED_PAGE}?style=papercut`).line).toMatch(/^Papier découpé, 7 couleurs à /);
    current = "de";
    expect(named(`${SEED_PAGE}?style=glass`).heading).toMatch(/, Riffelglas$/);
  });
});

describe("a palette's own address", () => {
  const canonical = (address: string) => pageMeta(pageOf(address), PRODUCTION_ORIGIN).canonical;

  test("is its default view where nothing saved it, its stop count never under its keyframes", () => {
    expect(canonical("/kS7Q8Yy5S_SChv0?style=radialSwatches&steps=9&angle=30")).toBe(
      "https://grabient.com/kS7Q8Yy5S_SChv0"
    );
    expect(canonical("/kc-zpNeqM_WwiupeubyU06-8nTP_DzcBvUdAQ?style=linearSwatches")).toBe(
      "https://grabient.com/kc-zpNeqM_WwiupeubyU06-8nTP_DzcBvUdAQ?steps=8"
    );
  });

  test("is the address a list's card links, which the list's structured data names", () => {
    const meta = pageMeta(
      pageOf("/palettes", {
        items: [
          { seed: "kS7Q8Yy5S_SChv0", style: "linearSwatches", steps: 9, angle: 45 },
          { seed: "kc-zpNeqM_WwiupeubyU06-8nTP_DzcBvUdAQ" }
        ]
      }),
      PRODUCTION_ORIGIN
    );
    const list = meta.structuredData.find(data => data["@type"] === "CollectionPage") as {
      mainEntity: { itemListElement: { url: string }[] };
    };
    expect(list.mainEntity.itemListElement.map(item => item.url)).toEqual([
      "https://grabient.com/kS7Q8Yy5S_SChv0?style=linearSwatches&steps=9&angle=45",
      "https://grabient.com/kc-zpNeqM_WwiupeubyU06-8nTP_DzcBvUdAQ?steps=8"
    ]);
  });
});

describe("structured data", () => {
  const typesOf = (meta: PageMeta) => meta.structuredData.map(data => data["@type"]);

  test("says the app is free on the home alone", () => {
    expect(typesOf(pageMeta(pageOf("/"), PRODUCTION_ORIGIN))).toEqual(["WebApplication"]);
    for (const address of ["/?page=2", "/?q=blue", "/palettes", "/about", "/kS7Q8Yy5S_SChv0"]) {
      const types = typesOf(pageMeta(pageOf(address), PRODUCTION_ORIGIN));
      expect([address, types.includes("WebApplication")]).toEqual([address, false]);
    }
  });

  test("names a collection's sheet as its page's image, while its link preview stays its card", () => {
    const collection = {
      title: "Ocean",
      description: "",
      tags: [],
      count: 12,
      createdAt: 1,
      updatedAt: 1_790_000_000_000
    };
    const items = [{ seed: "kS7Q8Yy5S_SChv0" }];
    const meta = pageMeta(pageOf("/ocean-gradients", { collection, items }), PRODUCTION_ORIGIN);
    const list = meta.structuredData.find(data => data["@type"] === "CollectionPage");
    expect([list?.image, meta.image]).toEqual([
      "https://grabient.com/ocean-gradients.png?t=1790000000000",
      "https://grabient.com/api/og/collection?slug=ocean-gradients&v=k4&t=1790000000000"
    ]);
    // an empty collection has no sheet: its card stands as its image
    const empty = pageMeta(
      pageOf("/ocean-gradients", { collection: { ...collection, count: 0 }, items }),
      PRODUCTION_ORIGIN
    );
    expect(empty.structuredData.find(data => data["@type"] === "CollectionPage")?.image).toBe(
      empty.image
    );
  });

  test("names the site a page is part of by its one WebSite", () => {
    current = "ja";
    const meta = pageMeta(
      pageOf("/palettes", { items: [{ seed: "kS7Q8Yy5S_SChv0" }] }),
      PRODUCTION_ORIGIN
    );
    const list = meta.structuredData.find(data => data["@type"] === "CollectionPage");
    expect(list?.isPartOf).toEqual({ "@id": "https://grabient.com/#website" });
    // another language's list names none of the palettes' pages, which are indexed in English alone
    expect(list?.mainEntity).toBeUndefined();
    current = "en";
    const english = pageMeta(
      pageOf("/palettes", { items: [{ seed: "kS7Q8Yy5S_SChv0" }] }),
      PRODUCTION_ORIGIN
    );
    expect(
      english.structuredData.find(data => data["@type"] === "CollectionPage")?.mainEntity
    ).toMatchObject({
      numberOfItems: 1
    });
    const work = pageMeta(pageOf("/kS7Q8Yy5S_SChv0"), PRODUCTION_ORIGIN).structuredData.find(
      data => data["@type"] === "CreativeWork"
    );
    expect(work?.isPartOf).toEqual([{ "@id": "https://grabient.com/#website" }]);
  });
});

describe("a link's rel", () => {
  const ja = (languages: string[]): Facts => ({
    collection: {
      title: "Ocean",
      description: "",
      tags: [],
      count: 3,
      createdAt: 0,
      updatedAt: 0,
      languages
    }
  });
  /* addresses as the site's links write them, in a language, with the facts a collection's page reads */
  const links: [string, Facts?][] = [
    ["/"],
    ["/?q=blue"],
    ["/?page=2"],
    ["/palettes"],
    ["/palettes?page=2"],
    ["/palettes/rising"],
    ["/palettes/rising/3m"],
    ["/palettes?q=blue"],
    ["/palettes?q=kS7Q8Yy5S_SChv0&style=linearSwatches"],
    ["/palettes/rising?q=blue"],
    ["/palettes/saved"],
    ["/collections"],
    ["/collections/rising"],
    ["/collections/rising/1y"],
    ["/collections?q=blue"],
    ["/collections/saved"],
    ["/kS7Q8Yy5S_SChv0?style=linearSwatches&steps=9"],
    ["/ocean-gradients"],
    ["/ocean-gradients/rising"],
    ["/gradient-generator"],
    ["/about"],
    ["/bindings"],
    ["/mcp-server"],
    ["/newsletter"],
    ["/privacy"],
    ["/terms"],
    ["/contact"],
    ["/login"],
    ["/connect"],
    ["/settings"],
    ["/unsubscribe/aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa"],
    ["/ja"],
    ["/ja/?page=2"],
    ["/ja/palettes"],
    ["/ja/palettes/rising"],
    ["/ja/palettes?q=blue"],
    ["/ja/collections"],
    ["/ja/kS7Q8Yy5S_SChv0"],
    ["/ja/ocean-gradients", ja(["ja", "de"])],
    ["/ja/ocean-gradients", ja([])],
    ["/de/ocean-gradients", ja(["ja"])],
    ["/ja/ocean-gradients/rising", ja(["ja"])],
    ["/ja/gradient-generator"],
    ["/ja/about"],
    ["/ja/privacy"],
    ["/ja/terms"],
    ["/ja/newsletter"],
    ["/ja/settings"]
  ];

  test("is nofollow exactly where production keeps the page it leads to out of the index", () => {
    for (const [address, facts] of links) {
      const { locale, path } = delocalizePath(address);
      current = locale;
      const { robots } = pageMeta(pageOf(path, facts), PRODUCTION_ORIGIN);
      expect([address, relTo(address, facts?.collection?.languages)]).toEqual([
        address,
        robots.startsWith("index") ? undefined : "nofollow"
      ]);
    }
  });

  test("leads a crawler past a page's files, and to a collection whose languages are not known", () => {
    for (const file of [
      "/kS7Q8Yy5S_SChv0.png?steps=9",
      "/kS7Q8Yy5S_SChv0.json",
      "/ocean-gradients.md"
    ])
      expect([file, relTo(file)]).toEqual([file, "nofollow"]);
    expect(relTo("/ja/ocean-gradients")).toBeUndefined();
    expect(relTo("/ja/@ada/warm-sunsets")).toBe("nofollow");
  });

  test("keeps a crawler out of a search by a palette, a page every palette would mint", () => {
    expect(relTo("/palettes?q=kS7Q8Yy5S_SChv0")).toBe("nofollow");
    expect(relTo("/palettes/rising?q=kS7Q8Yy5S_SChv0")).toBe("nofollow");
    expect(relTo("/palettes?q=blue")).toBeUndefined();
  });
});

describe("a page's limit and its canonical", () => {
  test("a list at another page size names that size; the default size names none", () => {
    const canonical = (address: string) => pageMeta(pageOf(address), PRODUCTION_ORIGIN).canonical;
    expect(canonical("/palettes?page=2&limit=48")).toBe(
      "https://grabient.com/palettes?page=2&limit=48"
    );
    expect(canonical("/palettes?page=2&limit=24")).toBe("https://grabient.com/palettes?page=2");
    expect(canonical("/palettes?q=blue&limit=96")).toBe(
      "https://grabient.com/palettes?q=blue&limit=96"
    );
    expect(canonical("/collections?page=2&limit=12")).toBe(
      "https://grabient.com/collections?page=2&limit=12"
    );
  });
});

describe("the head a route gives", () => {
  test("names every tag once, with the site's structured data before the page's", () => {
    const head = headOf(pageMeta(pageOf("/kS7Q8Yy5S_SChv0"), PRODUCTION_ORIGIN));
    const named = head.meta.flatMap(tag =>
      "name" in tag ? [tag.name] : "property" in tag ? [tag.property] : []
    );
    expect(new Set(named).size).toBe(named.length);
    expect(named).toEqual(
      expect.arrayContaining(["description", "robots", "og:url", "og:image:alt", "twitter:card"])
    );
    const data = head.meta.find(tag => "script:ld+json" in tag) as {
      "script:ld+json": { "@type": string }[];
    };
    expect(data["script:ld+json"].map(item => item["@type"])).toEqual([
      "WebSite",
      "Organization",
      "CreativeWork",
      "BreadcrumbList"
    ]);
    expect(head.links).toEqual([
      { rel: "canonical", href: "https://grabient.com/kS7Q8Yy5S_SChv0" },
      {
        rel: "alternate",
        type: "text/markdown",
        href: "https://grabient.com/kS7Q8Yy5S_SChv0.md",
        title: "This page as Markdown"
      }
    ]);
  });

  test("names the page in every language where each is indexed", () => {
    current = "ja";
    const head = headOf(pageMeta(pageOf("/palettes"), PRODUCTION_ORIGIN));
    const alternates = head.links.filter(link => "hreflang" in link);
    expect(alternates).toHaveLength(17);
    expect(alternates[7]).toEqual({
      rel: "alternate",
      hreflang: "ja",
      href: "https://grabient.com/ja/palettes"
    });
    expect(alternates.at(-1)).toEqual({
      rel: "alternate",
      hreflang: "x-default",
      href: "https://grabient.com/palettes"
    });
  });
});

describe("the origin a page's addresses name", () => {
  test("on the server, the deploy's own for the request", () => {
    setOriginSource(() => "https://staging.grabient.com");
    expect(siteOrigin()).toBe("https://staging.grabient.com");
    expect(pageMeta(pageOf("/about")).canonical).toBe("https://staging.grabient.com/about");
  });

  test("in the browser, the one the server wrote into the first page's canonical link, wherever the page is read", () => {
    let canonical: string | null = null;
    vi.stubGlobal("location", { origin: "https://www.grabient.com" });
    vi.stubGlobal("document", {
      querySelector: () => (canonical ? { getAttribute: () => canonical } : null)
    });
    // and on an iPhone from before iOS 17, which cannot be asked whether an address can be read
    vi.stubGlobal(
      "URL",
      class extends URL {
        static override canParse = undefined as never;
      }
    );
    try {
      // a page with no canonical yet names its own origin, and nothing is remembered
      expect(siteOrigin()).toBe("https://www.grabient.com");
      canonical = "https://grabient.com/ja/palettes";
      expect(siteOrigin()).toBe("https://grabient.com");
      canonical = "https://elsewhere.test/";
      expect(siteOrigin()).toBe("https://grabient.com");
    } finally {
      vi.unstubAllGlobals();
    }
  });
});

test("every kind of page, in every language, fits its description in 160 characters", () => {
  const P = decodePalette("kc-zpNeqM_WwiupeubyU06-8nTP_DzcBvUdAQ")!;
  const facts = {
    title: "A collection whose title runs long enough to fill a search result's line",
    description: "Every gradient a long winter night shows. ".repeat(6),
    tags: ["night", "winter"],
    count: 100,
    createdAt: 1,
    updatedAt: 2
  };
  const kinds = new Set<Page["kind"]>();
  const pages: Page[] = [
    { kind: "home" },
    { kind: "home", page: 999_999 },
    { kind: "home", query: "warm sunset gradients with a long tail of words", page: 12 },
    { kind: "home", query: "kS7Q8Yy5S_SChv0" },
    { kind: "list", order: "popular", page: 1_000_000 },
    { kind: "list", order: "rising", frame: "1y", page: 2 },
    { kind: "search", query: "x".repeat(100), order: "rising", frame: "3m", page: 40 },
    { kind: "search", query: "kc-zpNeqM_WwiupeubyU06-8nTP_DzcBvUdAQ", order: "popular" },
    { kind: "saved", query: "red", page: 3 },
    { kind: "collections", order: "popular", page: 10_000 },
    { kind: "collections", order: "rising", frame: "1y", query: "y".repeat(100) },
    { kind: "collections", order: "popular", query: "kS7Q8Yy5S_SChv0" },
    { kind: "own-collections", query: "blue", page: 2 },
    { kind: "collection", slug: "winter", order: "popular" },
    { kind: "collection", slug: "winter", order: "rising", collection: facts },
    {
      kind: "collection",
      slug: "winter",
      order: "popular",
      collection: { ...facts, description: "" }
    },
    {
      kind: "collection",
      slug: "@ada/winter",
      order: "popular",
      collection: { ...facts, unlisted: true }
    },
    {
      kind: "palette",
      seed: "kc-zpNeqM_WwiupeubyU06-8nTP_DzcBvUdAQ",
      palette: P,
      view: { style: "radialSwatches", steps: 100, angle: 360 }
    },
    {
      kind: "palette",
      seed: "kc-zpNeqM_WwiupeubyU06-8nTP_DzcBvUdAQ",
      palette: P,
      view: { style: "linearGradient", steps: 8, angle: 90 },
      written: {
        title: "Winter",
        description: facts.description,
        view: { style: "linearGradient", steps: 8, angle: 90 }
      }
    },
    ...(
      [
        "generator",
        "about",
        "bindings",
        "mcp",
        "newsletter",
        "privacy",
        "terms",
        "contact",
        "login",
        "connect",
        "unsubscribe",
        "settings"
      ] as const
    ).map(kind => ({ kind })),
    { kind: "notfound", path: `/${"z".repeat(300)}` },
    { kind: "legacy", path: "/_gH0gH0gH0gH0gH0gH0gPogPogPogAAgFNgKa" }
  ];
  for (const locale of LOCALES) {
    current = locale;
    for (const page of pages) {
      kinds.add(page.kind);
      const meta = pageMeta(page, PRODUCTION_ORIGIN);
      const label = `${locale} ${page.kind}: ${meta.description}`;
      expect(meta.description.length, label).toBeLessThanOrEqual(DESCRIPTION_MAX);
      expect(meta.title.length, label).toBeGreaterThan(0);
      // a later page keeps its own words before it says which page it is
      if ("page" in page && (page.page ?? 1) > 1) {
        const first = pageMeta({ ...page, page: 1 }, PRODUCTION_ORIGIN).description;
        const bare = (text: string) => text.replace(/[\u2068\u2069]/g, "");
        expect(bare(meta.description).startsWith(bare(first).slice(0, 20)), label).toBe(true);
      }
    }
  }
  expect(kinds.size).toBe(22);
});

describe("a palette's examples", () => {
  const SEED = "kS7Q8Yy5S_SChv0";
  const examples = (view: View, effect: Effect | null = null) =>
    pageMeta({ kind: "examples", seed: SEED, view, effect }, PRODUCTION_ORIGIN);
  const bands: View = { ...parseView(new URLSearchParams("style=linearSwatches&steps=9")) };

  test("stand at the palette's address and /examples alone, and are not indexed", () => {
    const meta = examples(bands);
    expect(meta.canonical).toBe(`https://grabient.com/${SEED}/examples`);
    expect(meta.robots).toBe("noindex,follow");
    expect(meta.title).toMatch(/^.+ examples \| Grabient$/);
    expect(meta.description).toMatch(
      /^Ways to use the .+ palette, each with the code that does it\.$/
    );
  });

  test("share the palette from edge to edge under the wordmark, as the hero shows it", () => {
    expect(examples(bands).image).toBe(
      `https://grabient.com/api/og?seed=${SEED}&v=k4&style=linearSwatches&steps=9&chips=off`
    );
    const glass = parseEffect(new URLSearchParams("style=glass&angle=135"));
    expect(examples({ ...bands, angle: 135 }, glass).image).toBe(
      `https://grabient.com/api/og?seed=${SEED}&v=k4&style=glass&angle=135`
    );
  });

  test("are the address the editor's sheet leads to, whatever the editor shows", () => {
    expect(examplesPath(SEED)).toBe(`/${SEED}/examples`);
  });
});
