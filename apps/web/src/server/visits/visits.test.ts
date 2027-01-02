import { afterEach, describe, expect, test, vi } from "vitest";
import { pageKind } from "../../lib/page-kind.ts";
import { countPage } from "./count.ts";
import { leadName, makeVisitKeys, makeVisitLead } from "./keys.ts";
import {
  actVisit,
  browserOf,
  checkedSession,
  countVisit,
  deviceOf,
  goesOnceRan,
  pageVisit,
  showsPerson,
  signalsOf,
  systemOf,
  waitsWherever
} from "./visits.ts";

const CHROME =
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/155.0.0.0 Safari/537.36";
const IPHONE =
  "Mozilla/5.0 (iPhone; CPU iPhone OS 19_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/19.0 Mobile/15E148 Safari/604.1";
/** What Chrome 155 on Windows sends with a page it navigates to from a search result. */
const browser = {
  "User-Agent": CHROME,
  "Accept-Language": "en-US,en;q=0.9",
  "Sec-CH-UA": '"Chromium";v="155", "Google Chrome";v="155", "Not?A_Brand";v="99"',
  "Sec-CH-UA-Mobile": "?0",
  "Sec-CH-UA-Platform": '"Windows"',
  "Sec-Fetch-Mode": "navigate",
  "Sec-Fetch-Dest": "document",
  "Sec-Fetch-Site": "cross-site",
  Referer: "https://www.google.com/"
};
const html = () => new Response("<p>page</p>", { headers: { "Content-Type": "text/html" } });
const arriving = (address: string, headers: Record<string, string> = {}, method = "GET") =>
  new Request(`https://grabient.test${address}`, { method, headers: { ...browser, ...headers } });

describe("a page's kind", () => {
  test.each([
    ["/", "", "home"],
    ["/", "q=sunset", "search"],
    ["/palettes", "", "palettes"],
    ["/palettes", "q=blue", "search"],
    ["/palettes/rising/year", "", "rising"],
    ["/palettes/saved", "", "saved"],
    ["/collections", "", "collections"],
    ["/collections/saved", "", "saved"],
    ["/kS7Q8Yy5S_SChv0", "", "palette"],
    ["/kS7Q8Yy5S_SChv0/edit", "", "editor"],
    ["/ocean-gradients", "", "collection"],
    // a collection whose address is shaped like a seed, which decodes to no palette
    ["/kingfisher-blue", "", "collection"],
    ["/kitchen-garden/rising", "", "collection"],
    ["/ocean-gradients/rising", "", "collection"],
    ["/@ada/warm-tones", "", "collection"],
    ["/about", "", "about"],
    ["/mcp-server", "", "mcp-server"],
    ["/unsubscribe/abc", "", "unsubscribe"],
    ["/Not_A_Page", "", "other"],
    ["/ocean-gradients/x/y", "", "other"]
  ])("%s?%s is %s", (path, query, kind) => {
    expect(pageKind(path, new URLSearchParams(query))).toBe(kind);
  });
});

test("a browser is its name and major version, its system and its device, and nothing else of it", () => {
  const none = new Headers();
  expect([browserOf(CHROME), systemOf(CHROME), deviceOf(new Headers(browser), CHROME)]).toEqual([
    "Chrome 155",
    "Windows",
    "desktop"
  ]);
  expect([browserOf(IPHONE), systemOf(IPHONE), deviceOf(none, IPHONE)]).toEqual([
    "Safari 19",
    "iOS",
    "mobile"
  ]);
  const tablet =
    "Mozilla/5.0 (Linux; Android 15; SM-X910) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/155.0.0.0 Safari/537.36";
  expect(deviceOf(none, tablet)).toBe("tablet");
  const webview =
    "Mozilla/5.0 (Linux; Android 15; Pixel 9; wv) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/155.0.0.0 Mobile Safari/537.36 Instagram 400.0";
  expect([browserOf(webview), deviceOf(none, webview)]).toEqual(["WebView 155", "mobile"]);
  expect(
    browserOf(
      "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/155.0.0.0 Safari/537.36 Edg/155.0.0.0"
    )
  ).toBe("Edge 155");
  expect(
    browserOf("Mozilla/5.0 (Macintosh; Intel Mac OS X 15.6; rv:146.0) Gecko/20100101 Firefox/146.0")
  ).toBe("Firefox 146");
});

describe("what a request says of itself", () => {
  const said = (headers: Record<string, string | null>) => {
    const sent = new Headers();
    for (const [name, value] of Object.entries({ ...browser, ...headers }))
      if (value !== null) sent.set(name, value);
    return signalsOf(sent, sent.get("User-Agent") ?? "", "https://grabient.test");
  };
  test("a person's Chromium says nothing", () => {
    expect(said({})).toEqual([]);
  });
  test("one that sends no language, or no hints, is a program's", () => {
    expect(said({ "Accept-Language": null })).toEqual(["no-language"]);
    expect(said({ "Sec-CH-UA": null })).toEqual(["no-hints"]);
  });
  test("an old version written over a newer Chromium shows in its hints", () => {
    const old = CHROME.replace("Chrome/155", "Chrome/99");
    expect(said({ "User-Agent": old })).toEqual(["hints-differ"]);
    expect(said({ "Sec-CH-UA-Platform": '"Linux"' })).toEqual(["system-differs"]);
    expect(said({ "Sec-CH-UA": '"HeadlessChrome";v="155", "Chromium";v="155"' })).toEqual([
      "headless"
    ]);
  });
  test("a page asked for as from nowhere and from another site at once, with nothing kept, is a program's", () => {
    const asked = (site: string | null, referrer: string | null, cache: string | null) =>
      said({ "Sec-Fetch-Site": site, Referer: referrer, "Cache-Control": cache });
    const google = "https://www.google.com/";
    expect(asked("none", google, "no-cache")).toEqual(["from-differs"]);
    expect(
      said({
        "User-Agent": IPHONE,
        "Sec-CH-UA": null,
        "Sec-CH-UA-Platform": null,
        "Sec-Fetch-Site": "none",
        "Cache-Control": "no-cache"
      })
    ).toEqual(["from-differs"]);
    const readers: [site: string | null, referrer: string | null, cache: string | null][] = [
      // a page Google led to, loaded again, and hard: Chromium and Firefox, then Safari
      ["cross-site", google, "max-age=0"],
      ["cross-site", google, "no-cache"],
      ["same-origin", google, null],
      ["same-origin", google, "no-cache"],
      // a typed address, and its page loaded again, and hard
      ["none", null, null],
      ["none", null, "max-age=0"],
      ["none", null, "no-cache"],
      // a link out of the Google app, and its page loaded again
      ["none", google, null],
      ["none", google, "max-age=0"],
      // back to a page of the site in Safari, its cache off
      ["none", "https://grabient.test/palettes", "no-cache"],
      // a browser before these words, and a referrer that is no address
      [null, google, "no-cache"],
      ["none", "google.com", "no-cache"]
    ];
    for (const reader of readers) expect([reader, asked(...reader)]).toEqual([reader, []]);
  });
  test("browsers without client hints are taken as they come", () => {
    expect(said({ "User-Agent": IPHONE, "Sec-CH-UA": null, "Sec-CH-UA-Platform": null })).toEqual(
      []
    );
    const desktop =
      "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/155.0.0.0 Safari/537.36";
    // Android's Chrome asking for the desktop site
    expect(said({ "User-Agent": desktop, "Sec-CH-UA-Platform": '"Android"' })).toEqual([]);
  });
});

describe("a page load", () => {
  test("from a search result is a landing, with the site that sent it and the link's tags", () => {
    const request = arriving("/palettes?q=blue&utm_source=newsletter&utm_campaign=october");
    expect(
      pageVisit(request, "/palettes", "ja", html(), "utm_source=newsletter&utm_campaign=october")
    ).toEqual({
      what: "landing",
      page: "search",
      language: "ja",
      path: "/palettes",
      referrer: "www.google.com",
      source: "newsletter",
      medium: "",
      campaign: "october"
    });
    const typed = arriving("/", { "Sec-Fetch-Site": "none", Referer: "" });
    expect(pageVisit(typed, "/", "en", html(), "")).toMatchObject({
      what: "landing",
      referrer: ""
    });
  });
  test("from one of Google Search's AI features keeps the tag Google put on the link", () => {
    const followed = arriving("/ocean-gradients?googsrc=ai-uk");
    const visit = pageVisit(followed, "/ocean-gradients", "en", html(), "googsrc=ai-uk");
    expect(visit).toMatchObject({
      what: "landing",
      referrer: "www.google.com",
      source: "",
      campaign: "",
      tag: "googsrc=ai-uk"
    });
    // the tag alone shows a person's landing, as a campaign's link does
    const bare = arriving("/ocean-gradients?googsrc=ai-uk", {
      "Sec-Fetch-Site": "none",
      Referer: ""
    });
    const untold = pageVisit(bare, "/ocean-gradients", "en", html(), "googsrc=ai-uk");
    expect(untold && showsPerson(untold)).toBe(true);
    // a value that is no word of Google's is left out
    const junk = pageVisit(followed, "/ocean-gradients", "en", html(), "googsrc=%3Cscript%3E");
    expect(junk).not.toHaveProperty("tag");
    expect(pageVisit(followed, "/ocean-gradients", "en", html(), "")).not.toHaveProperty("tag");
  });
  test("from one of the site's own pages is a load, and in another site's frame it is framed", () => {
    const reload = arriving("/about", {
      "Sec-Fetch-Site": "same-origin",
      Referer: "https://grabient.test/"
    });
    expect(pageVisit(reload, "/about", "en", html(), "utm_source=x")).toEqual({
      what: "load",
      page: "about",
      language: "en",
      path: "/about"
    });
    // a reload keeps the Referer of the page's arrival, and a sign-in comes back from Google: loads, not landings
    const reloaded = arriving("/about", { "Sec-Fetch-Site": "none", "Cache-Control": "max-age=0" });
    expect(pageVisit(reloaded, "/about", "en", html(), "")?.what).toBe("load");
    const signedIn = arriving("/settings", { Referer: "https://accounts.google.com/" });
    expect(pageVisit(signedIn, "/settings", "en", html(), "")?.what).toBe("load");
    const framed = arriving("/", { "Sec-Fetch-Dest": "iframe" });
    expect(pageVisit(framed, "/", "en", html(), "")?.what).toBe("framed");
  });
  test.each([
    ["a crawler", arriving("/", { "User-Agent": "Mozilla/5.0 (compatible; Googlebot/2.1)" })],
    ["a program that names itself", arriving("/", { "User-Agent": "python-requests/2.32" })],
    ["no user agent", arriving("/", { "User-Agent": "" })],
    ["a fetch, not a navigation", arriving("/", { "Sec-Fetch-Mode": "cors" })],
    ["a page asked for with no Sec-Fetch headers", new Request("https://grabient.test/")],
    ["a prefetch", arriving("/", { "Sec-Purpose": "prefetch" })],
    ["a prerender", arriving("/", { "Sec-Purpose": "prefetch;prerender" })],
    ["a picture", arriving("/", { "Sec-Fetch-Dest": "image" })],
    ["a HEAD", arriving("/", {}, "HEAD")]
  ])("by %s is no visit", (_, request) => {
    expect(pageVisit(request, "/", "en", html(), "")).toBeNull();
  });
  test("is a visit only when the site answers with the page", () => {
    const request = arriving("/");
    expect(pageVisit(request, "/", "en", new Response(null, { status: 302 }), "")).toBeNull();
    expect(pageVisit(request, "/", "en", new Response("{}", { status: 404 }), "")).toBeNull();
    expect(pageVisit(request, "/api/palettes", "en", html(), "")).toBeNull();
    expect(pageVisit(request, "/", "en", new Response(null, { status: 304 }), "")).not.toBeNull();
  });
  test("a bot Cloudflare verified is no visit", () => {
    const request = Object.assign(arriving("/"), { cf: { botManagement: { verifiedBot: true } } });
    expect(pageVisit(request, "/", "en", html(), "")).toBeNull();
  });
});

test("a palette used or a search made is a visit to the page it was made on", () => {
  const used = new Request("https://grabient.test/api/used", {
    method: "POST",
    headers: { ...browser, Referer: "https://grabient.test/fr/palettes/rising" }
  });
  expect(actVisit(used, "use")).toEqual({
    what: "use",
    page: "rising",
    language: "fr",
    path: "/fr/palettes/rising"
  });
  const elsewhere = new Request("https://grabient.test/api/searched", {
    method: "POST",
    headers: { ...browser, Referer: "https://example.com/" }
  });
  expect(actVisit(elsewhere, "search")).toEqual({ what: "search", page: "", language: "" });
  const program = new Request("https://grabient.test/api/used", {
    method: "POST",
    headers: { "User-Agent": "curl/8.9" }
  });
  expect(actVisit(program, "use")).toBeNull();
  // a collection's page seen says so, as it takes no press on a palette
  expect(actVisit(used, "use", true)).toMatchObject({ what: "use", seen: true });
  expect(actVisit(used, "use")).not.toHaveProperty("seen");
});

/** A KV namespace in memory, recording each value's expiration. */
function memoryKV() {
  const kept = new Map<string, { value: string; expiration?: number }>();
  return {
    kept,
    async get(key: string, as?: string | { type?: string }) {
      const value = kept.get(key)?.value ?? null;
      const json = as === "json" || (typeof as === "object" && as?.type === "json");
      return value !== null && json ? JSON.parse(value) : value;
    },
    async put(key: string, value: string, options: { expiration?: number } = {}) {
      kept.set(key, { value, expiration: options.expiration });
    }
  };
}

/** Points as Analytics Engine would hold them. */
function usage() {
  const points: { index: string; blobs: string[] }[] = [];
  return {
    points,
    writeDataPoint(point: { indexes: string[]; blobs: string[] }) {
      points.push({ index: point.indexes[0]!, blobs: point.blobs });
    }
  };
}

const NOON = Date.parse("2026-10-20T12:00:00Z");
const visit = {
  what: "landing",
  page: "home",
  language: "en",
  referrer: "www.google.com"
} as const;
const from = (address: string, headers: Record<string, string> = {}, country = "US") =>
  Object.assign(arriving("/", { "CF-Connecting-IP": address, ...headers }), {
    cf: { country, asn: 7922 }
  });
/** The session check a page's script makes right after its first render, from the browser that loaded the page. */
const checking = (address: string, headers: Record<string, string> = {}, country = "US") =>
  Object.assign(
    new Request("https://grabient.test/api/auth/get-session", {
      headers: {
        ...browser,
        "Sec-Fetch-Mode": "cors",
        "Sec-Fetch-Dest": "empty",
        "Sec-Fetch-Site": "same-origin",
        Referer: "https://grabient.test/",
        "CF-Connecting-IP": address,
        ...headers
      }
    }),
    { cf: { country, asn: 7922 } }
  );

/** A data center's cache in memory, which a page's visit waits in. */
function memoryCache() {
  const kept = new Map<string, Response>();
  return {
    kept,
    async match(key: Request) {
      return kept.get(key.url)?.clone();
    },
    async put(key: Request, value: Response) {
      kept.set(key.url, value);
    },
    async delete(key: Request) {
      return kept.delete(key.url);
    }
  };
}
const stubCache = () => {
  const cache = memoryCache();
  vi.stubGlobal("caches", { default: cache });
  return cache;
};
const named = (points: { blobs: string[] }[], event: string) =>
  points.filter(point => point.blobs[0] === event);

describe("the day's key", () => {
  test("is made for today and tomorrow, each deleted ten minutes after its day ends, and never made twice", async () => {
    const CACHE = memoryKV();
    expect(await makeVisitKeys({ CACHE } as never, NOON)).toEqual(["2026-10-20", "2026-10-21"]);
    const today = CACHE.kept.get("visit-key:2026-10-20")!;
    expect(today.value).toMatch(/^[0-9a-f]{64}$/);
    expect(today.expiration).toBe(Date.parse("2026-10-21T00:10:00Z") / 1000);
    expect(CACHE.kept.get("visit-key:2026-10-21")!.expiration).toBe(
      Date.parse("2026-10-22T00:10:00Z") / 1000
    );
    expect(await makeVisitKeys({ CACHE } as never, NOON + 3_600_000)).toEqual([]);
    expect(CACHE.kept.get("visit-key:2026-10-20")).toBe(today);
    expect(await makeVisitKeys({} as never, NOON)).toEqual({ skipped: "no KV" });
  });
});

describe("a visit's point", () => {
  test("counts one browser once a day under its code, and another browser or day apart", async () => {
    const CACHE = memoryKV();
    const USAGE = usage();
    const env = { CACHE, USAGE } as never;
    await makeVisitKeys({ CACHE } as never, NOON);
    await countVisit(env, from("203.0.113.9"), visit, NOON);
    await countVisit(env, from("203.0.113.9"), { ...visit, what: "load" }, NOON + 60_000);
    await countVisit(env, from("198.51.100.4"), visit, NOON);
    const [first, again, other] = USAGE.points;
    expect(first!.index).toMatch(/^[0-9a-f]{16}$/);
    expect(first!.blobs).toEqual([
      "visit",
      "landing",
      "home",
      "en",
      "US",
      "desktop",
      "Chrome 155",
      "Windows",
      "7922",
      "",
      "www.google.com",
      "",
      "",
      "",
      first!.index
    ]);
    expect(again!.index).toBe(first!.index);
    expect(other!.index).not.toBe(first!.index);
    // the next day's key makes another code for the same browser
    const tomorrow = NOON + 86_400_000;
    await countVisit(env, from("203.0.113.9"), visit, tomorrow);
    expect(USAGE.points[3]!.index).toMatch(/^[0-9a-f]{16}$/);
    expect(USAGE.points[3]!.index).not.toBe(first!.index);
    // no address and no code anywhere in it
    expect(JSON.stringify(USAGE.points)).not.toContain("203.0.113");
  });
  test("has its code in China and Vietnam as anywhere, and none without a key", async () => {
    const CACHE = memoryKV();
    const USAGE = usage();
    await makeVisitKeys({ CACHE } as never, NOON);
    for (const country of ["CN", "VN"])
      await countVisit({ CACHE, USAGE } as never, from("203.0.113.9", {}, country), visit, NOON);
    await countVisit({ CACHE: memoryKV(), USAGE } as never, from("203.0.113.9"), visit, NOON);
    const [china, vietnam, keyless] = USAGE.points;
    expect([china!.blobs[4], vietnam!.blobs[4], keyless!.blobs[4]]).toEqual(["CN", "VN", "US"]);
    // one browser on one day is one code, wherever Cloudflare places it
    expect(china!.index).toMatch(/^[0-9a-f]{16}$/);
    expect([vietnam!.index, china!.blobs[14]]).toEqual([china!.index, china!.index]);
    expect([keyless!.index, keyless!.blobs[14]]).toEqual(["visit", ""]);
  });
  test("of a browser that sends Global Privacy Control or Do Not Track says only that it was one", async () => {
    const CACHE = memoryKV();
    const USAGE = usage();
    await makeVisitKeys({ CACHE } as never, NOON);
    await countVisit(
      { CACHE, USAGE } as never,
      from("203.0.113.9", { "Sec-GPC": "1" }),
      visit,
      NOON
    );
    await countVisit({ CACHE, USAGE } as never, from("203.0.113.9", { DNT: "1" }), visit, NOON);
    const held = ["visit", "landing", "", "", "", "", "", "", "", "held"];
    expect(USAGE.points).toEqual([
      { index: "visit", blobs: held },
      { index: "visit", blobs: held }
    ]);
  });
  test("is not written where the deploy counts nothing, and a key KV cannot give leaves it uncoded", async () => {
    await expect(
      countVisit({} as never, from("203.0.113.9"), visit, NOON)
    ).resolves.toBeUndefined();
    const USAGE = usage();
    const failing = {
      get: async () => {
        throw new Error("KV is down");
      }
    };
    await countVisit({ CACHE: failing, USAGE } as never, from("203.0.113.9"), visit, NOON);
    expect(USAGE.points.map(point => point.index)).toEqual(["visit"]);
  });
});

describe("a visit sent on to Google Analytics", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });
  const sent: { url: string; body: Record<string, unknown> }[] = [];
  const stubFetch = () => {
    sent.length = 0;
    vi.stubGlobal("fetch", async (url: string, init: RequestInit) => {
      sent.push({ url: String(url), body: JSON.parse(String(init.body)) });
      return Response.json({ validationMessages: [] });
    });
  };
  test("is a person's alone, once the page has run: production sends to the property, staging to the check, Europe to Google's European endpoint", async () => {
    stubFetch();
    stubCache();
    const CACHE = memoryKV();
    const USAGE = usage();
    await makeVisitKeys({ CACHE } as never, NOON);
    // the version Chrome's people led with: an isolate reads it once an hour
    await CACHE.put(leadName, JSON.stringify({ day: "2026-10-20", lead: 155 }));
    const env = {
      CACHE,
      USAGE,
      DEPLOYMENT: "production",
      GA4_STREAM_SECRET: "the-secret",
      GA4_STREAM_ID: "G-TEST"
    };
    await countVisit(
      env as never,
      from("203.0.113.9"),
      { ...visit, path: "/ja/@ada/warm-tones" },
      NOON
    );
    // the page waits for its own session check, and goes at its own time
    expect(sent).toEqual([]);
    await checkedSession(env as never, checking("203.0.113.9"), NOON + 2_000);
    expect(sent[0]!.body.timestamp_micros).toBe(NOON * 1000);
    expect(sent.map(hit => hit.url)).toEqual([
      "https://www.google-analytics.com/mp/collect?measurement_id=G-TEST&api_secret=the-secret"
    ]);
    expect(sent[0]!.body).toMatchObject({
      client_id: USAGE.points[0]!.index,
      non_personalized_ads: true,
      user_location: { country_id: "US" },
      device: {
        category: "desktop",
        language: "en-US",
        operating_system: "Windows",
        browser: "Chrome",
        browser_version: "155"
      },
      events: [
        {
          name: "page_view",
          params: {
            page_location: "https://grabient.com/ja/@/collection",
            page_referrer: "https://www.google.com/",
            engagement_time_msec: 1
          }
        }
      ]
    });
    // the address and the user agent never go
    expect(JSON.stringify(sent[0]!.body)).not.toMatch(/203\.0\.113|Mozilla/);
    // a program's request and a browser that asks not to be followed send nothing
    await countVisit(env as never, from("203.0.113.9", { "Accept-Language": "" }), visit, NOON);
    await countVisit(env as never, from("203.0.113.9", { "Sec-GPC": "1" }), visit, NOON);
    // nor a Chromium far behind the version its people lead with
    const old = {
      "User-Agent": CHROME.replace("Chrome/155", "Chrome/145"),
      "Sec-CH-UA": '"Chromium";v="145", "Google Chrome";v="145"'
    };
    await countVisit(env as never, from("198.51.100.4", old), visit, NOON);
    expect(sent).toHaveLength(1);
    const german = Object.assign(from("203.0.113.9"), {
      cf: { country: "DE", isEUCountry: "1", asn: 3320 }
    });
    // the same browser, its page run, goes at once
    await countVisit({ ...env, DEPLOYMENT: "staging" } as never, german, visit, NOON);
    expect(sent[1]!.url).toMatch(/^https:\/\/region1\.google-analytics\.com\/debug\/mp\/collect\?/);
    // and China's as any country's
    await countVisit(env as never, from("203.0.113.9", {}, "CN"), visit, NOON);
    expect(sent[2]!.body).toMatchObject({ user_location: { country_id: "CN" } });
    expect(named(USAGE.points, "ga4").map(point => point.blobs)).toEqual([
      ["ga4", "landing", "US", "Chrome 155", "7922"],
      ["ga4", "landing", "DE", "Chrome 155", "3320"],
      ["ga4", "landing", "CN", "Chrome 155", "7922"]
    ]);
  });
  test("goes on whatever brought it, a landing from nowhere too, once its browser ran the page", async () => {
    stubFetch();
    stubCache();
    const CACHE = memoryKV();
    const USAGE = usage();
    await makeVisitKeys({ CACHE } as never, NOON);
    await CACHE.put(leadName, JSON.stringify({ day: "2026-10-20", lead: 155 }));
    const env = {
      CACHE,
      USAGE,
      DEPLOYMENT: "production",
      GA4_STREAM_SECRET: "the-secret",
      GA4_STREAM_ID: "G-TEST"
    };
    const nowhere = { what: "landing", page: "home", language: "en" } as const;
    await countVisit(env as never, from("203.0.113.9"), nowhere, NOON);
    expect(sent).toEqual([]);
    // typed, bookmarked or an app's link: it goes once its browser ran the page
    await checkedSession(env as never, checking("203.0.113.9"), NOON + 1_000);
    expect(named(USAGE.points, "visit")).toHaveLength(1);
    expect(sent).toHaveLength(1);
    const shown = [
      { ...nowhere, campaign: "october" },
      { what: "load", page: "palette", language: "en" },
      { what: "framed", page: "palette", language: "en" },
      { what: "use", page: "palette", language: "en" }
    ] as const;
    for (const visit of shown) await countVisit(env as never, from("203.0.113.9"), visit, NOON);
    expect(sent.map(hit => (hit.body.events as { name: string }[]).at(-1)?.name)).toEqual([
      "page_view",
      "page_view",
      "page_view",
      "page_view",
      "use_palette"
    ]);
    // the site's own counts still tell people by what a visit shows (mcp/admin/visits.ts)
    expect(showsPerson(nowhere)).toBe(false);
    expect(showsPerson({ ...nowhere, referrer: "news.ycombinator.com" })).toBe(true);
  });
  test("a landing from nowhere on one of the gallery's pages waits for HTTP/3, a palette used or a search: a program that runs the pages it loads through borrowed connections goes nowhere", async () => {
    stubFetch();
    stubCache();
    const CACHE = memoryKV();
    const USAGE = usage();
    await makeVisitKeys({ CACHE } as never, NOON);
    await CACHE.put(leadName, JSON.stringify({ day: "2026-10-20", lead: 155 }));
    const env = {
      CACHE,
      USAGE,
      DEPLOYMENT: "production",
      GA4_STREAM_SECRET: "the-secret",
      GA4_STREAM_ID: "G-TEST"
    };
    const names = () => sent.map(hit => (hit.body.events as { name: string }[]).at(-1)?.name);
    const search = { what: "landing", page: "search", language: "en", path: "/palettes" } as const;
    const palette = { ...search, page: "palette", path: "/kQAAAAAAA_4" } as const;
    // as on 10 Nov 2026: a search or a palette loaded by its address through each home connection, over HTTP/2, and
    // each one run
    for (const [address, page] of [
      ["198.51.100.1", search],
      ["198.51.100.2", palette],
      ["198.51.100.3", { ...search, page: "collection", path: "/blue-sky" }],
      ["198.51.100.4", { ...search, page: "rising", path: "/palettes/rising" }]
    ] as const) {
      await countVisit(env as never, from(address), page, NOON);
      await checkedSession(env as never, checking(address), NOON + 1_500);
    }
    expect(named(USAGE.points, "visit")).toHaveLength(4);
    expect(sent).toEqual([]);
    // a browser's own connection carries HTTP/3, which a borrowed one cannot: the same landing over it goes once its
    // page has run, and one whose page's check comes over it goes then, with that visitor's next page
    const quic = <T extends Request>(request: T) =>
      Object.assign(request, { cf: { country: "US", asn: 7922, httpProtocol: "HTTP/3" } });
    await countVisit(env as never, quic(from("203.0.113.40")), search, NOON);
    expect(sent).toEqual([]);
    await checkedSession(env as never, checking("203.0.113.40"), NOON + 1_000);
    expect(sent).toHaveLength(1);
    await countVisit(env as never, from("203.0.113.41"), palette, NOON);
    await checkedSession(env as never, quic(checking("203.0.113.41")), NOON + 1_000);
    expect(sent).toHaveLength(2);
    await countVisit(env as never, from("203.0.113.41"), search, NOON + 60_000);
    expect(names()).toEqual(["page_view", "page_view", "page_view"]);
    sent.length = 0;
    // a reader who came as the program did, over HTTP/2, and takes a palette: the page goes first, at its own time
    await countVisit(env as never, from("203.0.113.9"), palette, NOON);
    await checkedSession(env as never, checking("203.0.113.9"), NOON + 1_500);
    expect(sent).toEqual([]);
    const fetched = {
      "Sec-Fetch-Mode": "cors",
      "Sec-Fetch-Dest": "empty",
      "Sec-Fetch-Site": "same-origin"
    };
    const use = { what: "use", page: "palette", language: "en", path: "/kQAAAAAAA_4" } as const;
    await countVisit(env as never, from("203.0.113.9", fetched), use, NOON + 90_000);
    expect(names()).toEqual(["page_view", "use_palette"]);
    expect(sent[0]!.body.timestamp_micros).toBe(NOON * 1000);
    // from then on the reader's pages go at once, through the next page's own check too
    await checkedSession(env as never, checking("203.0.113.9"), NOON + 120_000);
    await countVisit(env as never, from("203.0.113.9"), search, NOON + 150_000);
    expect(names()).toEqual(["page_view", "use_palette", "page_view"]);
    // a browser that only ran a page, the home page's here, is no reader of the gallery's yet
    const home = { what: "landing", page: "home", language: "en", path: "/" } as const;
    await countVisit(env as never, from("203.0.113.20"), home, NOON);
    await checkedSession(env as never, checking("203.0.113.20"), NOON + 1_000);
    await countVisit(env as never, from("203.0.113.20"), search, NOON + 60_000);
    await checkedSession(env as never, checking("203.0.113.20"), NOON + 61_000);
    expect(sent).toHaveLength(4);
    // a search made there says as much as a palette used
    const made = { what: "search", page: "search", language: "en", path: "/palettes" } as const;
    await countVisit(env as never, from("203.0.113.20", fetched), made, NOON + 70_000);
    expect(names().slice(4)).toEqual(["page_view", "search"]);
    // only a landing from nowhere on the gallery's pages waits so
    const brought = [
      { ...search, referrer: "www.google.com" },
      { ...palette, source: "chatgpt.com" },
      { ...search, what: "load" },
      { ...palette, what: "framed" },
      { ...search, page: "about", path: "/about" }
    ] as const;
    for (const visit of brought) expect(goesOnceRan(visit)).toBe(true);
    for (const page of ["search", "palettes", "rising", "collections", "collection", "palette"])
      expect(goesOnceRan({ what: "landing", page, language: "en" })).toBe(false);
    await countVisit(env as never, from("203.0.113.30"), brought[0], NOON);
    await checkedSession(env as never, checking("203.0.113.30"), NOON + 1_000);
    expect(sent).toHaveLength(7);
  });
  test("a Chromium four or five versions behind waits so on every page it lands on from nowhere, where one that keeps up goes once run", async () => {
    stubFetch();
    stubCache();
    const CACHE = memoryKV();
    const USAGE = usage();
    await makeVisitKeys({ CACHE } as never, NOON);
    await CACHE.put(leadName, JSON.stringify({ day: "2026-10-20", lead: 155 }));
    const env = {
      CACHE,
      USAGE,
      DEPLOYMENT: "production",
      GA4_STREAM_SECRET: "the-secret",
      GA4_STREAM_ID: "G-TEST"
    };
    const names = () => sent.map(hit => (hit.body.events as { name: string }[]).at(-1)?.name);
    const chrome = (version: number) => ({
      "User-Agent": CHROME.replace("Chrome/155", `Chrome/${version}`),
      "Sec-CH-UA": `"Chromium";v="${version}", "Google Chrome";v="${version}"`
    });
    const home = { what: "landing", page: "home", language: "en", path: "/" } as const;
    const contact = { ...home, page: "contact", path: "/contact" } as const;
    // as on 11 Nov 2026: the home page and a named one loaded by their addresses over HTTP/2, each run
    await countVisit(env as never, from("198.51.100.1", chrome(151)), home, NOON);
    await checkedSession(env as never, checking("198.51.100.1", chrome(151)), NOON + 1_500);
    await countVisit(env as never, from("198.51.100.2", chrome(150)), contact, NOON);
    await checkedSession(env as never, checking("198.51.100.2", chrome(150)), NOON + 1_500);
    expect(named(USAGE.points, "visit")).toHaveLength(2);
    expect(sent).toEqual([]);
    // three behind is where people's keep: its home page goes once run
    await countVisit(env as never, from("198.51.100.3", chrome(152)), home, NOON);
    await checkedSession(env as never, checking("198.51.100.3", chrome(152)), NOON + 1_500);
    expect(sent).toHaveLength(1);
    // the lagging browser's own connection, and the site that sent it, say what they say of any
    const quic = <T extends Request>(request: T) =>
      Object.assign(request, { cf: { country: "US", asn: 7922, httpProtocol: "HTTP/3" } });
    await countVisit(env as never, quic(from("198.51.100.4", chrome(151))), home, NOON);
    await checkedSession(env as never, checking("198.51.100.4", chrome(151)), NOON + 1_500);
    const referred = { ...home, referrer: "www.google.com" };
    await countVisit(env as never, from("198.51.100.5", chrome(151)), referred, NOON);
    await checkedSession(env as never, checking("198.51.100.5", chrome(151)), NOON + 1_500);
    expect(sent).toHaveLength(3);
    // and its reader's use sends the page that waited, then the use
    const fetched = {
      "Sec-Fetch-Mode": "cors",
      "Sec-Fetch-Dest": "empty",
      "Sec-Fetch-Site": "same-origin"
    };
    const use = { what: "use", page: "home", language: "en", path: "/" } as const;
    await countVisit(
      env as never,
      from("198.51.100.1", { ...chrome(151), ...fetched }),
      use,
      NOON + 60_000
    );
    expect(names().slice(3)).toEqual(["page_view", "use_palette"]);
    expect(goesOnceRan(home, true)).toBe(false);
    expect(goesOnceRan(referred, true)).toBe(true);
    expect(goesOnceRan(home)).toBe(true);
  });
  test("a desktop Linux's landing waits wherever it came from, and its collection's page seen sends nothing on: a program that comes from Google and scrolls goes nowhere", async () => {
    stubFetch();
    stubCache();
    const CACHE = memoryKV();
    const USAGE = usage();
    await makeVisitKeys({ CACHE } as never, NOON);
    await CACHE.put(leadName, JSON.stringify({ day: "2026-10-20", lead: 155 }));
    const env = {
      CACHE,
      USAGE,
      DEPLOYMENT: "production",
      GA4_STREAM_SECRET: "the-secret",
      GA4_STREAM_ID: "G-TEST"
    };
    const names = () => sent.map(hit => (hit.body.events as { name: string }[]).at(-1)?.name);
    const linux = {
      "User-Agent": CHROME.replace("Windows NT 10.0; Win64; x64", "X11; Linux x86_64"),
      "Sec-CH-UA-Platform": '"Linux"'
    };
    const fetched = {
      "Sec-Fetch-Mode": "cors",
      "Sec-Fetch-Dest": "empty",
      "Sec-Fetch-Site": "same-origin"
    };
    const collection = {
      what: "landing",
      page: "collection",
      language: "en",
      path: "/blue-sky",
      referrer: "www.google.com"
    } as const;
    const seen = { what: "use", page: "collection", language: "en", path: "/blue-sky" } as const;
    // as on 22 Nov 2026: a collection's page from Google through each borrowed connection, over HTTP/2, run and
    // scrolled, and a named page the same way
    for (const address of ["198.51.100.1", "198.51.100.2"]) {
      await countVisit(env as never, from(address, linux), collection, NOON);
      await checkedSession(env as never, checking(address, linux), NOON + 1_500);
      await countVisit(
        env as never,
        from(address, { ...linux, ...fetched }),
        { ...seen, seen: true },
        NOON + 4_000
      );
    }
    const about = { ...collection, page: "about", path: "/about" } as const;
    await countVisit(env as never, from("198.51.100.3", linux), about, NOON);
    await checkedSession(env as never, checking("198.51.100.3", linux), NOON + 1_500);
    expect(named(USAGE.points, "visit")).toHaveLength(5);
    expect(sent).toEqual([]);
    expect(waitsWherever("Linux")).toBe(true);
    for (const system of ["Windows", "macOS", "Android", "ChromeOS", "iOS", "other"])
      expect(waitsWherever(system)).toBe(false);
    // the same landing and scroll from Windows go as ever: the page once run, then the page seen
    await countVisit(env as never, from("203.0.113.9"), collection, NOON);
    await checkedSession(env as never, checking("203.0.113.9"), NOON + 1_500);
    await countVisit(
      env as never,
      from("203.0.113.9", fetched),
      { ...seen, seen: true },
      NOON + 4_000
    );
    expect(names()).toEqual(["page_view", "use_palette"]);
    sent.length = 0;
    // a Linux reader's own connection carries HTTP/3: the landing goes once its page has run, and the page seen after
    const quic = <T extends Request>(request: T) =>
      Object.assign(request, { cf: { country: "US", asn: 7922, httpProtocol: "HTTP/3" } });
    await countVisit(env as never, quic(from("203.0.113.40", linux)), collection, NOON);
    await checkedSession(env as never, quic(checking("203.0.113.40", linux)), NOON + 1_000);
    await countVisit(
      env as never,
      quic(from("203.0.113.40", { ...linux, ...fetched })),
      { ...seen, seen: true },
      NOON + 4_000
    );
    expect(names()).toEqual(["page_view", "use_palette"]);
    sent.length = 0;
    // one on HTTP/2 throughout who copies a palette: the page that waited goes first, then the use, and from then on
    // a page seen goes too
    await countVisit(env as never, from("203.0.113.41", linux), collection, NOON);
    await checkedSession(env as never, checking("203.0.113.41", linux), NOON + 1_500);
    await countVisit(
      env as never,
      from("203.0.113.41", { ...linux, ...fetched }),
      { ...seen, seen: true },
      NOON + 4_000
    );
    expect(sent).toEqual([]);
    await countVisit(
      env as never,
      from("203.0.113.41", { ...linux, ...fetched }),
      seen,
      NOON + 9_000
    );
    expect(names()).toEqual(["page_view", "use_palette"]);
    expect(sent[0]!.body.timestamp_micros).toBe(NOON * 1000);
    await countVisit(
      env as never,
      from("203.0.113.41", { ...linux, ...fetched }),
      { ...seen, seen: true, path: "/warm-tones" },
      NOON + 60_000
    );
    expect(names()).toEqual(["page_view", "use_palette", "use_palette"]);
    // a page loaded from within the site by one whose own page ran here before goes at once, as any system's does
    await countVisit(env as never, from("203.0.113.42", linux), collection, NOON);
    await checkedSession(env as never, checking("203.0.113.42", linux), NOON + 1_500);
    expect(sent).toHaveLength(3);
    await countVisit(
      env as never,
      from("203.0.113.42", linux),
      { ...collection, what: "load" },
      NOON + 60_000
    );
    expect(sent).toHaveLength(4);
  });
  test("a desktop Linux's page loaded from within the site, or again, waits where nothing was seen of its visitor: a program that says so of its only page goes nowhere", async () => {
    stubFetch();
    stubCache();
    const CACHE = memoryKV();
    const USAGE = usage();
    await makeVisitKeys({ CACHE } as never, NOON);
    await CACHE.put(leadName, JSON.stringify({ day: "2026-10-20", lead: 155 }));
    const env = {
      CACHE,
      USAGE,
      DEPLOYMENT: "production",
      GA4_STREAM_SECRET: "the-secret",
      GA4_STREAM_ID: "G-TEST"
    };
    const names = () => sent.map(hit => (hit.body.events as { name: string }[]).at(-1)?.name);
    const on = (version: number, linux: boolean) => ({
      "User-Agent": CHROME.replace("Chrome/155", `Chrome/${version}`).replace(
        "Windows NT 10.0; Win64; x64",
        linux ? "X11; Linux x86_64" : "Windows NT 10.0; Win64; x64"
      ),
      "Sec-CH-UA": `"Chromium";v="${version}", "Google Chrome";v="${version}"`,
      "Sec-CH-UA-Platform": linux ? '"Linux"' : '"Windows"'
    });
    const firefox = {
      "User-Agent": "Mozilla/5.0 (X11; Linux x86_64; rv:156.0) Gecko/20100101 Firefox/156.0",
      "Sec-CH-UA": "",
      "Sec-CH-UA-Platform": ""
    };
    const home = { what: "load", page: "home", language: "en", path: "/" } as const;
    const run = async (address: string, headers: Record<string, string>) => {
      await countVisit(env as never, from(address, headers), home, NOON);
      await checkedSession(env as never, checking(address, headers), NOON + 1_500);
    };
    // the home page from a server, a search through one borrowed connection after another
    await run("198.51.100.1", on(155, true));
    await run("198.51.100.2", on(151, true));
    await run("198.51.100.3", firefox);
    expect(named(USAGE.points, "visit")).toHaveLength(3);
    expect(sent).toEqual([]);
    // the same from a system people sit at goes once run, its browser kept up or not, and so does a partner's frame
    await run("203.0.113.1", on(155, false));
    await run("203.0.113.2", on(151, false));
    await countVisit(
      env as never,
      from("203.0.113.3", on(155, true)),
      { ...home, what: "framed" },
      NOON
    );
    await checkedSession(env as never, checking("203.0.113.3", on(155, true)), NOON + 1_500);
    expect(names()).toEqual(["page_view", "page_view", "page_view"]);
    sent.length = 0;
    // a reader on Linux who loads a page again after an hour, then copies a palette: the page first, then the use
    await run("203.0.113.4", on(155, true));
    expect(sent).toEqual([]);
    const fetched = {
      "Sec-Fetch-Mode": "cors",
      "Sec-Fetch-Dest": "empty",
      "Sec-Fetch-Site": "same-origin"
    };
    await countVisit(
      env as never,
      from("203.0.113.4", { ...on(155, true), ...fetched }),
      { what: "use", page: "home", language: "en", path: "/" },
      NOON + 9_000
    );
    expect(names()).toEqual(["page_view", "use_palette"]);
    expect(sent[0]!.body.timestamp_micros).toBe(NOON * 1000);
    sent.length = 0;
    // and one on a connection of their own, over HTTP/3, by the page or by its check, goes once run
    const quic = <T extends Request>(request: T) =>
      Object.assign(request, { cf: { country: "US", asn: 7922, httpProtocol: "HTTP/3" } });
    const own = on(155, true);
    await countVisit(env as never, quic(from("203.0.113.5", own)), home, NOON);
    await checkedSession(env as never, checking("203.0.113.5", own), NOON + 1_500);
    expect(sent).toHaveLength(1);
    await countVisit(env as never, from("203.0.113.6", own), home, NOON);
    await checkedSession(env as never, quic(checking("203.0.113.6", own)), NOON + 1_500);
    expect(sent).toHaveLength(2);
  });
  test("never goes where its page was asked for as from nowhere and from another site at once, though its browser ran it: a program with its cache off, which a reader's hard reload is not", async () => {
    stubFetch();
    stubCache();
    const CACHE = memoryKV();
    const USAGE = usage();
    await makeVisitKeys({ CACHE } as never, NOON);
    await CACHE.put(leadName, JSON.stringify({ day: "2026-10-20", lead: 155 }));
    const env = {
      CACHE,
      USAGE,
      DEPLOYMENT: "production",
      GA4_STREAM_SECRET: "the-secret",
      GA4_STREAM_ID: "G-TEST"
    };
    const linux = {
      "User-Agent": CHROME.replace("Windows NT 10.0; Win64; x64", "X11; Linux x86_64"),
      "Sec-CH-UA-Platform": '"Linux"'
    };
    /** A page as the site answers it: counted as what its request says, its session check after it. */
    const asked = async (address: string, headers: Record<string, string>) => {
      const request = from(address, headers);
      await countVisit(env as never, request, pageVisit(request, "/", "en", html(), "")!, NOON);
      await checkedSession(env as never, checking(address, headers), NOON + 1_500);
    };
    const nothingKept = { "Cache-Control": "no-cache", Pragma: "no-cache" };
    // as on 2 Jan 2027: the home page through each home connection, as from Google
    await asked("198.51.100.1", { ...linux, ...nothingKept, "Sec-Fetch-Site": "none" });
    await asked("198.51.100.2", { ...linux, ...nothingKept, "Sec-Fetch-Site": "none" });
    // and the same from a browser on Windows
    await asked("198.51.100.3", { ...nothingKept, "Sec-Fetch-Site": "none" });
    expect(sent).toEqual([]);
    // the site's own counts keep each, and say what it is
    const points = named(USAGE.points, "visit");
    expect(points.map(point => point.blobs[9])).toEqual(Array(3).fill("from-differs"));
    // a reader's hard reload of the page Google led to, which ran here a moment before
    await asked("203.0.113.9", linux);
    expect(sent).toEqual([]);
    await asked("203.0.113.9", { ...linux, ...nothingKept });
    await asked("203.0.113.10", nothingKept);
    expect(sent).toHaveLength(2);
    expect(
      named(USAGE.points, "visit")
        .slice(3)
        .map(point => point.blobs[9])
    ).toEqual(["", "", ""]);
  });
  test("sends nothing while Chrome's stable version is unknown, as programs on old versions would pass", async () => {
    stubFetch();
    const CACHE = memoryKV();
    const USAGE = usage();
    await makeVisitKeys({ CACHE } as never, NOON);
    const env = {
      CACHE,
      USAGE,
      DEPLOYMENT: "production",
      GA4_STREAM_SECRET: "the-secret",
      GA4_STREAM_ID: "G-TEST"
    };
    await countVisit(env as never, from("203.0.113.9"), visit, NOON);
    expect(USAGE.points).toHaveLength(1);
    expect(sent).toEqual([]);
  });
  test("leaves the visit counted when Google cannot be reached", async () => {
    vi.stubGlobal("fetch", async () => {
      throw new Error("offline");
    });
    stubCache();
    const CACHE = memoryKV();
    const USAGE = usage();
    await makeVisitKeys({ CACHE } as never, NOON);
    await CACHE.put(leadName, JSON.stringify({ day: "2026-10-20", lead: 155 }));
    const env = {
      CACHE,
      USAGE,
      DEPLOYMENT: "production",
      GA4_STREAM_SECRET: "s",
      GA4_STREAM_ID: "G-TEST"
    };
    await expect(
      countVisit(env as never, from("203.0.113.9"), visit, NOON)
    ).resolves.toBeUndefined();
    await expect(
      checkedSession(env as never, checking("203.0.113.9"), NOON)
    ).resolves.toBeUndefined();
    // counted here, and nothing counted as sent
    expect(USAGE.points).toHaveLength(1);
  });
  test("waits for the page's own session check: pages a program fetches with every header a click sends go nowhere", async () => {
    stubFetch();
    stubCache();
    const CACHE = memoryKV();
    const USAGE = usage();
    await makeVisitKeys({ CACHE } as never, NOON);
    await CACHE.put(leadName, JSON.stringify({ day: "2026-10-20", lead: 155 }));
    const env = {
      CACHE,
      USAGE,
      DEPLOYMENT: "production",
      GA4_STREAM_SECRET: "the-secret",
      GA4_STREAM_ID: "G-TEST"
    };
    const load = { what: "load", page: "list", language: "ja", path: "/ja/palettes" } as const;
    const clicked = {
      "Sec-Fetch-Site": "same-origin",
      "Sec-Fetch-User": "?1",
      Referer: "https://grabient.test/ja/palettes/rising"
    };
    // as on 24 Oct 2026: a load from each address, and no page run after it
    for (const address of ["198.51.100.1", "198.51.100.2", "198.51.100.3"])
      await countVisit(env as never, from(address, clicked), load, NOON);
    expect(sent).toEqual([]);
    // a check from another address, from another site's page, or by a program stands for none of them
    await checkedSession(env as never, checking("203.0.113.50"), NOON);
    await checkedSession(
      env as never,
      checking("198.51.100.1", { "Sec-Fetch-Site": "cross-site" }),
      NOON
    );
    await checkedSession(
      env as never,
      checking("198.51.100.2", { "User-Agent": "python-requests/2.32" }),
      NOON
    );
    expect(sent).toEqual([]);
    // the page's own check sends its visit once
    await checkedSession(env as never, checking("198.51.100.3"), NOON + 1_500);
    await checkedSession(env as never, checking("198.51.100.3"), NOON + 3_000);
    expect(sent).toHaveLength(1);
    expect(sent[0]!.body.timestamp_micros).toBe(NOON * 1000);
    // and that browser's next page goes at once
    await countVisit(
      env as never,
      from("198.51.100.3", clicked),
      { ...load, path: "/ja/palettes/rising" },
      NOON + 60_000
    );
    expect(sent).toHaveLength(2);
    expect(named(USAGE.points, "visit")).toHaveLength(4);
    expect(named(USAGE.points, "ga4").map(point => point.blobs)).toEqual([
      ["ga4", "load", "US", "Chrome 155", "7922"],
      ["ga4", "load", "US", "Chrome 155", "7922"]
    ]);
  });
  test("never goes from a large cloud's network, even once its page ran", async () => {
    stubFetch();
    stubCache();
    const CACHE = memoryKV();
    const USAGE = usage();
    await makeVisitKeys({ CACHE } as never, NOON);
    await CACHE.put(leadName, JSON.stringify({ day: "2026-10-20", lead: 155 }));
    const env = {
      CACHE,
      USAGE,
      DEPLOYMENT: "production",
      GA4_STREAM_SECRET: "the-secret",
      GA4_STREAM_ID: "G-TEST"
    };
    // Amazon, Microsoft and DigitalOcean: the programs that ran pages on 24 Oct 2026 came from these
    for (const asn of [14618, 8075, 14061]) {
      const page = Object.assign(from("198.51.100.20"), { cf: { country: "US", asn } });
      const check = Object.assign(checking("198.51.100.20"), { cf: { country: "US", asn } });
      await countVisit(env as never, page, visit, NOON);
      await checkedSession(env as never, check, NOON + 1_000);
    }
    expect(named(USAGE.points, "visit")).toHaveLength(3);
    expect(sent).toEqual([]);
  });
  test("a palette used on the page says its browser ran it, and the page goes first", async () => {
    stubFetch();
    stubCache();
    const CACHE = memoryKV();
    const USAGE = usage();
    await makeVisitKeys({ CACHE } as never, NOON);
    await CACHE.put(leadName, JSON.stringify({ day: "2026-10-20", lead: 155 }));
    const env = {
      CACHE,
      USAGE,
      DEPLOYMENT: "production",
      GA4_STREAM_SECRET: "the-secret",
      GA4_STREAM_ID: "G-TEST"
    };
    await countVisit(env as never, from("203.0.113.9"), visit, NOON);
    expect(sent).toEqual([]);
    const fetched = {
      "Sec-Fetch-Mode": "cors",
      "Sec-Fetch-Dest": "empty",
      "Sec-Fetch-Site": "same-origin"
    };
    await countVisit(
      env as never,
      from("203.0.113.9", fetched),
      { what: "use", page: "home", language: "en", path: "/" },
      NOON + 30_000
    );
    expect(sent.map(hit => (hit.body.events as { name: string }[]).at(-1)?.name)).toEqual([
      "page_view",
      "use_palette"
    ]);
  });
  test("the session check is read after its answer, and only a 200 says the page ran", async () => {
    stubFetch();
    stubCache();
    const CACHE = memoryKV();
    const USAGE = usage();
    await makeVisitKeys({ CACHE } as never, Date.now());
    await CACHE.put(
      leadName,
      JSON.stringify({ day: new Date().toISOString().slice(0, 10), lead: 155 })
    );
    const env = {
      CACHE,
      USAGE,
      DEPLOYMENT: "production",
      GA4_STREAM_SECRET: "the-secret",
      GA4_STREAM_ID: "G-TEST"
    };
    await countPage(env as never, from("203.0.113.9"), "/", "en", html(), "");
    expect(named(USAGE.points, "visit")).toHaveLength(1);
    const check = checking("203.0.113.9");
    await countPage(
      env as never,
      check,
      "/api/auth/get-session",
      "en",
      new Response(null, { status: 500 }),
      ""
    );
    expect(sent).toEqual([]);
    await countPage(env as never, check, "/api/auth/get-session", "en", Response.json(null), "");
    expect(sent).toHaveLength(1);
    // a check is no visit of its own
    expect(named(USAGE.points, "visit")).toHaveLength(1);
  });
});

describe("the day's lead", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });
  test("is Chrome's stable version as Google's release dashboard gives it, asked once a day", async () => {
    const CACHE = memoryKV();
    const asked: string[] = [];
    vi.stubGlobal("fetch", async (url: string) => {
      asked.push(String(url));
      return Response.json([{ channel: "Stable", milestone: 156, version: "156.0.8078.48" }]);
    });
    expect(await makeVisitLead({ CACHE } as never, NOON)).toBe(156);
    expect(JSON.parse(CACHE.kept.get(leadName)!.value)).toEqual({ day: "2026-10-20", lead: 156 });
    expect(asked).toEqual([
      "https://chromiumdash.appspot.com/fetch_releases?channel=Stable&platform=Windows&num=10"
    ]);
    expect(await makeVisitLead({ CACHE } as never, NOON + 3_600_000)).toBeNull();
    expect(asked).toHaveLength(1);
  });
  test("is the highest milestone among the latest releases, not the newest by date", async () => {
    const CACHE = memoryKV();
    // as the dashboard answered on 28 Oct 2026: a security update for 156 released five days after 157
    vi.stubGlobal("fetch", async () =>
      Response.json([
        { channel: "Stable", milestone: 156, version: "156.0.8078.74" },
        { channel: "Stable", milestone: 156, version: "156.0.8078.73" },
        { channel: "Stable", milestone: 157, version: "157.0.8103.15" },
        { channel: "Stable", milestone: 156, version: "156.0.8078.49" }
      ])
    );
    expect(await makeVisitLead({ CACHE } as never, NOON)).toBe(157);
    expect(JSON.parse(CACHE.kept.get(leadName)!.value)).toEqual({ day: "2026-10-20", lead: 157 });
  });
  test("is asked again at the next run when the dashboard does not answer, the version before it standing", async () => {
    const CACHE = memoryKV();
    await CACHE.put(leadName, JSON.stringify({ day: "2026-10-19", lead: 155 }));
    for (const answer of [
      async () => {
        throw new Error("offline");
      },
      async () => new Response(null, { status: 503 }),
      async () => Response.json({ error: "moved" }),
      async () => Response.json([{ version: "156.0.8078.48" }])
    ]) {
      vi.stubGlobal("fetch", answer);
      expect(await makeVisitLead({ CACHE } as never, NOON)).toBe("unanswered");
    }
    expect(JSON.parse(CACHE.kept.get(leadName)!.value)).toEqual({ day: "2026-10-19", lead: 155 });
  });
});
