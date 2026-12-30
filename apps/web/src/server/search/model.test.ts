import { checkLimits } from "@grabient/server/limits/check.ts";
import { LIMITS } from "@grabient/server/limits/config.ts";
import { RateLimiter } from "@grabient/server/limits/rate-limiter.ts";
import { describe, expect, test } from "vitest";
import { modelQuery } from "./model.ts";
import { searchPalettes } from "./search.ts";
import { fakeAi, galleryDb, refusing, searchEnv } from "./testing.ts";

/* a search's address fetched with nothing said of where from, as a program fetches it */
const visitor = (ip = "203.0.113.5", init: RequestInit = {}) =>
  new Request("https://grabient.test/palettes?q=x", {
    ...init,
    headers: { "CF-Connecting-IP": ip, ...init.headers }
  });

/* the search a page of the site's own asks for by its script, as a reader's browser says it */
const reader = (ip = "203.0.113.5", headers: Record<string, string> = {}) =>
  visitor(ip, {
    headers: { "Sec-Fetch-Site": "same-origin", "Sec-Fetch-Mode": "cors", ...headers }
  });

/* a page loaded that says it came from within the site, as a link followed there says it, and as the program of
   October 2026 said of every page it loaded */
const SAID_WITHIN = {
  "Sec-Fetch-Site": "same-origin",
  "Sec-Fetch-Mode": "navigate",
  "Sec-Fetch-Dest": "document",
  "Sec-Fetch-User": "?1",
  Accept: "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
  Referer: "https://grabient.test/ja/palettes/rising"
};

/* RateLimiter objects over memory, as the platform runs them: the limits' own numbers, where `refusing` allows one */
function limiter(): DurableObjectNamespace {
  const live = new Map<string, RateLimiter>();
  const state = () => {
    const data = new Map<string, unknown>();
    const storage = {
      get: async (keys: string[]) =>
        new Map(keys.flatMap(key => (data.has(key) ? [[key, data.get(key)]] : []))),
      put: async (entries: Record<string, unknown>) => {
        for (const [key, value] of Object.entries(entries)) data.set(key, value);
      }
    };
    return { storage } as unknown as DurableObjectState;
  };
  return {
    idFromName: (name: string) => name,
    get: (id: string) => ({
      fetch: async (url: URL) => {
        const object = live.get(id) ?? new RateLimiter(state());
        live.set(id, object);
        return object.fetch(new Request(url));
      }
    })
  } as unknown as DurableObjectNamespace;
}

/* a database whose flags say these features are off */
function flagsOff(...names: string[]): D1Database {
  const db = galleryDb();
  const prepare = db.prepare.bind(db);
  const off = {
    ...db,
    prepare: (sql: string) =>
      /FROM k_flags/.test(sql)
        ? {
            bind: () => ({
              all: async () => ({ results: names.map(name => ({ name, enabled: 0 })) })
            }),
            all: async () => ({ results: names.map(name => ({ name, enabled: 0 })) })
          }
        : prepare(sql)
  };
  return { ...off, withSession: () => off } as unknown as D1Database;
}

describe("a model read is bought only within its allowances", () => {
  test("the address by the minute and the day, then the readers' day, in that order", async () => {
    const asked: string[] = [];
    const calls: { model: string; texts: string[] }[] = [];
    const env = searchEnv({ AI: fakeAi(calls), RATE_LIMITER: refusing([], asked) });
    expect(await modelQuery(env, "zxqvyk wqrkk", { request: reader() })).toHaveProperty("vector");
    expect(asked).toEqual(["searchModelDaily", "searchModelReaders"]);
    expect(calls).toHaveLength(1);
  });

  test("a script's read counts as a reader's in each mode a script reads in", async () => {
    for (const mode of ["cors", "same-origin", "no-cors"]) {
      const asked: string[] = [];
      const env = searchEnv({ AI: fakeAi(), RATE_LIMITER: refusing([], asked) });
      await modelQuery(env, "zxqvyk wqrkk", {
        request: reader("203.0.113.5", { "Sec-Fetch-Mode": mode })
      });
      expect(asked.at(-1), mode).toBe("searchModelReaders");
    }
  });

  test("a search no page's script asked for counts against the visitors' day, a page loaded among them", async () => {
    const others: Record<string, Record<string, string>> = {
      "nothing said": {},
      "an address typed or kept": { "Sec-Fetch-Site": "none", "Sec-Fetch-Mode": "navigate" },
      "another site's link": {
        "Sec-Fetch-Site": "cross-site",
        "Sec-Fetch-Mode": "navigate",
        Referer: "https://www.google.com/"
      },
      "another site's script": {
        "Sec-Fetch-Site": "cross-site",
        "Sec-Fetch-Mode": "cors",
        Referer: "https://example.com/"
      },
      "another host of the site's": {
        "Sec-Fetch-Site": "same-site",
        "Sec-Fetch-Mode": "cors",
        Referer: "https://staging.grabient.test/palettes"
      },
      "a page loaded from within the site": SAID_WITHIN,
      "a page loaded again": { "Sec-Fetch-Site": "same-origin", "Sec-Fetch-Mode": "navigate" },
      // half of what a browser says: one header a program adds
      "same-origin alone": { "Sec-Fetch-Site": "same-origin" },
      "same-origin in a mode no script reads in": {
        "Sec-Fetch-Site": "same-origin",
        "Sec-Fetch-Mode": "websocket"
      },
      "same-origin in no mode": { "Sec-Fetch-Site": "same-origin", "Sec-Fetch-Mode": "" },
      "a script's mode alone": { "Sec-Fetch-Mode": "cors", Referer: "https://grabient.test/" },
      // a browser's own word stands over a Referer anyone can write
      "the site's Referer on an address typed": {
        "Sec-Fetch-Site": "none",
        "Sec-Fetch-Mode": "navigate",
        Referer: "https://grabient.test"
      }
    };
    for (const [how, headers] of Object.entries(others)) {
      const asked: string[] = [];
      const env = searchEnv({ AI: fakeAi(), RATE_LIMITER: refusing([], asked) });
      expect(
        await modelQuery(env, "zxqvyk wqrkk", { request: visitor("203.0.113.5", { headers }) }),
        how
      ).toHaveProperty("vector");
      expect(asked, how).toEqual(["searchModelDaily", "searchModelBudget"]);
    }
    // no request at all: the site's own work, which no reader waits on
    const asked: string[] = [];
    const env = searchEnv({ AI: fakeAi(), RATE_LIMITER: refusing([], asked) });
    expect(await modelQuery(env, "zxqvyk wqrkk")).toHaveProperty("vector");
    expect(asked).toEqual(["searchModelBudget"]);
  });

  test("a browser that says neither header counts with the visitors, whatever its Referer", async () => {
    const day = async (headers: Record<string, string>) => {
      const asked: string[] = [];
      const env = searchEnv({ AI: fakeAi(), RATE_LIMITER: refusing([], asked) });
      await modelQuery(env, "zxqvyk wqrkk", { request: visitor("203.0.113.5", { headers }) });
      return asked.at(-1);
    };
    const within = "https://grabient.test/ja/palettes";
    const said: Record<string, string>[] = [
      { Referer: within, Accept: "*/*" },
      { Referer: within },
      { Referer: within, Accept: "text/html,application/xhtml+xml" },
      { Referer: "https://www.google.com/", Accept: "*/*" },
      // the site's origin with no path after it, which no browser sends and a program's did
      { Referer: "https://grabient.test" }
    ];
    for (const headers of said)
      expect(await day(headers), JSON.stringify(headers)).toBe("searchModelBudget");
  });

  test("a page refused the visitors' day is answered when its script asks, from a day programs spent none of", async () => {
    const calls: { model: string; texts: string[] }[] = [];
    const env = searchEnv({ AI: fakeAi(calls), RATE_LIMITER: limiter() });
    // programs spend the whole of the visitors' day
    const spent = await checkLimits(env, [
      ["search-model-budget", "searchModelBudget", LIMITS.searchModelBudget.requests]
    ]);
    expect(spent?.success).toBe(true);
    // a reader opens a kept search: the page the server draws is refused its words, and buys nothing
    const busy = { limited: true, message: "Search is busy. Try again later." };
    expect(await modelQuery(env, "zxqvyk", { request: visitor() })).toMatchObject(busy);
    // nor is a page that says it was loaded from within the site, as a program's can
    expect(
      await modelQuery(env, "zxqvyk", { request: visitor("203.0.113.5", { headers: SAID_WITHIN }) })
    ).toMatchObject(busy);
    expect(calls).toHaveLength(0);
    // the page's script reads the same words from the same address, and is answered from the readers' day
    expect(await modelQuery(env, "zxqvyk", { request: reader() })).toHaveProperty("vector");
    expect(calls).toHaveLength(1);
    // what a reader bought is read by whoever comes after, from anywhere, with nothing counted
    expect(await modelQuery(env, "zxqvyk", { request: visitor("203.0.113.6") })).toHaveProperty(
      "vector"
    );
    expect(calls).toHaveLength(1);
    // and the readers' day holds that one read alone: the rest of it is there to take, and no more
    const rest = LIMITS.searchModelReaders.requests - 1;
    const readers = (n: number) =>
      checkLimits(env, [["search-model-readers", "searchModelReaders", n]]);
    expect((await readers(rest))?.success).toBe(true);
    expect((await readers(1))?.success).toBe(false);
  });

  test("the readers' day spent refuses a reader, and no other search", async () => {
    const env = searchEnv({ AI: fakeAi(), RATE_LIMITER: refusing(["searchModelReaders"]) });
    expect(await modelQuery(env, "zxqvyk", { request: reader() })).toMatchObject({
      limited: true,
      message: "Search is busy. Try again later."
    });
    // from another address: this limiter allows each one read
    expect(await modelQuery(env, "wqrkk", { request: visitor("203.0.113.6") })).toHaveProperty(
      "vector"
    );
  });

  test("a vector kept is read again with nothing counted", async () => {
    const asked: string[] = [];
    const calls: { model: string; texts: string[] }[] = [];
    const env = searchEnv({ AI: fakeAi(calls), RATE_LIMITER: refusing([], asked) });
    await modelQuery(env, "zxqvyk wqrkk", { request: visitor() });
    await modelQuery(env, "  ZXQVYK   wqrkk!", { request: visitor("203.0.113.6") });
    expect(calls).toHaveLength(1);
    expect(asked).toHaveLength(2);
  });

  test("a connected app counts under its account and the apps' day, and is never a crawler", async () => {
    const asked: string[] = [];
    const env = searchEnv({ AI: fakeAi(), RATE_LIMITER: refusing([], asked) });
    const bot = visitor("203.0.113.7", { headers: { "User-Agent": "GPTBot" } });
    expect(
      await modelQuery(env, "zxqvyk", { request: bot, payer: { app: "user-1" } })
    ).toHaveProperty("vector");
    expect(asked).toEqual(["searchModelDaily", "searchModelApps"]);
  });

  test("a signed-in account pays from its own allowance and the site's day of account searches", async () => {
    const asked: string[] = [];
    const env = searchEnv({
      AI: fakeAi(),
      RATE_LIMITER: refusing(["searchModelBudget", "searchModelReaders"], asked)
    });
    const result = await searchPalettes(env, "zxqvyk wqrkk", {
      request: visitor(),
      payer: { account: "user-2" }
    });
    expect(result.tier).toBe("model");
    expect(asked).toEqual(["searchAccount", "searchAccountDaily", "searchBudget"]);
  });

  test("a refusal says when to try again, and buys nothing", async () => {
    const calls: { model: string; texts: string[] }[] = [];
    const env = searchEnv({ AI: fakeAi(calls), RATE_LIMITER: refusing(["searchModelDaily"]) });
    const answer = await modelQuery(env, "zxqvyk", { request: visitor() });
    expect(answer).toMatchObject({
      limited: true,
      message: "Too many searches. Try again in a moment."
    });
    expect(answer && "retryAfter" in answer && answer.retryAfter >= 1).toBe(true);
    expect(calls).toHaveLength(0);
  });

  test("a limiter that cannot answer buys nothing, and the search answers as with no model", async () => {
    const broken = {
      idFromName: (n: string) => n,
      get: () => ({ fetch: async () => new Response(null, { status: 500 }) })
    };
    const calls: { model: string; texts: string[] }[] = [];
    const env = searchEnv({
      AI: fakeAi(calls),
      RATE_LIMITER: broken as unknown as DurableObjectNamespace
    });
    const result = await searchPalettes(env, "zxqvyk wqrkk", { request: visitor() });
    expect(result.tier).toBe("account");
    expect(result.limited).toBeUndefined();
    expect(calls).toHaveLength(0);
  });
});

describe("never bought", () => {
  const nothing = async (
    env: Parameters<typeof modelQuery>[0],
    query: string,
    request?: Request
  ) => {
    const calls: { model: string; texts: string[] }[] = [];
    const answer = await modelQuery({ ...env, AI: fakeAi(calls) }, query, { request });
    return { answer, calls: calls.length };
  };

  test("for a HEAD request, a crawler, or no word left", async () => {
    const env = searchEnv();
    expect(await nothing(env, "zxqvyk", visitor("203.0.113.8", { method: "HEAD" }))).toEqual({
      answer: null,
      calls: 0
    });
    expect(
      await nothing(env, "zxqvyk", visitor("203.0.113.9", { headers: { "User-Agent": "bingbot" } }))
    ).toEqual({
      answer: null,
      calls: 0
    });
    expect(await nothing(env, "the of", visitor())).toEqual({ answer: null, calls: 0 });
  });

  test("while an admin has turned search by meaning off", async () => {
    expect(await nothing(searchEnv({ DB: flagsOff("model-search") }), "zxqvyk", visitor())).toEqual(
      { answer: null, calls: 0 }
    );
    expect(await nothing(searchEnv({ DB: flagsOff("all") }), "zxqvyk", visitor())).toEqual({
      answer: null,
      calls: 0
    });
  });
});

test("a person's bought vector is read by a crawler after them", async () => {
  const calls: { model: string; texts: string[] }[] = [];
  const env = searchEnv({ AI: fakeAi(calls) });
  await modelQuery(env, "zxqvyk", { request: visitor() });
  const crawler = visitor("203.0.113.10", { headers: { "User-Agent": "Googlebot" } });
  expect(await modelQuery(env, "zxqvyk", { request: crawler })).toHaveProperty("vector");
  expect(calls).toHaveLength(1);
});

test("the second embedder answers when the first fails, into the same space", async () => {
  const calls: string[] = [];
  const ai = {
    run: async (model: string, input: { text: string[] }) => {
      calls.push(model);
      if (model.includes("gemma")) throw new Error("down");
      return fakeAi().run(model as never, input as never);
    }
  } as unknown as Ai;
  const answer = await modelQuery(searchEnv({ AI: ai }), "zxqvyk", { request: visitor() });
  expect(answer).toHaveProperty("vector");
  expect(calls).toEqual(["@cf/google/embeddinggemma-300m", "@cf/baai/bge-m3"]);
});

test("a hundred-character query reaches the model whole", async () => {
  const calls: { model: string; texts: string[] }[] = [];
  const words = "zxqv ".repeat(20).trim();
  await modelQuery(searchEnv({ AI: fakeAi(calls) }), words, { request: visitor() });
  expect(calls[0].texts).toEqual([words]);
});
