import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";

vi.hoisted(() => Object.assign(globalThis, { __BUILD_ID__: "b1" }));

import { decodePalette, encodePalette } from "@grabient/engine";
import type { Env } from "@grabient/server/env.ts";
import { pausedBy } from "@grabient/server/flags/flags.ts";
import type { FlagName } from "@grabient/server/flags/names.ts";
import migrated from "../../data/legacy-k.json" with { type: "json" };
import links from "../../data/legacy-links.json" with { type: "json" };
import { CREDIT, PAGE } from "../lib/cache.ts";
import { drawnSearch, searchOf } from "../lib/route.ts";
import { cacheKey } from "./cache-keys.ts";
import { canonicalRedirect } from "./canonical.ts";
import { handle, misdeployed } from "./pipeline.ts";

/** The Cache API of one data center, in memory. */
function memoryCache() {
  const kept = new Map<string, { body: ArrayBuffer; init: ResponseInit }>();
  return {
    kept,
    async match(request: Request) {
      const hit = kept.get(request.url);
      return hit && new Response(hit.body, hit.init);
    },
    async put(request: Request, response: Response) {
      kept.set(request.url, {
        body: await response.arrayBuffer(),
        init: { status: response.status, headers: response.headers }
      });
    }
  };
}

let cache: ReturnType<typeof memoryCache>;
let asked: Request[];
const waits: Promise<unknown>[] = [];
const ctx = { waitUntil: (p: Promise<unknown>) => waits.push(p) } as unknown as ExecutionContext;
/** What the Worker counted, as Analytics Engine would hold it. */
let counted: string[];
/** A database whose every read answers that a palette was saved in `view` (a JSON array), or in none, and records the
    seed it was asked about. */
const savedIn = (view: string | null, read: string[] = []) => ({
  withSession: () => ({
    prepare: () => ({
      bind: (seed: string) => ({
        first: async () => {
          read.push(seed);
          return { saved: view };
        }
      })
    })
  })
});
const env = {
  DEPLOYMENT: "staging",
  DB: savedIn(null),
  USAGE: {
    writeDataPoint: (point: { blobs: string[] }) => void counted.push(point.blobs.join(" "))
  }
} as unknown as Env;

beforeEach(() => {
  cache = memoryCache();
  vi.stubGlobal("caches", { default: cache });
  asked = [];
  counted = [];
});

const page = (status = 200, headers: Record<string, string> = PAGE) =>
  new Response("<!DOCTYPE html><p>page</p>", {
    status,
    headers: { "Content-Type": "text/html; charset=utf-8", ...headers }
  });

/** The Worker's answer to `path`, with Start answering `app`'s way. */
async function get(
  path: string,
  init: RequestInit = {},
  app: (request: Request) => Response = () => page(),
  worker: Env = env
) {
  const response = await handle(
    new Request(`https://grabient.test${path}`, init),
    worker,
    ctx,
    async request => {
      asked.push(request);
      return app(request);
    }
  );
  await Promise.all(waits.splice(0));
  return response;
}
const location = (response: Response) =>
  response.headers.get("Location")?.replace("https://grabient.test", "");

test("grabient.com is answered only by the deploy made for it", async () => {
  expect(misdeployed({ DEPLOYMENT: "staging" }, "staging.grabient.com")).toBeNull();
  const production = {
    DEPLOYMENT: "production",
    PUBLIC_ORIGIN: "https://grabient.com",
    BETTER_AUTH_URL: "https://grabient.com"
  } as const;
  expect(misdeployed(production, "grabient.com")).toBeNull();
  expect(misdeployed({ ...production, PUBLIC_ORIGIN: undefined }, "www.grabient.com")).toBe(
    "PUBLIC_ORIGIN is unset, not https://grabient.com"
  );
  vi.spyOn(console, "error").mockImplementation(() => {});
  const response = await handle(new Request("https://grabient.com/"), env, ctx, async () => page());
  expect(response.status).toBe(503);
  expect(response.headers.get("Retry-After")).toBe("300");
  expect(await response.text()).toBe(
    'This deploy is not configured for grabient.com: DEPLOYMENT is "staging", not "production". Deploy with `cf deploy --mode production`.\n'
  );
  // counted as any answer the site could not give, so the owner's alert hears of it
  expect(counted).toEqual(["failure 503 page"]);
});

describe("a query in another order", () => {
  const as = (agent: string) => ({ headers: { "User-Agent": agent } });
  const GPT =
    "Mozilla/5.0 AppleWebKit/537.36 (KHTML, like Gecko; compatible; GPTBot/1.3; +https://openai.com/gptbot)";
  const SEED = "/kS7Q8Yy5S_SChv0";
  const sorted = `${SEED}?angle=45&steps=9&style=linearSwatches`;
  const own = `${SEED}?style=linearSwatches&steps=9&angle=45`;

  test("is the page itself to a crawler that sorts a query, drawn and kept once as the site's own order is", async () => {
    const drawn = await get(sorted, as(GPT));
    expect([drawn.status, drawn.headers.get("X-Grabient-Cache")]).toEqual([200, "MISS"]);
    expect(asked.map(request => request.url)).toEqual([`https://grabient.test${own}`]);
    for (const [path, init] of [
      [own, {}],
      [sorted, as("ChatGPT-User/1.0")]
    ] as const) {
      const kept = await get(path, init);
      expect([kept.status, kept.headers.get("X-Grabient-Cache")]).toEqual([200, "HIT"]);
    }
    expect((await get("/ja/palettes?page=2&q=blue%20sky", as(GPT))).status).toBe(200);
    expect(asked.at(-1)?.url).toBe("https://grabient.test/ja/palettes?q=blue+sky&page=2");
  });

  /* every query a page knows, in the site's own order: a gradient's view, each effect's settings, a soft and a grain, a
     list's words, page and size, and the browser's own words */
  test.each([
    `${SEED}?style=radialSwatches&steps=9&angle=45&soft=40&grain=20&size=1200x630&lock=hue&selection`,
    `${SEED}?style=glass&angle=30&soft=40&grain=20&size=1200x630&speed=2&fps=30&shape=7`,
    `${SEED}?style=blob&grain=20&speed=0.5&frost=0.5&shape=7&bg=%23101014`,
    `${SEED}?style=strata&angle=30&speed=0&steps=9&shape=7`,
    `${SEED}?style=strings&soft=5&shape=7&bg=%23f4efe6`,
    `${SEED}?style=dimple&angle=30&roam=1&zoom=1.5`,
    `${SEED}?style=aurora&angle=30&shape=7&path=line,10,20,30&bg=%23102030`,
    "/?q=ocean&style=silk&angle=30&grain=20&speed=0.5&page=2",
    "/palettes?q=blue+sky&style=glass&angle=30&soft=40&grain=20&size=1200x630&speed=2&page=2&limit=48&selection",
    "/palettes/rising/3m?style=blob&grain=20&frost=0.5&bg=%23101014&page=2",
    "/collections?q=ocean&style=linearSwatches&steps=9&angle=45&soft=40&page=2&limit=12",
    "/collections/rising/1y?style=dimple&angle=30&roam=1&zoom=1.5&page=2",
    "/ocean-depths?style=papercut&angle=30&soft=40&grain=20&speed=2",
    "/ocean-depths/rising?style=radialGradient&steps=9&angle=45&grain=20",
    "/ja/palettes?q=blue+sky&style=rosette&angle=30&grain=20&page=2"
  ])("serves a crawler %s however it sorts it", async own => {
    const [path, query = ""] = own.split("?");
    const byName = query.split("&").sort();
    for (const order of [byName, [...byName.slice(1), byName[0]]]) {
      const asks = `${path}?${order.join("&")}`;
      const sent = await get(asks);
      expect([sent.status, location(sent)]).toEqual([301, own]);
      const served = await get(asks, as(GPT));
      expect([served.status, location(served)]).toEqual([200, undefined]);
    }
    // drawn once, at the site's own order, for every order and for a browser
    expect(asked.map(request => request.url)).toEqual([`https://grabient.test${own}`]);
    expect((await get(own)).headers.get("X-Grabient-Cache")).toBe("HIT");
  });

  test.each([
    ["a browser", "Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/159.0.0.0 Safari/537.36"],
    [
      "a search engine that keeps an address as it is written",
      "Mozilla/5.0 (compatible; Googlebot/2.1)"
    ]
  ])("sends %s to the site's own order", async (_, agent) => {
    const response = await get(sorted, as(agent));
    expect([response.status, location(response)]).toEqual([301, own]);
  });

  test("counts an old link once, answered where it stands", async () => {
    const old = "/_gKtgN_gOugFdgGogIugCCgCcgBkgLWgJ6gI5?angle=0&steps=5&style=linearSwatches";
    expect((await get(old, as(GPT))).status).toBe(301);
    expect(counted.filter(point => point.startsWith("legacy"))).toEqual(["legacy fitted crawler"]);
  });

  test("still sends every crawler from an address that differs in more than order", async () => {
    const response = await get("/kS7Q8Yy5S_SChv0?angle=90&steps=9&style=linearSwatches", as(GPT));
    expect([response.status, location(response)]).toEqual([
      301,
      "/kS7Q8Yy5S_SChv0?style=linearSwatches&steps=9"
    ]);
  });
});

describe("the gradient generator's address", () => {
  test.each([
    ["/generator", "/gradient-generator"],
    ["/create?utm_source=x", "/gradient-generator?utm_source=x"],
    ["/gradient-maker", "/gradient-generator"],
    ["/css-gradient-generator", "/gradient-generator"],
    ["/ja/css-gradient", "/ja/gradient-generator"],
    // the gradient is the page's own to keep: no address of it holds one
    ["/gradient-generator?seed=kS7Q8Yy5S_SChv0", "/gradient-generator"]
  ])("%s leads to %s, for good", async (from, to) => {
    const response = await get(from);
    expect([response.status, location(response)]).toEqual([301, to]);
  });
});

describe("the language in the address", () => {
  test.each([
    ["/JA/palettes?page=2", "/ja/palettes?page=2"],
    ["/en/palettes", "/palettes"],
    ["/en", "/"],
    ["/ja/", "/ja"],
    ["/palettes/", "/palettes"],
    ["/about//", "/about"],
    ["/ja/palettes/?q=blue", "/ja/palettes?q=blue"]
  ])("%s is written %s", async (from, to) => {
    const response = await get(from);
    expect([response.status, location(response)]).toEqual([301, to]);
    expect(response.headers.get("Cache-Control")).toBe("no-store");
    expect(asked).toEqual([]);
  });

  test.each([
    "/ja/api/hot",
    "/ja/kS7Q8Yy5S_SChv0.png",
    "/api/hot/",
    "/ja/e/s/",
    "/_serverFn/abc",
    "/_serverFn/%3Cscript%3E",
    "/ja/_serverFn",
    "/assets/BackToTop-n5m7uyUr.js",
    "/assets/style-gone.css"
  ])("%s is 404 JSON", async path => {
    const response = await get(path);
    expect(response.status).toBe(404);
    expect(await response.json()).toEqual({ error: "Not found" });
    expect(asked).toEqual([]);
  });

  test.each(["//evil.example/", "//evil.example", "/\\evil.example/", "/ja//evil.example"])(
    "%s, with an empty first segment, is no address and fills no cache",
    async path => {
      const response = await get(path);
      expect([response.status, asked.length, cache.kept.size]).toEqual([404, 0, 0]);
    }
  );

  test("an edge key always names the request's own origin", () => {
    const url = new URL("https://grabient.test//evil.example/palettes");
    expect(cacheKey(url, url.pathname, "en")).toBe(
      "https://grabient.test//evil.example/palettes?__build=b1"
    );
  });

  test("Start's server functions, of which the app has none, are no address for any method", async () => {
    const posted = await get("/_serverFn/eyJ0ZXN0IjoxfQ", { method: "POST", body: "{}" });
    expect([posted.status, asked]).toEqual([404, []]);
  });
});

describe("an arrival's language", () => {
  const html = { Accept: "text/html", "Sec-Fetch-Mode": "navigate", "Sec-Fetch-Site": "none" };
  test("a browser asking for Japanese is sent there, before any cache", async () => {
    const response = await get("/palettes?q=blue", {
      headers: { ...html, "Accept-Language": "ja,en;q=0.8" }
    });
    expect([response.status, location(response)]).toEqual([302, "/ja/palettes?q=blue"]);
    expect(response.headers.get("Vary")).toBe("Accept-Language, Cookie");
    expect(cache.kept.size).toBe(0);
  });
  test("the language chosen in the menu wins over the browser's", async () => {
    const response = await get("/", {
      headers: { ...html, "Accept-Language": "ja", Cookie: "grabient-locale=fr" }
    });
    expect(location(response)).toBe("/fr");
  });
  test.each([
    ["a click inside the site", { "Sec-Fetch-Site": "same-origin" }],
    ["a crawler", { "User-Agent": "Mozilla/5.0 (compatible; Googlebot/2.1)" }],
    [
      "Naver's crawler",
      { "User-Agent": "Mozilla/5.0 (compatible; Yeti/1.1; +https://naver.me/spd)" }
    ],
    [
      "Yandex's on a phone",
      { "User-Agent": "Mozilla/5.0 (iPhone) (compatible; YandexMobileBot/3.0)" }
    ],
    ["a reader who chose English", { Cookie: "grabient-locale=en" }]
  ])("%s stays in English", async (_, headers) => {
    const response = await get("/palettes", {
      headers: { ...html, "Accept-Language": "ja", ...headers }
    });
    expect(response.status).toBe(200);
  });

  test("a crawler no list names stays in English too: only a browser says it navigates", async () => {
    const response = await get("/palettes", {
      headers: {
        Accept: "text/html",
        "Accept-Language": "ko",
        "User-Agent": "Mozilla/5.0 (compatible; SomeNewBot/1.0)"
      }
    });
    expect(response.status).toBe(200);
  });
});

test("the canonical rules: the first that knows an address decides, and the same address is no redirect", () => {
  const rules = [
    (address: string) => (address.startsWith("/k") ? address.replace("?steps=7", "") : null),
    () => "/never"
  ];
  expect(canonicalRedirect("/kAbc?steps=7", rules)).toBe("/kAbc");
  expect(canonicalRedirect("/kAbc", rules)).toBeNull();
  expect(canonicalRedirect("/about", rules)).toBe("/never");
  expect(canonicalRedirect("/about")).toBeNull();
});

test("a page whose query changes nothing the server draws stands at its path alone", async () => {
  // its frame reads the words a list is searched by, and the edge keeps it by its path
  for (const [address, to] of [
    ["/about?q=sunset", "/about"],
    ["/ja/privacy?selection&x=1", "/ja/privacy"],
    ["/newsletter?q=sea&utm_source=news", "/newsletter?utm_source=news"]
  ]) {
    const response = await get(address);
    expect([address, response.status, location(response)]).toEqual([address, 301, to]);
  }
  expect([asked, cache.kept.size]).toEqual([[], 0]);
});

describe("an old grabient.com link", () => {
  test.each([
    [
      "/_gQxgJrgI8f-cgENf8Gf3_f5vf1hgBDf-wgBu/edit?steps=9&angle=120",
      "/kY4mpDazO-mUuu_fuLqXU49dvVP6?steps=9&angle=120",
      "mapped"
    ],
    [
      "/LQBgdAjALAHANGAbBECoFZ6kgJldnCAZgRxhOyJwvChH3B3UTmwgE51XwUXt6IQA",
      "/kWiWqwzCq9lYquzeObz4Ma-w",
      "mapped"
    ],
    [
      "/HQVgDGA0od5TB86wIzAldnLdggZiOgDYSB2IA?ref=hackernoon.com&page=6&style=linearSwatches",
      "/_gH0gH0gH0gH0gH0gH0gPogPogPogAAgFNgKb?style=linearSwatches&ref=hackernoon.com",
      "fitted"
    ],
    ["/ja/_gQxgJrgI8f-cgENf8Gf3_f5vf1hgBDf-wgBu", "/ja/kY4mpDazO-mUuu_fuLqXU49dvVP6", "mapped"]
  ])("%s leads to %s", async (from, to, via) => {
    const response = await get(from);
    expect([response.status, location(response)]).toEqual([301, to]);
    expect(response.headers.get("Cache-Control")).toBe("no-store");
    expect(asked).toEqual([]);
    expect(counted).toEqual([`legacy ${via} reader`]);
  });

  test("that names no view lands on its palette's own address, the view it was saved in, which the database says", async () => {
    const read: string[] = [];
    const worker = { ...env, DB: savedIn('["linearSwatches",9,45]', read) } as unknown as Env;
    const own = "/kY4mpDazO-mUuu_fuLqXU49dvVP6?style=linearSwatches&steps=9&angle=45";
    for (const from of [
      "/_gQxgJrgI8f-cgENf8Gf3_f5vf1hgBDf-wgBu",
      "/_gQxgJrgI8f-cgENf8Gf3_f5vf1hgBDf-wgBu/edit?page=2",
      "/ja/_gQxgJrgI8f-cgENf8Gf3_f5vf1hgBDf-wgBu"
    ]) {
      const response = await get(from, {}, undefined, worker);
      expect([from, response.status, location(response)]).toEqual([
        from,
        301,
        from.startsWith("/ja/") ? `/ja${own}` : own
      ]);
    }
    expect(read).toEqual(Array(3).fill("kY4mpDazO-mUuu_fuLqXU49dvVP6"));
    // a view or a size the link names is the link's, and nothing is read for it
    const sized = await get(
      "/_gQxgJrgI8f-cgENf8Gf3_f5vf1hgBDf-wgBu?size=1200x630",
      {},
      undefined,
      worker
    );
    expect(location(sized)).toBe("/kY4mpDazO-mUuu_fuLqXU49dvVP6?size=1200x630");
    const viewed = await get(
      "/_gQxgJrgI8f-cgENf8Gf3_f5vf1hgBDf-wgBu?angle=30",
      {},
      undefined,
      worker
    );
    expect(location(viewed)).toBe("/kY4mpDazO-mUuu_fuLqXU49dvVP6?angle=30");
    expect(read).toHaveLength(3);
    // a read that fails leaves the palette's default view
    const logged = vi.spyOn(console, "error").mockImplementation(() => {});
    const failing = { ...env, DB: undefined } as unknown as Env;
    const unread = await get("/_gQxgJrgI8f-cgENf8Gf3_f5vf1hgBDf-wgBu", {}, undefined, failing);
    expect(location(unread)).toBe("/kY4mpDazO-mUuu_fuLqXU49dvVP6");
    expect(logged).toHaveBeenCalled();
    logged.mockRestore();
  });

  test("every id the maps hold leads to its palette's canonical address", () => {
    const maps: Record<string, string>[] = [migrated, links];
    let checked = 0;
    for (const map of maps) {
      for (const [id, seed] of Object.entries(map)) {
        const palette = decodePalette(seed);
        if (!palette) throw new Error(`${id} is mapped to ${seed}, which is no palette`);
        const steps = palette.anchors.length > 7 ? `?steps=${palette.anchors.length}` : "";
        expect([id, canonicalRedirect(`/${id}`)]).toEqual([
          id,
          `/${encodePalette(palette)}${steps}`
        ]);
        checked++;
      }
    }
    expect(checked).toBeGreaterThan(6000);
  });

  const OLD = "/_gH0gH0gH0gH0gH0gH0gPogPogPogAAgFNgKa";
  const FITTED = "/kYq5wTxGc3MlDuPtT7O58281NAs8";

  test("an old seed no map holds leads to the palette its colors fit, at its view, by a redirect the edge keeps across deploys", async () => {
    const crawler = { headers: { "User-Agent": "Mozilla/5.0 (compatible; Googlebot/2.1)" } };
    const answers = [
      await get(`${OLD}?style=angularGradient`),
      await get(`${OLD}?style=angularGradient`, crawler)
    ];
    expect(
      answers.map(response => [
        response.status,
        location(response),
        response.headers.get("Cache-Control"),
        response.headers.get("X-Grabient-Cache")
      ])
    ).toEqual([
      [301, `${FITTED}?style=angularGradient`, "public, max-age=86400", "MISS"],
      [301, `${FITTED}?style=angularGradient`, "public, max-age=86400", "HIT"]
    ]);
    expect([asked, [...cache.kept.keys()]]).toEqual([
      [],
      // kept by the fit's own key, which no deploy moves
      [`https://grabient.test${OLD}?__fit=1-k4&style=angularGradient`]
    ]);
    expect(counted).toEqual(["legacy fitted reader", "legacy fitted crawler"]);
  });

  test("in the request's language, from the one address of its seed and view", async () => {
    const japanese = await get(`/ja${OLD}`);
    expect([japanese.status, location(japanese)]).toEqual([301, `/ja${FITTED}`]);
    // its editor's address, and a query its page does not read, lead first to that address, which no cache keeps
    const edit = await get(`${OLD}/edit?page=2&angle=90&steps=5`);
    expect([edit.status, location(edit), edit.headers.get("Cache-Control")]).toEqual([
      301,
      `${OLD}?steps=5`,
      "no-store"
    ]);
    expect(asked).toEqual([]);
  });

  test("its old share card leads to the fitted palette's card at its view, kept by the seed and the view alone", async () => {
    const card = `/api/og?seed=${FITTED.slice(1)}&v=k4&style=angularGradient`;
    const answers = [
      await get(`/api/og?seed=${OLD.slice(1)}&v=16&style=angularGradient`),
      await get(`/api/og?style=angularGradient&junk=1&seed=${OLD.slice(1)}`)
    ];
    expect(
      answers.map(response => [
        response.status,
        location(response),
        response.headers.get("Cache-Control"),
        response.headers.get("X-Grabient-Cache")
      ])
    ).toEqual([
      [301, card, "public, max-age=86400", "MISS"],
      [301, card, "public, max-age=86400", "HIT"]
    ]);
    expect([asked, [...cache.kept.keys()]]).toEqual([
      [],
      [`https://grabient.test/api/og?__fit=1-k4&seed=${OLD.slice(1)}&style=angularGradient`]
    ]);
    // the card of an old seed a map holds is drawn by its route
    const png = () => new Response("png", { headers: { ...PAGE, "Content-Type": "image/png" } });
    await get("/api/og?seed=_gQxgJrgI8f-cgENf8Gf3_f5vf1hgBDf-wgBu&v=16", {}, png);
    expect(asked).toHaveLength(1);
  });

  /* A limiter whose day of fits is spent, and whose other limits have room: the site's ceilings count the page an
     unfitted link gets (ceiling.ts), and none of their sampled points is drawn here. */
  afterEach(() => vi.restoreAllMocks());
  const fitsSpent = () => {
    vi.spyOn(Math, "random").mockReturnValue(0.5);
    const answer = (refused: boolean) =>
      Response.json(
        { success: !refused, limit: 1, remaining: 0, reset: Date.now() / 1000 + 60, results: [] },
        { status: refused ? 429 : 200 }
      );
    const RATE_LIMITER = {
      idFromName: (name: string) => name,
      get: () => ({
        fetch: async (url: URL) =>
          answer(url.searchParams.getAll("type").includes("oldLinkFitDaily"))
      })
    };
    return { ...env, RATE_LIMITER } as unknown as Env;
  };

  test("one the Worker will not fit: its page is the app's, which the reader's browser fits, and its card the site's", async () => {
    // the site's day of fits is spent
    const worker = fitsSpent();
    const response = await get(OLD, {}, () => page(404), worker);
    expect([response.status, asked.length, cache.kept.size]).toEqual([404, 1, 0]);
    // a link preview of the old page shows the site's card for a few minutes, as for a card that is not drawn now
    const card = await get(`/api/og?seed=${OLD.slice(1)}&v=16`, {}, () => page(404), worker);
    expect([
      card.status,
      location(card),
      card.headers.get("Cache-Control"),
      card.headers.get("CDN-Cache-Control")
    ]).toEqual([302, "/grabient.png", "public, max-age=300", "no-store"]);
    expect([asked.length, cache.kept.size]).toEqual([1, 0]);
    expect(counted).toEqual([
      "legacy fitted reader",
      "limit oldLinkFitDaily site",
      "limit oldLinkFitDaily site"
    ]);
  });

  test("the app's page for one the Worker will not fit is kept by the build, and the next reader's asks no fit", async () => {
    const worker = fitsSpent();
    const answers = [
      await get(OLD, {}, () => page(), worker),
      await get(OLD, {}, () => page(), worker)
    ];
    expect(
      answers.map(response => [response.status, response.headers.get("X-Grabient-Cache")])
    ).toEqual([
      [200, "MISS"],
      [200, "HIT"]
    ]);
    expect([asked.length, [...cache.kept.keys()]]).toEqual([
      1,
      [`https://grabient.test${OLD}?__build=b1`]
    ]);
    expect(counted.filter(point => point.startsWith("limit"))).toEqual([
      "limit oldLinkFitDaily site"
    ]);
  });
});

describe("the edge cache", () => {
  test("keeps a public page and answers the next request from it", async () => {
    const first = await get("/about");
    expect(first.headers.get("X-Grabient-Cache")).toBe("MISS");
    const second = await get("/about?utm_source=news");
    expect(second.headers.get("X-Grabient-Cache")).toBe("HIT");
    expect(second.headers.get("Cache-Control")).toBe("public, max-age=0, must-revalidate");
    expect(await second.text()).toBe("<!DOCTYPE html><p>page</p>");
    expect(asked).toHaveLength(1);
    expect([...cache.kept.keys()]).toEqual(["https://grabient.test/about?__build=b1"]);
  });

  test("keys a page by its language and by what the server draws", async () => {
    await get("/palettes?page=2&selection");
    await get("/ja/palettes?page=2&selection");
    expect([...cache.kept.keys()]).toEqual([
      "https://grabient.test/palettes?__build=b1&page=2",
      "https://grabient.test/ja/palettes?__build=b1&page=2"
    ]);
  });

  test.each([
    ["/palettes", { q: "sea", page: "2", selection: "" }],
    ["/kS7Q8Yy5S_SChv0", { style: "radialSwatches", lock: "hue", unlock: "chroma", selection: "" }]
  ])("keeps one document for %s at every address its route draws alike", async (path, search) => {
    const landed = { ...search, utm_source: "news", gclid: "x" };
    expect((await get(path + searchOf(landed))).status).toBe(200);
    const alike = path + searchOf(drawnSearch(landed));
    const drawn = await get(canonicalRedirect(alike) ?? alike);
    expect([drawn.headers.get("X-Grabient-Cache"), asked.length]).toEqual(["HIT", 1]);
  });

  test("keeps a palette's facts by its seed and the site's language they are asked in", async () => {
    const facts = () => Response.json({ heldBy: [] }, { headers: PAGE });
    await get("/api/palette-facts?seed=kS7Q8Yy5S_SChv0&x=1", {}, facts);
    const again = await get("/api/palette-facts?x=2&seed=kS7Q8Yy5S_SChv0&lang=en", {}, facts);
    expect(again.headers.get("X-Grabient-Cache")).toBe("HIT");
    const unknown = await get("/api/palette-facts?seed=kS7Q8Yy5S_SChv0&lang=xx", {}, facts);
    expect(unknown.headers.get("X-Grabient-Cache")).toBe("HIT");
    await get("/api/palette-facts?lang=de&seed=kS7Q8Yy5S_SChv0", {}, facts);
    expect([...cache.kept.keys()]).toEqual([
      "https://grabient.test/api/palette-facts?__build=b1&seed=kS7Q8Yy5S_SChv0",
      "https://grabient.test/api/palette-facts?__build=b1&lang=de&seed=kS7Q8Yy5S_SChv0"
    ]);
  });

  test("keeps who a palette credits by its seed alone, in every language", async () => {
    const credit = () => Response.json({ credit: null }, { headers: CREDIT });
    await get("/api/palette-credit?seed=kS7Q8Yy5S_SChv0&lang=de", {}, credit);
    const again = await get("/api/palette-credit?x=2&seed=kS7Q8Yy5S_SChv0", {}, credit);
    expect(again.headers.get("X-Grabient-Cache")).toBe("HIT");
    expect([...cache.kept.keys()]).toEqual([
      "https://grabient.test/api/palette-credit?__build=b1&seed=kS7Q8Yy5S_SChv0"
    ]);
  });

  test("a HEAD reads what a GET kept and keeps no page itself, whose body a GET would miss", async () => {
    const miss = await get("/about", { method: "HEAD" });
    expect(miss.headers.get("X-Grabient-Cache")).toBe("MISS");
    expect(cache.kept.size).toBe(0);
    await get("/about");
    const hit = await get("/about", { method: "HEAD" });
    expect(hit.headers.get("X-Grabient-Cache")).toBe("HIT");
    expect(await hit.text()).toBe("");
  });

  test("answers 304 to a matching If-None-Match", async () => {
    await get("/about", {}, () => page(200, { ...PAGE, ETag: '"v1"' }));
    const response = await get("/about", { headers: { "If-None-Match": '"v1"' } });
    expect(response.status).toBe(304);
  });

  test.each([
    ["an error", () => page(404)],
    ["a cookie", () => page(200, { ...PAGE, "Set-Cookie": "a=1" })],
    ["a Vary", () => page(200, { ...PAGE, Vary: "Cookie" })],
    ["no lifetime", () => page(200, {})],
    ["a private answer", () => page(200, { "Cache-Control": "private, max-age=60" })]
  ])("never keeps %s", async (_, app) => {
    await get("/about", {}, app);
    await get("/about", {}, app);
    expect(cache.kept.size).toBe(0);
    expect(asked).toHaveLength(2);
  });

  const moved = () =>
    new Response(null, {
      status: 301,
      headers: {
        Location: "/kS7Q8Yy5S_SChv0",
        "Cache-Control": "public, max-age=86400",
        "CDN-Cache-Control": "max-age=2592000"
      }
    });

  test("keeps a permanent redirect that names its lifetime, and gives the browser its own", async () => {
    const answers = [await get("/about", {}, moved), await get("/about", {}, moved)];
    expect(
      answers.map(response => [
        response.status,
        location(response),
        response.headers.get("Cache-Control"),
        response.headers.get("X-Grabient-Cache")
      ])
    ).toEqual([
      [301, "/kS7Q8Yy5S_SChv0", "public, max-age=86400", "MISS"],
      [301, "/kS7Q8Yy5S_SChv0", "public, max-age=86400", "HIT"]
    ]);
    expect(asked).toHaveLength(1);
  });

  test("keeps a permanent redirect a HEAD asked for too, which has no body a GET could miss", async () => {
    // a link checker asks with a HEAD first
    const answers = [
      await get("/about", { method: "HEAD" }, moved),
      await get("/about", {}, moved)
    ];
    expect(
      answers.map(response => [
        response.status,
        location(response),
        response.headers.get("Cache-Control"),
        response.headers.get("X-Grabient-Cache")
      ])
    ).toEqual([
      [301, "/kS7Q8Yy5S_SChv0", "public, max-age=86400", "MISS"],
      [301, "/kS7Q8Yy5S_SChv0", "public, max-age=86400", "HIT"]
    ]);
    expect([asked.length, [...cache.kept.keys()]]).toEqual([
      1,
      ["https://grabient.test/about?__build=b1"]
    ]);
  });

  test("keeps every address of one file under one key, which no stray parameter enters", async () => {
    const png = () => new Response("png", { headers: { ...PAGE, "Content-Type": "image/png" } });
    await get("/api/png?seed=kS7Q8Yy5S_SChv0&junk=1", {}, png);
    const beside = await get("/kS7Q8Yy5S_SChv0.png?amp;junk=2", {}, png);
    expect(beside.headers.get("X-Grabient-Cache")).toBe("HIT");
    // a picture's key names the card version in place of the build: a deploy does not draw it again
    expect([...cache.kept.keys()]).toEqual([
      "https://grabient.test/kS7Q8Yy5S_SChv0.png?h=630&v=k4&w=1200"
    ]);
    await get("/kS7Q8Yy5S_SChv0.css?steps=7&x=1", {}, png);
    expect([...cache.kept.keys()][1]).toBe("https://grabient.test/kS7Q8Yy5S_SChv0.css?__build=b1");
  });

  test("counts a file fetched before the cache answers it, by its format and who asked", async () => {
    const css = () => new Response("css", { headers: { ...PAGE, "Content-Type": "text/css" } });
    await get("/kS7Q8Yy5S_SChv0.css", { headers: { "Sec-Fetch-Site": "same-origin" } }, css);
    const hit = await get(
      "/kS7Q8Yy5S_SChv0.css",
      { headers: { Referer: "https://example.com/post" } },
      css
    );
    expect(hit.headers.get("X-Grabient-Cache")).toBe("HIT");
    await get("/about");
    expect(counted).toEqual(["file css site reader", "file css other reader"]);
  });

  test("keeps the newsletter's issues by their page and language alone", async () => {
    const issues = () => Response.json({ issues: [] }, { headers: PAGE });
    await get("/api/newsletter?before=2&lang=ja&x=1", {}, issues);
    await get("/api/newsletter?lang=en&before=junk", {}, issues);
    expect([...cache.kept.keys()]).toEqual([
      "https://grabient.test/api/newsletter?__build=b1&before=2&lang=ja",
      "https://grabient.test/api/newsletter?__build=b1"
    ]);
  });

  test("counts every list, search and home it misses against one minute per address", async () => {
    const from = (ip: string) => ({ headers: { "CF-Connecting-IP": ip } });
    // each a canonical address of its own, so none is redirected or kept for another
    const listings = [
      (n: number) => `/palettes?q=w${n}`,
      (n: number) => `/palettes/rising/3m?page=${n + 2}`,
      (n: number) => `/?q=w${n}`,
      (n: number) => `/?page=${n + 2}`,
      (n: number) => `/collections?q=w${n}`,
      (n: number) => `/collections/rising?page=${n + 2}`,
      (n: number) => `/api/hot?q=w${n}`,
      (n: number) => `/api/collections?page=${n + 2}`,
      (n: number) => `/api/search.json?query=w${n}`,
      (n: number) => `/search/w${n}.json`,
      (n: number) => `/api/palettes?page=${n + 100}`
    ];
    for (let n = 0; n < 60; n++) {
      const response = await get(listings[n % listings.length](n), from("203.0.113.7"));
      expect(response.status).toBe(200);
    }
    expect(asked).toHaveLength(60);
    const kept = await get("/palettes?q=w0", from("203.0.113.7"));
    expect(kept.headers.get("X-Grabient-Cache")).toBe("HIT");
    expect((await get("/about", from("203.0.113.7"))).status).toBe(200);
    // the list API, which the edge never holds, counts every read
    for (const listing of ["/collections?q=more", "/api/palettes?page=100"]) {
      const refused = await get(listing, from("203.0.113.7"));
      expect([refused.status, await refused.json()]).toEqual([
        429,
        { error: "Too many requests. Try again later." }
      ]);
      expect(refused.headers.get("Retry-After")).toBe("60");
      expect(refused.headers.get("Cache-Control")).toBe("no-store");
    }
    expect(asked).toHaveLength(61);
    expect(counted).toContain("limit listMiss client");
    expect((await get("/collections?q=more", from("203.0.113.8"))).status).toBe(200);
    // under `vite dev` nothing is counted
    const development = { ...env, DEPLOYMENT: "development" } as Env;
    const dev = await get("/collections?q=more", from("203.0.113.7"), undefined, development);
    expect(dev.status).toBe(200);
  });

  test("keeps the home's data by its words, its page and its language, and never answers refused words from it", async () => {
    // as the route answers: words that hold no letter of a search are refused
    const hot = (request: Request) =>
      new URL(request.url).searchParams.get("q")?.includes("\u0000")
        ? Response.json({ error: "Invalid search query." }, { status: 400 })
        : Response.json({ palettes: [] }, { headers: PAGE });
    await get("/api/hot?page=1&junk=1", {}, hot);
    await get("/api/hot?q=Blue&page=99999&lang=ja", {}, hot);
    await get("/api/hot?page=2&lang=en", {}, hot);
    // the palettes alone, the same on every page and in every language
    await get("/api/hot?q=Blue&head=1&page=3&lang=ja", {}, hot);
    expect([...cache.kept.keys()]).toEqual([
      "https://grabient.test/api/hot?__build=b1&page=1",
      "https://grabient.test/api/hot?__build=b1&lang=ja&page=10000&q=blue",
      "https://grabient.test/api/hot?__build=b1&page=2",
      "https://grabient.test/api/hot?__build=b1&head=1&q=blue"
    ]);
    const refused = await get("/api/hot?q=%00%01", {}, hot);
    expect([refused.status, refused.headers.get("X-Grabient-Cache")]).toEqual([400, "MISS"]);
  });

  test("keeps the home's groups as markup by their words, their place, their language and the view they are drawn in", async () => {
    const groups = () => new Response("<div></div>", { headers: PAGE });
    await get("/api/groups?from=6&page=1&junk=1", {}, groups);
    await get(
      "/api/groups?page=99999&from=-3&q=Blue&lang=ja&style=radialSwatches&steps=6",
      {},
      groups
    );
    await get("/api/groups?page=2&from=0&lang=en&style=nothing&sort=newest", {}, groups);
    // an effect with how it plays, a soft and a grain, each as the list's address says it
    await get("/api/groups?page=1&grain=30&soft=40&from=0", {}, groups);
    await get("/api/groups?page=1&from=0&speed=2&style=glass&steps=9&shape=3&angle=30", {}, groups);
    // a list's, by its order, its frame and its size
    await get("/api/groups?sort=rising&frame=3m&page=2&from=3&limit=12", {}, groups);
    await get("/api/groups?sort=popular&page=99999&from=3&frame=3m", {}, groups);
    expect([...cache.kept.keys()]).toEqual([
      "https://grabient.test/api/groups?__build=b1&from=6&page=1",
      "https://grabient.test/api/groups?__build=b1&from=0&lang=ja&page=10000&q=blue&steps=6&style=radialSwatches",
      "https://grabient.test/api/groups?__build=b1&from=0&page=2",
      "https://grabient.test/api/groups?__build=b1&from=0&grain=30&page=1&soft=40",
      "https://grabient.test/api/groups?__build=b1&angle=30&from=0&page=1&speed=2&style=glass",
      "https://grabient.test/api/groups?__build=b1&frame=3m&from=3&limit=12&page=2&sort=rising",
      "https://grabient.test/api/groups?__build=b1&from=3&limit=24&page=1&sort=popular"
    ]);
  });

  test("never holds a private page, which answers no-store", async () => {
    const response = await get("/settings");
    expect(response.headers.get("Cache-Control")).toBe("no-store");
    expect(response.headers.get("Content-Security-Policy")).toBe("frame-ancestors 'self'");
    expect(cache.kept.size).toBe(0);
  });
});

test("the MCP and authorization servers answer their own addresses as they stand, kept by no cache", async () => {
  const metadata = () =>
    Response.json({ issuer: "x" }, { headers: { "Cache-Control": "public, max-age=300" } });
  const first = await get("/.well-known/oauth-authorization-server", {}, metadata);
  await get("/.well-known/oauth-authorization-server", {}, metadata);
  expect(first.headers.get("Cache-Control")).toBe("public, max-age=300");
  expect([asked.length, cache.kept.size]).toEqual([2, 0]);
  const accept = "application/json, text/event-stream";
  await get("/mcp", { method: "POST", headers: { Accept: accept } }, () => Response.json({}));
  expect(asked[2].headers.get("Accept")).toBe(accept);
  const token = await get("/oauth/token", { method: "POST" }, () => Response.json({ a: 1 }));
  expect(token.headers.get("Cache-Control")).toBe("private, no-store");
});

test("campaign tags never reach Start and ride every same-origin redirect", async () => {
  await get("/palettes?utm_source=news&fbclid=x&q=sea");
  expect(asked[0].url).toBe("https://grabient.test/palettes?q=sea");
  const response = await get("/palettes/?utm_source=news", {}, () => page());
  expect(location(response)).toBe("/palettes?utm_source=news");
  const started = await get("/x/edit?gclid=g", {}, () =>
    Response.redirect("https://grabient.test/x", 301)
  );
  expect(location(started)).toBe("/x?gclid=g");
});

test("campaign tags come off an address and onto a redirect with the rest of it written as it came", async () => {
  // the selection's bare word, written `selection=`, is another spelling of the list, which leads to its own
  const listed = await get("/palettes?q=sea&selection&utm_source=news");
  expect([listed.status, asked[0]?.url]).toEqual([
    200,
    "https://grabient.test/palettes?q=sea&selection"
  ]);
  const moved = await get("/ja/palettes/?q=sea+sky&selection&gclid=g");
  expect(location(moved)).toBe("/ja/palettes?q=sea+sky&selection&gclid=g");
});

test("only a server route takes another method than GET and HEAD", async () => {
  /* a page, and any address outside the API where no route takes another method, is refused before it renders, so no
     method makes it draw or search again: a file's route that takes no POST, and an address no route serves */
  for (const [path, method] of [
    ["/palettes?q=%23a1b2c3", "POST"],
    ["/about", "PUT"],
    ["/kY4mpDazO-mUuu_fuLqXU49dvVP6", "DELETE"],
    ["/ja/settings", "PATCH"],
    ["/unsubscribe/abc", "PUT"],
    ["/kS7Q8Yy5S_SChv0.png", "POST"],
    ["/xmlrpc.php", "POST"],
    ["/a/b.c", "DELETE"],
    ["/mcp/server-card", "PUT"],
    ["/e", "POST"]
  ]) {
    const refused = await get(path, { method });
    expect([path, refused.status, refused.headers.get("Allow")]).toEqual([path, 405, "GET, HEAD"]);
    expect(await refused.json()).toEqual({ error: "Method not allowed" });
  }
  expect(asked).toEqual([]);
  // the newsletter's way out takes its press as a POST
  const unsubscribed = await get("/unsubscribe/abc", { method: "POST" }, () => Response.json({}));
  expect([unsubscribed.status, asked.length]).toEqual([200, 1]);
  // the API, the MCP and authorization servers and the documents apps read take theirs
  for (const path of ["/api/likes", "/mcp", "/oauth/token", "/.well-known/x"])
    expect([path, (await get(path, { method: "POST" }, () => Response.json({}))).status]).toEqual([
      path,
      200
    ]);
  expect(asked).toHaveLength(5);
  const preflight = await get("/kS7Q8Yy5S_SChv0.json", { method: "OPTIONS" });
  expect(preflight.status).toBe(204);
  expect(preflight.headers.get("Access-Control-Allow-Origin")).toBe("*");
  expect(preflight.headers.get("Access-Control-Allow-Methods")).toBe("GET, HEAD, OPTIONS");
});

test("the search for agents answers a QUERY as the GET that asks the same, kept and counted as that is", async () => {
  const markdown = () =>
    new Response("# Palettes", {
      headers: { ...PAGE, "Content-Type": "text/markdown; charset=utf-8" }
    });
  const query = (body: string, type = "text/plain") =>
    get(
      "/.well-known/search",
      { method: "QUERY", body, headers: { "Content-Type": type } },
      markdown
    );
  const first = await query("warm sunset");
  expect([first.status, await first.text()]).toEqual([200, "# Palettes"]);
  expect(first.headers.get("Access-Control-Allow-Origin")).toBe("*");
  expect(asked.map(r => [r.method, new URL(r.url).searchParams.get("q")])).toEqual([
    ["GET", "warm sunset"]
  ]);
  // its GET, however its words are spelled, is the answer the edge kept
  for (const path of [
    "/.well-known/search?q=warm+sunset",
    "/.well-known/search?q=warm%20%20sunset&x=1"
  ])
    expect((await get(path, {}, markdown)).headers.get("X-Grabient-Cache")).toBe("HIT");
  expect(asked).toHaveLength(1);
  await query(JSON.stringify({ q: "ocean" }), "application/json");
  expect(new URL(asked[1].url).searchParams.get("q")).toBe("ocean");
  // a body larger than any search's is refused before anything reads it
  const large = await query("a".repeat(4096));
  expect([large.status, large.headers.get("Cache-Control")]).toEqual([413, "no-store"]);
  expect(asked).toHaveLength(2);
  // another site's page may ask it with QUERY
  const preflight = await get("/.well-known/search", { method: "OPTIONS" });
  expect(preflight.status).toBe(204);
  expect(preflight.headers.get("Access-Control-Allow-Methods")).toBe("GET, HEAD, QUERY, OPTIONS");
});

test("a page asked for without HTML in Accept is given HTML among what it accepts", async () => {
  await get("/about", { headers: { Accept: "application/json" } });
  expect(asked[0].headers.get("Accept")).toBe("application/json, */*;q=0.1");
});

test("every answer carries the site's headers", async () => {
  const response = await get("/about");
  expect(Object.fromEntries(response.headers)).toMatchObject({
    "x-content-type-options": "nosniff",
    "referrer-policy": "strict-origin-when-cross-origin",
    "content-security-policy":
      "frame-ancestors 'self' https://cssgradient.io https://*.cssgradient.io",
    "strict-transport-security": "max-age=31536000; includeSubDomains",
    "x-robots-tag": "noindex, nofollow",
    "server-timing": 'build;desc="b1"'
  });
  // production at grabient.com alone is indexed: its files keep the noindex of their own, and its pages carry none
  const production = { DEPLOYMENT: "production", PUBLIC_ORIGIN: "https://grabient.com" } as Env;
  expect((await get("/about", {}, undefined, production)).headers.has("X-Robots-Tag")).toBe(false);
  const data = () => Response.json({}, { headers: { ...PAGE, "X-Robots-Tag": "noindex" } });
  expect((await get("/api/x", {}, data, production)).headers.get("X-Robots-Tag")).toBe("noindex");
  expect((await get("/api/x", {}, data)).headers.get("X-Robots-Tag")).toBe("noindex, nofollow");
  const elsewhere = { DEPLOYMENT: "production", PUBLIC_ORIGIN: "https://example.com" } as Env;
  expect((await get("/terms", {}, undefined, elsewhere)).headers.get("X-Robots-Tag")).toBe(
    "noindex, nofollow"
  );
  const consent = await get("/unsubscribe/abc");
  expect(Object.fromEntries(consent.headers)).toMatchObject({
    "content-security-policy": "frame-ancestors 'none'",
    "x-frame-options": "DENY",
    "referrer-policy": "no-referrer",
    "cache-control": "private, no-store"
  });
  const file = await get("/kS7Q8Yy5S_SChv0.png", {}, () => new Response("png"));
  expect(file.headers.get("Access-Control-Allow-Origin")).toBe("*");
});

test("no browser keeps a redirect the edge may not keep, but for the minutes a picture's stand-in names", async () => {
  const to = (headers: Record<string, string>) => () =>
    new Response(null, { status: 302, headers: { Location: "/grabient.png", ...headers } });
  const standIn = await get(
    "/api/og?seed=kS7Q8Yy5S_SChv0",
    {},
    to({ "Cache-Control": "public, max-age=300", "CDN-Cache-Control": "no-store" })
  );
  expect([
    standIn.headers.get("Cache-Control"),
    standIn.headers.get("CDN-Cache-Control"),
    cache.kept.size
  ]).toEqual(["public, max-age=300", "no-store", 0]);
  const others: Record<string, string>[] = [{}, PAGE, { "Cache-Control": "public, max-age=300" }];
  for (const headers of others) {
    expect((await get("/random", {}, to(headers))).headers.get("Cache-Control")).toBe("no-store");
  }
  const moved = () =>
    new Response(null, {
      status: 301,
      headers: {
        Location: "/x",
        "Cache-Control": "public, max-age=300",
        "CDN-Cache-Control": "no-store"
      }
    });
  expect((await get("/api/y", {}, moved)).headers.get("Cache-Control")).toBe("no-store");
});

test("a refusal that names no wait of its own says a minute", async () => {
  // the search's allowance spent: the page renders what it could, and says so with its status
  const limited = await get("/palettes?q=zqxwv", {}, () => page(429, {}));
  expect([limited.status, limited.headers.get("Retry-After")]).toEqual([429, "60"]);
  const waits = () => Response.json({}, { status: 429, headers: { "Retry-After": "7" } });
  expect((await get("/api/me/search?q=x", {}, waits)).headers.get("Retry-After")).toBe("7");
});

test("a failure is a 500 no cache keeps, and its error is logged as it was thrown", async () => {
  const log = vi.spyOn(console, "error").mockImplementation(() => {});
  const boom = new Error("boom");
  const response = await get("/about", {}, () => {
    throw boom;
  });
  expect(response.status).toBe(500);
  expect(await response.json()).toEqual({ error: "Something went wrong. Try again." });
  expect(response.headers.get("Cache-Control")).toBe("no-store");
  // Workers Issues groups it by its name and words, whatever the address, and reads its stack
  expect(log).toHaveBeenCalledExactlyOnceWith(boom);
  expect(counted).toEqual(["failure 500 page"]);
});

test("each answer the site could not give is counted by its status and the kind of address alone", async () => {
  const unavailable = () => Response.json({ error: "Try again later." }, { status: 503 });
  await get("/api/collections/ocean-gradients", {}, unavailable);
  await get("/mcp", { method: "POST" }, unavailable);
  await get("/kS7Q8Yy5S_SChv0.png", {}, unavailable);
  await get("/palettes", {}, () => page(404));
  expect(counted.filter(point => point.startsWith("failure"))).toEqual([
    "failure 503 api/collections",
    "failure 503 mcp",
    "failure 503 file"
  ]);
});

test("an answer refused while an admin has its feature off is no failure", async () => {
  const paused = (name: FlagName) => () =>
    Response.json({ error: "Paused." }, { status: 503, headers: pausedBy(name) });
  await get("/mcp", { method: "POST" }, paused("mcp"));
  await get("/api/png/query?query=red", {}, paused("share-images"));
  expect(counted.filter(point => point.startsWith("failure"))).toEqual([]);
});

describe("a visit", () => {
  const navigating = {
    Accept: "text/html",
    "Accept-Language": "en",
    "User-Agent":
      "Mozilla/5.0 (Macintosh; Intel Mac OS X 15_6) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/19.0 Safari/605.1.15",
    "Sec-Fetch-Mode": "navigate",
    "Sec-Fetch-Dest": "document",
    "Sec-Fetch-Site": "cross-site",
    Referer: "https://duckduckgo.com/"
  };
  const visits = () => counted.filter(point => point.startsWith("visit "));
  test("is counted for a page a browser loads, after its answer, with the link's campaign tags", async () => {
    const response = await get("/palettes?utm_source=newsletter&utm_campaign=october", {
      headers: navigating
    });
    expect(response.status).toBe(200);
    expect(visits()).toEqual([
      "visit landing palettes en  desktop Safari 19 macOS   duckduckgo.com newsletter  october "
    ]);
  });
  test("keeps the tag Google Search puts on a link from its AI features: the page answers at that address, and its visit says so", async () => {
    const response = await get("/palettes?googsrc=ai-uk", {
      headers: { ...navigating, Referer: "https://www.google.co.uk/" }
    });
    // no redirect drops the tag before the visit is counted
    expect(response.status).toBe(200);
    expect(visits()).toEqual([
      "visit landing palettes en  desktop Safari 19 macOS   www.google.co.uk   googsrc=ai-uk "
    ]);
  });
  test("is not counted for a crawler, a fetch, a redirect or an answer that failed", async () => {
    await get("/palettes", {
      headers: { ...navigating, "User-Agent": "Mozilla/5.0 (compatible; bingbot/2.0)" }
    });
    await get("/palettes", { headers: { ...navigating, "Sec-Fetch-Mode": "cors" } });
    await get("/palettes/", { headers: navigating });
    // a page the edge holds is counted when it answers: this one it does not hold
    await get("/collections", { headers: navigating }, () => page(404));
    await get("/api/palettes", { headers: navigating }, () => Response.json({}));
    expect(visits()).toEqual([]);
  });
});

describe("a blob's ground written in other words than hex", () => {
  test.each([
    [
      "/kS7Q8Yy5S_SChv0?style=blob&shape=7&bg=red",
      "/kS7Q8Yy5S_SChv0?style=blob&shape=7&bg=%23ff0000"
    ],
    [
      "/kS7Q8Yy5S_SChv0?bg=rgb(0%200%200%20/%2050%25)&style=blob&shape=7",
      "/kS7Q8Yy5S_SChv0?style=blob&shape=7&bg=%2300000080"
    ],
    ["/kS7Q8Yy5S_SChv0?style=blob&shape=7&bg=transparent", "/kS7Q8Yy5S_SChv0?style=blob&shape=7"],
    ["/kS7Q8Yy5S_SChv0?style=blob&shape=7&bg=nope", "/kS7Q8Yy5S_SChv0?style=blob&shape=7"],
    [
      "/ja/kS7Q8Yy5S_SChv0?style=blob&shape=7&bg=navy",
      "/ja/kS7Q8Yy5S_SChv0?style=blob&shape=7&bg=%23000080"
    ],
    // a file keeps its query as it is, its ground written as hex
    [
      "/kS7Q8Yy5S_SChv0.png?style=blob&bg=oklch(62.8%25%200.2577%2029.23)",
      "/kS7Q8Yy5S_SChv0.png?style=blob&bg=%23ff0000"
    ]
  ])("%s is answered at %s, the page's canonical address", async (from, to) => {
    const response = await get(from);
    expect([response.status, location(response)]).toEqual([301, to]);
    expect(asked).toEqual([]);
  });

  test("a ground in hex, or another effect's bg, goes on as it came", async () => {
    expect((await get("/kS7Q8Yy5S_SChv0?style=blob&shape=7&bg=%23ff000080")).status).toBe(200);
    expect(location(await get("/kS7Q8Yy5S_SChv0?style=glass&bg=red"))).not.toContain("ff0000");
  });
});

describe("the strings' ground written in other words than hex", () => {
  test.each([
    ["/kS7Q8Yy5S_SChv0?style=strings&bg=navy", "/kS7Q8Yy5S_SChv0?style=strings&bg=%23000080"],
    [
      "/kS7Q8Yy5S_SChv0?style=strings&shape=7&bg=rgb(255%20255%20255%20/%2050%25)",
      "/kS7Q8Yy5S_SChv0?style=strings&shape=7&bg=%23ffffff80"
    ],
    /* a clear one is a ground of theirs, their none being their designed one */
    [
      "/kS7Q8Yy5S_SChv0?style=strings&bg=transparent",
      "/kS7Q8Yy5S_SChv0?style=strings&bg=%2300000000"
    ],
    ["/kS7Q8Yy5S_SChv0?style=strings&bg=nope", "/kS7Q8Yy5S_SChv0?style=strings"],
    ["/kS7Q8Yy5S_SChv0?style=strings&bg=", "/kS7Q8Yy5S_SChv0?style=strings"],
    [
      "/kS7Q8Yy5S_SChv0.css?style=strings&bg=transparent",
      "/kS7Q8Yy5S_SChv0.css?style=strings&bg=%2300000000"
    ]
  ])("%s is answered at %s", async (from, to) => {
    const response = await get(from);
    expect([response.status, location(response)]).toEqual([301, to]);
    expect(asked).toEqual([]);
  });

  test("a ground in hex goes on as it came, and a clear one in other hex digits is the page's one clear ground", async () => {
    expect((await get("/kS7Q8Yy5S_SChv0?style=strings&bg=%23f4efe6")).status).toBe(200);
    expect((await get("/kS7Q8Yy5S_SChv0?style=strings&bg=%2300000000")).status).toBe(200);
    expect(location(await get("/kS7Q8Yy5S_SChv0?style=strings&bg=%23ff000000"))).toBe(
      "/kS7Q8Yy5S_SChv0?style=strings&bg=%2300000000"
    );
  });
});

describe("an address that names an effect the site plays no more", () => {
  /* the zen garden (style=zen) was a field effect on staging from 8 to 10 Nov 2026: an address that still names it is
     read as any style that names neither a gradient nor an effect, and nothing fails */
  test.each([
    ["/kS7Q8Yy5S_SChv0?style=zen", "/kS7Q8Yy5S_SChv0"],
    [
      "/kS7Q8Yy5S_SChv0?style=zen&angle=30&grain=20&speed=2&shape=7",
      "/kS7Q8Yy5S_SChv0?angle=30&grain=20"
    ],
    ["/ja/kS7Q8Yy5S_SChv0?style=zen&steps=12", "/ja/kS7Q8Yy5S_SChv0?steps=12"],
    ["/palettes?style=zen&steps=12", "/palettes?steps=12"],
    ["/kS7Q8Yy5S_SChv0?style=wobble", "/kS7Q8Yy5S_SChv0"]
  ])("%s is answered at %s, the palette's or the list's own address", async (from, to) => {
    const response = await get(from);
    expect([response.status, location(response)]).toEqual([301, to]);
    expect(asked).toEqual([]);
  });

  test("its files go on to their routes as they came (test/routes.test.ts holds what each answers)", async () => {
    for (const file of [
      "/kS7Q8Yy5S_SChv0.png?style=zen",
      "/kS7Q8Yy5S_SChv0.css?style=zen&shape=7",
      "/kS7Q8Yy5S_SChv0.svg?style=zen"
    ]) {
      const response = await get(file);
      expect([file, response.status, location(response)]).toEqual([file, 200, undefined]);
    }
    expect(asked.map(request => new URL(request.url).pathname)).toEqual([
      "/kS7Q8Yy5S_SChv0.png",
      "/kS7Q8Yy5S_SChv0.css",
      "/kS7Q8Yy5S_SChv0.svg"
    ]);
  });
});
