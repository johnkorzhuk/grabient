import { decodeSnapshot, encodeSnapshot } from "@grabient/search/snapshot.ts";
import { describe, expect, test } from "vitest";
import { canonicalRedirect } from "../canonical.ts";
import {
  likedAnswer,
  type SearchOptions,
  type SearchResult,
  searchOwnSeeds,
  searchPalettes,
  sitemapQueries
} from "./search.ts";
import { assets, fakeAi, fixture, galleryDb, searchEnv, searchFile } from "./testing.ts";

const round = (x: number) => (Number.isFinite(x) ? Math.round(x * 1e6) / 1e6 : x);

/* a search's answer as the fixtures hold it */
const answerOf = (result: SearchResult) => ({
  query: result.query,
  tier: result.tier,
  total: result.total,
  indexable: result.indexable,
  ...(result.partial ? { partial: true } : {}),
  ...(result.limited ? { limited: true, retryAfter: result.retryAfter } : {}),
  ...(result.unkept ? { unkept: true } : {}),
  ...(result.far ? { far: result.far } : {}),
  read: result.read,
  tags: result.items[0]?.tags ?? [],
  items: result.items.map(item => [item.kseed, round(item.score), item.style, item.steps])
});
async function run(
  env: Parameters<typeof searchPalettes>[0],
  input: string,
  options: SearchOptions
) {
  try {
    return answerOf(await searchPalettes(env, input, options));
  } catch (error) {
    return error instanceof Error
      ? { error: error.name, message: error.message }
      : { error: String(error) };
  }
}

type Golden = { input: string; options?: SearchOptions; result: unknown };

describe("the free search answers as grabient4 did", () => {
  const env = searchEnv();
  test.each(
    fixture<{ results: Golden[] }>("queries.json").results.map(
      r => [r.input.slice(0, 60), r] as const
    )
  )("%s", async (_, { input, result }) => {
    expect(await run(env, input, { limit: 24 })).toEqual(result);
  });
});

describe("a color written in any form answers as its hex code does", () => {
  const env = searchEnv();
  const without = ({ query: _, ...rest }: Record<string, unknown>) => rest;
  test.each([
    ["#264653", ["rgb(38 70 83)", "rgba(38, 70, 83, 0.5)", "hsl(197.3 37.2% 23.7%)", "264653"]],
    [
      "#ff6600",
      ["rgb(255 102 0)", "hsl(24deg 100% 50%)", "oklch(69.58% 0.2043 43.49)", "0xff6600"]
    ],
    ["#264653 #e9c46a", ["rgb(38, 70, 83) and oklch(83.42% 0.117 87.43)"]],
    ["#ff6600 navy", ["rgb 255 102 0 navy", "color(srgb 1 0.4 0) navy"]]
  ])("%s", async (hex, forms) => {
    const answer = without(await run(env, hex, { limit: 24 }));
    expect(answer).toMatchObject({ tier: "color" });
    for (const form of forms)
      expect([form, without(await run(env, form, { limit: 24 }))]).toEqual([form, answer]);
  });

  test("a color's numbers ask for no steps of their own", async () => {
    const plain = await run(env, "#0a0c0e", { limit: 24 });
    const written = await run(env, "rgb(10 12 14)", { limit: 24 });
    expect("items" in written && written.items).toEqual("items" in plain && plain.items);
  });
});

describe("what a connected app asks beside words", () => {
  const env = searchEnv();
  test.each(
    fixture<{ results: Golden[] }>("asked.json").results.map(
      r => [JSON.stringify(r.options), r] as const
    )
  )("%s", async (_, { input, options, result }) => {
    expect(await run(env, input, { limit: 24, ...options })).toEqual(result);
  });
});

describe("colors measured against palettes as they are shown", () => {
  const shipped = decodeSnapshot(searchFile("snapshot.bin"));
  const banded = galleryDb(seed =>
    (shipped.at.get(seed) ?? 1) % 3 === 0
      ? { style: "linearSwatches", steps: 5, angle: 90 }
      : { style: "linearGradient", steps: 7, angle: 90 }
  );
  const env = searchEnv({ DB: banded });
  test.each(
    fixture<{ results: Golden[] }>("colors-banded.json").results.map(r => [r.input, r] as const)
  )("%s", async (_, { input, result }) => {
    expect(await run(env, input, { limit: 24 })).toEqual(result);
  });
});

describe("the model reads what nothing free does, once per text", () => {
  const golden = fixture<{
    results: (Golden & { embedded: { model: string; texts: string[] }[] })[];
  }>("model-tier.json");
  test.each(golden.results.map(r => [r.input.slice(0, 60), r] as const))(
    "%s",
    async (_, { input, result, embedded }) => {
      const calls: { model: string; texts: string[] }[] = [];
      const env = searchEnv({ AI: fakeAi(calls) });
      expect(await run(env, input, { limit: 24 })).toEqual(result);
      expect(calls).toEqual(embedded);
    }
  );
});

describe("a list someone holds, searched", () => {
  const golden = fixture<{
    held: string[];
    results: { input: string; tier: string; found: [string, number][] }[];
  }>("own-seeds.json");
  const env = searchEnv();
  test.each(golden.results.map(r => [r.input, r] as const))(
    "%s",
    async (_, { input, tier, found }) => {
      const own = await searchOwnSeeds(env, input, golden.held);
      expect({ tier: own.tier, found: own.found.map(c => [c.seed, round(c.score)]) }).toEqual({
        tier,
        found
      });
    }
  );
});

describe("words a palette's own fields hold between them", () => {
  const env = searchEnv();
  test.each([
    ["nhl nashville", "kSPTe3fwAsOk8vq", "nhl team"],
    ["nashville hockey", "kSPTe3fwAsOk8vq", "nhl team"],
    ["hockey predators", "kSPTe3fwAsOk8vq", "nhl team"],
    ["nba lakers", "kUa4PZZb3QfsDv-Ug7_g", "nba team"],
    ["chicago hockey", "kYEQBAQ8u39u9w3yQ8Vxi5HDCwTK", "nhl team"],
    ["nfl ravens", "kSS2vGgABJkyrym", "nfl team"]
  ])("%s names its team", async (query, seed, tag) => {
    const { tier, items } = await searchPalettes(env, query);
    expect([tier, items[0]?.kseed, items[0]?.tags, items[0]?.lead]).toEqual([
      "named",
      seed,
      [tag],
      true
    ]);
  });

  test("and nothing where no palette holds them all", async () => {
    expect((await searchPalettes(env, "nhl lakers")).tier).toBe("account");
  });
});

test("what the words name, and a collection's palettes for the phrase it alone is called, head every order; a color's and a scene's do not", async () => {
  const env = searchEnv();
  const leads = async (query: string) => {
    const { items } = await searchPalettes(env, query, { limit: 96 });
    const led = items.filter(item => item.lead).length;
    expect(
      items.every((item, at) => item.lead === (at < led ? true : undefined)),
      query
    ).toBe(true);
    return [items[0]?.kseed, led];
  };
  expect(await leads("nashville")).toEqual(["kSPTe3fwAsOk8vq", 1]);
  expect(await leads("nhl team")).toEqual([expect.any(String), 25]);
  expect((await leads("sunset"))[1]).toBe(0);
  expect((await leads("blue"))[1]).toBe(0);
});

test("the palettes like a palette lead with the nearest its collections hold, then its nearest colors from anywhere", async () => {
  const env = searchEnv();
  const shipped = decodeSnapshot(searchFile("snapshot.bin"));
  const team = shipped.names
    .find(name => name.subject === "nhl team")!
    .members.map(row => shipped.seeds[row]);
  const { tier, items } = await searchPalettes(env, "kSPTe3fwAsOk8vq", { limit: 96 });
  expect(tier).toBe("similar");
  expect(items.slice(0, 6).every(item => item.lead && team.includes(item.kseed))).toBe(true);
  expect(items[6]?.lead).toBeUndefined();
  expect(items.map(item => item.kseed)).toContain("kSPTe3fwAsOk8vq");
  const alone = await searchPalettes(env, "kWiWqwzCq9lYquzeObz4Ma-w", { limit: 96 });
  expect([alone.tier, alone.items.some(item => item.lead)]).toEqual(["similar", false]);
});

test("names are read whole: a piece of a cut word names nothing, and a tag past the 80th character names its palettes", async () => {
  const env = searchEnv();
  for (const piece of ["h", "ear", "spo", "wallpa"])
    expect((await searchPalettes(env, piece)).tier, piece).toBe("account");
  const tagged = await searchPalettes(env, "visualization");
  expect([tagged.tier, tagged.items[0]?.tags]).toEqual(["named", ["sequential data", "heatmap"]]);
});

describe("words of form alone", () => {
  const shipped = decodeSnapshot(searchFile("snapshot.bin"));
  /* thirty palettes the gallery likes most, the first the most */
  const liked = shipped.seeds.slice(100, 130);
  const env = () => searchEnv({ DB: galleryDb(undefined, liked), AI: fakeAi(calls) });
  const calls: { model: string; texts: string[] }[] = [];

  test.each([
    ["gradients", "linearGradient"],
    ["Free CSS gradient generator", "linearGradient"],
    ["swatches", "linearSwatches"],
    ["color palettes", "linearSwatches"],
    ["conic palette", "angularSwatches"],
    ["the of", "linearGradient"]
  ])("%s answers the most liked palettes, drawn in the form it names", async (words, style) => {
    const found = await searchPalettes(env(), words, { limit: 24 });
    expect([found.tier, found.total, found.indexable, found.read]).toEqual([
      "vocabulary",
      30,
      false,
      { phrases: [], unread: [], excluded: [] }
    ]);
    expect(found.items.map(item => item.kseed)).toEqual(liked.slice(0, 24));
    expect(found.items.every(item => item.style === style)).toBe(true);
    expect(likedAnswer(found)).toBe(true);
    expect(calls).toEqual([]);
  });

  test("a later page reads on through them, and a gallery that lists none or cannot be read answers as before", async () => {
    const later = await searchPalettes(env(), "gradients", { limit: 24, offset: 24 });
    expect(later.items.map(item => item.kseed)).toEqual(liked.slice(24));
    const none = await searchPalettes(searchEnv(), "gradients");
    expect([none.tier, none.items, likedAnswer(none)]).toEqual(["account", [], false]);
    const whole = galleryDb(undefined, liked);
    const busy = (sql: string) => {
      if (/ORDER BY likes_count/.test(sql)) throw new Error("D1 is busy");
      return whole.prepare(sql);
    };
    const DB = { ...whole, prepare: busy, withSession: () => ({ prepare: busy }) };
    const failed = await searchPalettes(
      searchEnv({ DB: DB as unknown as D1Database }),
      "gradients"
    );
    expect([failed.tier, failed.items]).toEqual(["account", []]);
  });

  test("words that say more are read as they were: a color beside the form, a word nothing reads, and no word at all", async () => {
    const [blue, plain] = [
      await searchPalettes(env(), "blue gradients", { limit: 24 }),
      await searchPalettes(searchEnv(), "blue gradients", { limit: 24 })
    ];
    expect([blue.tier, blue.read.phrases, blue.items]).toEqual([
      "vocabulary",
      ["blue"],
      plain.items
    ]);
    expect((await searchPalettes(env(), "quibblefizz gradients")).tier).toBe("model");
    expect((await searchPalettes(env(), "!!!")).tier).toBe("account");
    // words of form that are a phrase of the vocabulary's own keep its reading
    const radial = await searchPalettes(env(), "radial gradients", { limit: 24 });
    expect([radial.tier, radial.read.phrases, likedAnswer(radial)]).toEqual([
      "vocabulary",
      ["radial gradient"],
      false
    ]);
    expect(radial.items.map(item => item.kseed)).not.toEqual(liked.slice(0, 24));
  });
});

describe("a collection's tag as another of the site's languages says it", () => {
  const shipped = decodeSnapshot(searchFile("snapshot.bin"));
  /* the shipped copy with what the site calls six tags elsewhere: one the names answer (crisp), three the vocabulary
     reads (medical imaging, sequential data, and black swatches, which names a form), and two it reads in part or not
     at all, which are the model's. Spanish says two of them with one word. Sunset is a word the vocabulary reads by
     itself, visualization one the names read, and of retro médica the vocabulary reads retro. Berge is one slip from
     a phrase of the vocabulary's (beige), nashvile one slip from a word of a palette's title and crips one from a
     collection's tag; warm ocean the vocabulary reads whole, word by word. */
  const said = encodeSnapshot({
    ...shipped,
    said: [
      ["crisp", "knackig", "tono compartido", "sunset", "berge", "warm ocean"],
      [
        "medical imaging",
        "imagen médica",
        "医用画像",
        "tono compartido",
        "visualization",
        "retro médica",
        "przy",
        "nashvile",
        "crips"
      ],
      ["sequential data", "datos secuenciales"],
      ["black swatches", "muestras negras"],
      ["swatches", "muestrazq"],
      ["zqunheard tag", "etiqueta inaudita"],
      ["zqunheard triadic no blue", "etiqueta tríada sin azul"]
    ]
  });
  const saying = (values: Parameters<typeof searchEnv>[0] = {}) =>
    searchEnv({ ASSETS: assets([], { "snapshot.bin": said }), ...values });
  const answered = ({ tier, read, total, items }: SearchResult) => ({ tier, read, total, items });

  test.each([
    ["knackig", "crisp", "named"],
    ["Knackig!", "crisp", "named"],
    ["imagen médica", "medical imaging", "vocabulary"],
    ["IMAGEN  MÉDICA", "medical imaging", "vocabulary"],
    ["医用画像", "medical imaging", "vocabulary"],
    ["datos secuenciales", "sequential data", "vocabulary"],
    ["muestras negras", "black swatches", "vocabulary"]
  ])("%s is read as %s, by the same tier, and buys nothing", async (words, tag, tier) => {
    const calls: { model: string; texts: string[] }[] = [];
    const env = saying({ AI: fakeAi(calls) });
    const [found, english] = [
      await searchPalettes(env, words, { limit: 24 }),
      await searchPalettes(env, tag, { limit: 24 })
    ];
    expect(answered(found)).toEqual(answered(english));
    expect([found.tier, found.items.length > 0, found.query, found.indexable]).toEqual([
      tier,
      true,
      words.normalize("NFKC").replace(/\s+/gu, " "),
      false
    ]);
    expect(calls).toEqual([]);
  });

  test("without the site's words for it the same search is the model's to read, or nobody's", async () => {
    const calls: { model: string; texts: string[] }[] = [];
    expect((await searchPalettes(searchEnv({ AI: fakeAi(calls) }), "imagen médica")).tier).toBe(
      "model"
    );
    expect(calls.map(call => call.texts)).toEqual([["imagen médica"]]);
    expect((await searchPalettes(searchEnv(), "knackig")).tier).toBe("account");
  });

  test("a tag that is words of form alone answers the most liked palettes in that form, and is no text for a list someone holds", async () => {
    const liked = shipped.seeds.slice(100, 130);
    const calls: { model: string; texts: string[] }[] = [];
    const env = saying({ DB: galleryDb(undefined, liked), AI: fakeAi(calls) });
    const [found, english] = [
      await searchPalettes(env, "muestrazq", { limit: 24 }),
      await searchPalettes(env, "swatches", { limit: 24 })
    ];
    expect(answered(found)).toEqual(answered(english));
    expect(found.items.map(item => [item.kseed, item.style])).toEqual(
      liked.slice(0, 24).map(seed => [seed, "linearSwatches"])
    );
    expect(calls).toEqual([]);
    // Saved keeps the reader's own words for the model, as before
    await searchOwnSeeds(env, "muestrazq", shipped.seeds.slice(0, 50));
    expect(calls.map(call => call.texts)).toEqual([["muestrazq"]]);
    // a word of another language's grammar that the site says a tag with is that tag, never the most liked
    const said = await searchPalettes(env, "przy", { limit: 24 });
    expect(answered(said)).toEqual(
      answered(await searchPalettes(env, "medical imaging", { limit: 24 }))
    );
    expect(likedAnswer(said)).toBe(false);
  });

  test("its cards are drawn in the form the tag names", async () => {
    const found = await searchPalettes(saying(), "muestras negras", { limit: 24 });
    expect(found.items.length).toBeGreaterThan(0);
    expect(found.items.every(item => item.style.endsWith("Swatches"))).toBe(true);
  });

  test("a word two tags share is the one more collections carry, and a word the vocabulary or the names read stays its own", async () => {
    const env = saying();
    const [shared, crisp] = [
      await searchPalettes(env, "tono compartido"),
      await searchPalettes(env, "crisp")
    ];
    expect(answered(shared)).toEqual(answered(crisp));
    // warm ocean is read whole word by word, with no slip: it stands as sunset does
    for (const [own, tier] of [
      ["sunset", "vocabulary"],
      ["warm ocean", "vocabulary"],
      ["visualization", "named"]
    ]) {
      const found = await searchPalettes(env, own);
      expect([own, found.tier]).toEqual([own, tier]);
      expect(answered(found)).toEqual(answered(await searchPalettes(searchEnv(), own)));
    }
  });

  test("a reading that rests on a slip gives way to it: the site's own word is no misspelling of a phrase or a name", async () => {
    const env = saying();
    const plain = searchEnv();
    for (const [words, tag, slipped] of [
      ["berge", "crisp", ["vocabulary", ["beige"]]],
      ["nashvile", "medical imaging", ["named", ["nashvile"]]],
      ["crips", "medical imaging", ["named", ["crips"]]]
    ] as const) {
      const before = await searchPalettes(plain, words, { limit: 24 });
      expect([words, before.tier, before.read.phrases]).toEqual([words, ...slipped]);
      const found = await searchPalettes(env, words, { limit: 24 });
      expect(answered(found)).toEqual(answered(await searchPalettes(env, tag, { limit: 24 })));
      expect(found.items).not.toEqual(before.items);
    }
  });

  test("a tag nothing free reads is bought once as the tag, whichever language asks", async () => {
    const calls: { model: string; texts: string[] }[] = [];
    const env = saying({ AI: fakeAi(calls) });
    const [found, english] = [
      await searchPalettes(env, "etiqueta inaudita", { limit: 24 }),
      await searchPalettes(env, "zqunheard tag", { limit: 24 })
    ];
    expect(found.tier).toBe("model");
    expect(answered(found)).toEqual(answered(english));
    expect(calls.map(call => call.texts)).toEqual([["zqunheard tag"]]);
  });

  test("the model's answer keeps the relationship the tag names and says what the tag leaves out", async () => {
    const env = saying({ AI: fakeAi() });
    const [found, english, unkept] = [
      await searchPalettes(env, "etiqueta tríada sin azul", { limit: 24 }),
      await searchPalettes(env, "zqunheard triadic no blue", { limit: 24 }),
      await searchPalettes(searchEnv({ AI: fakeAi() }), "etiqueta tríada sin azul", { limit: 24 })
    ];
    expect([found.tier, found.read.excluded]).toEqual(["model", ["blue"]]);
    expect(answered(found)).toEqual(answered(english));
    // read by its own words the same search keeps every relationship and leaves out another word
    expect(unkept.read.excluded).toEqual(["azul"]);
    expect(unkept.items).not.toEqual(found.items);
  });

  test("a list someone holds answers it as the tag too", async () => {
    const held = shipped.seeds.slice(0, 200);
    const calls: { model: string; texts: string[] }[] = [];
    const env = saying({ AI: fakeAi(calls) });
    const found = await searchOwnSeeds(env, "imagen médica", held);
    expect(found.tier).toBe("vocabulary");
    expect(found.found.length).toBeGreaterThan(0);
    expect(found).toEqual(await searchOwnSeeds(env, "medical imaging", held));
    expect(calls).toEqual([]);
    // words the vocabulary reads any of keep that reading there, as they always did
    const partly = await searchOwnSeeds(env, "retro médica", held);
    expect(partly).toEqual(await searchOwnSeeds(searchEnv(), "retro médica", held));
    expect(partly).not.toEqual(found);
    expect(calls).toEqual([]);
    // and a tag the model must read is bought as the tag's own text
    const bought = await searchOwnSeeds(env, "etiqueta inaudita", held);
    expect(bought.tier).toBe("model");
    expect(bought).toEqual(await searchOwnSeeds(env, "zqunheard tag", held));
    expect(calls.map(call => call.texts)).toEqual([["zqunheard tag"]]);
  });
});

test("without the search files a search is unavailable", async () => {
  const env = searchEnv({ ASSETS: assets(["snapshot.bin"]) });
  expect((await searchPalettes(env, "blue")).tier).toBe("unavailable");
});

describe("grabient.com's indexed searches", () => {
  /* its sitemap of searches, as it wrote them */
  const OLD = [
    "sunset",
    "ocean",
    "forest",
    "pastel",
    "neon",
    "warm",
    "cool",
    "monochrome",
    "tea",
    "blue",
    "purple",
    "cyan",
    "rose",
    "alpine",
    "indigo",
    "charcoal-%26-chocolate",
    "synthwave",
    "teal%2C-azure%2C-navy",
    "glossy",
    "party",
    "lagoon",
    "artisan",
    "refined",
    "dark-academia",
    "punk",
    "winter",
    "prairie",
    "saffron",
    "sandstone",
    "green",
    "pink",
    "red",
    "orange",
    "yellow",
    "black",
    "gold",
    "silver",
    "teal",
    "navy",
    "mint",
    "lavender",
    "beige",
    "cream",
    "sky-blue",
    "dark-blue",
    "dark-purple",
    "sage-green",
    "hot-pink",
    "blue-purple"
  ];
  const env = searchEnv();
  const crawler = new Request("https://grabient.com/palettes", {
    headers: { "User-Agent": "Mozilla/5.0 (compatible; Googlebot/2.1)" }
  });

  test.each(OLD)(
    "/palettes/%s leads in one step to a page of its own that a crawler is shown",
    async old => {
      const to = canonicalRedirect(`/palettes/${old}`);
      expect(to).toMatch(/^\/palettes\?q=/);
      expect(canonicalRedirect(to!)).toBeNull();
      const words = new URL(to!, "https://grabient.com").searchParams.get("q")!;
      const answer = await searchPalettes(env, words, { limit: 24, request: crawler });
      expect([words, answer.tier, answer.indexable, answer.items.length > 0]).toEqual([
        words,
        expect.stringMatching(/^(?:vocabulary|named)$/),
        true,
        true
      ]);
    }
  );

  test("are listed for crawlers, all but the two that lead elsewhere", async () => {
    const listed = await sitemapQueries(env);
    const moved = ["artisan", "prairie"];
    for (const old of OLD.filter(old => !moved.includes(old))) {
      const words = new URL(
        canonicalRedirect(`/palettes/${old}`)!,
        "https://grabient.com"
      ).searchParams.get("q")!;
      expect([old, listed.includes(words)]).toEqual([old, true]);
    }
    for (const old of moved) expect(listed).not.toContain(old);
  });
});
