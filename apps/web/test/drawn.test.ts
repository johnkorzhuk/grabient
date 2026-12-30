import { decodePalette } from "@grabient/engine/codec.ts";
import { readingName, readPalette, seedName } from "@grabient/engine/name.ts";
import { NAMINGS } from "@grabient/engine/naming.ts";
import type { Style } from "@grabient/engine/view.ts";
import { messageKey } from "@grabient/i18n";
import { all, run } from "@grabient/server/db/d1.ts";
import { beforeAll, describe, expect, it } from "vitest";
import { collectionItem } from "../src/features/collections/schema.ts";
import { collectionColor } from "../src/server/collections/color.ts";
import { withWritten } from "../src/server/collections/files.ts";
import { collectionPage } from "../src/server/collections/page.ts";
import { collectionBySlug } from "../src/server/collections/read.ts";
import { publicCollections } from "../src/server/collections/search.ts";
import { createCollection } from "../src/server/collections/write.ts";
import { makeDrawn, pruneDrawn } from "../src/server/drawn/make.ts";
import { paletteFacts } from "../src/server/editor/facts.ts";
import { listQuery, publicList } from "../src/server/gallery/cache.ts";
import { homeHead } from "../src/server/gallery/home.ts";
import { listPalettes } from "../src/server/gallery/list.ts";
import { keepTranslations } from "../src/server/mcp/admin/translations.ts";
import { shownPalettes } from "../src/server/search/items.ts";
import { get, makeAccount, seedOf, type TestEnv, testEnv, unique } from "./helpers.ts";

/* What the ten-minute job works out once for pages, over the real migrations: a page reads the same whether the job has
   run, has not, or its tables are not there yet. */

const HUES = [
  "#ff0055",
  "#00aaff",
  "#ffcc00",
  "#22cc66",
  "#7733ff",
  "#ff8800",
  "#114488",
  "#eeddcc"
];
const SEEDS = HUES.flatMap((a, i) =>
  HUES.slice(i + 1).map((b, k) => seedOf(a, HUES[(i + k * 3) % HUES.length]!, b))
);
const VIEWS: [Style, number][] = [
  ["linearGradient", 7],
  ["linearSwatches", 5],
  ["radialGradient", 9],
  ["angularSwatches", 12]
];
/* the looks some of them keep: an effect and how it plays, or a soft and a grain (features/editor/look.ts) */
const LOOKS = ["style=silk&speed=0.5", undefined, "soft=40&grain=20", undefined, "style=glass"];

let env: TestEnv;
const slugs: string[] = [];

beforeAll(async () => {
  env = testEnv();
  let t = 1_700_000_000_000;
  for (const [i, seed] of SEEDS.slice(0, 16).entries()) {
    const [style, steps] = VIEWS[i % 4]!;
    await run(
      env.DB,
      `INSERT OR REPLACE INTO k_palettes (seed, style, steps, angle, likes_count, created_at, hot, rising, look)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      seed,
      style,
      steps,
      (i * 45) % 361,
      (i * 7) % 5,
      t++,
      i % 6,
      (i * 3) % 7,
      LOOKS[i % 5] ?? null
    );
  }
  for (const [i, seed] of SEEDS.entries())
    await run(
      env.DB,
      `INSERT OR REPLACE INTO k_palette_texts (seed, title, embed, created_at, updated_at) VALUES (?, ?, ?, ?, ?)`,
      seed,
      ["Tropical surge", "Navy night", "Muted red dusk", "Vivid sunset"][i % 4]!,
      ["A vivid pink blend.", "Gray and calm.", ""][i % 3]!,
      t,
      t
    );
  for (let n = 0; n < 4; n++) {
    const made = await createCollection(
      env,
      { kind: "agent", id: "grabient" },
      {
        title: unique(["Ocean", "Sunset", "Forest", "Neon"][n]!),
        description: "Colors of a place.",
        tags: ["blue", "sunset", "no such word"],
        visibility: "public",
        items: SEEDS.slice(n * 5, n * 5 + 14).map((seed, i) => {
          const [style, steps] = VIEWS[(i + n) % 4]!;
          const item = collectionItem({ seed, style, steps, angle: 90, look: LOOKS[(i + n) % 5] })!;
          return i % 5 ? item : { ...item, title: "A name of its own" };
        })
      }
    );
    slugs.push(made.slug);
  }
  const { id, title, description } = (await env.DB.prepare(
    "SELECT id, title, description FROM k_collections WHERE slug = ?"
  )
    .bind(slugs[0])
    .first<{ id: string; title: string; description: string }>())!;
  await keepTranslations(
    env,
    "de",
    [
      {
        id,
        slug: slugs[0]!,
        source: messageKey(`${title}\n${description}`),
        title: "Meer",
        description: "Farben eines Orts.",
        note: ""
      }
    ],
    [{ tag: "blue", word: "blau", note: "" }]
  );
});

/* what every page reads that the job may have worked out, without the moments it was read at */
async function pages() {
  const request = get("/");
  const plain = <T extends { fetchedAt?: number }>({ fetchedAt: _, ...rest }: T) => rest;
  const lists = await Promise.all(
    (["popular", "rising", "hot"] as const).flatMap(sort =>
      ([null, "de"] as const).map(lang => publicCollections(env, { sort, limit: 96 }, { lang }))
    )
  );
  return {
    lists: lists.map(plain),
    searched: plain(
      await publicCollections(env, { query: "ocean", sort: "popular" }, { lang: "de" })
    ),
    named: plain(await publicCollections(env, { sort: "popular" }, { previews: "first" })),
    ours: await Promise.all(
      slugs.flatMap(slug => [collectionPage(env, slug, null), collectionPage(env, slug, "de")])
    ),
    none: await collectionPage(env, "no-such-collection", null),
    home: plain((await homeHead(env, request, "")).head),
    shown: [...(await shownPalettes(env, SEEDS, true)).items],
    facts: (
      await Promise.all(SEEDS.map(seed => paletteFacts(seed, decodePalette(seed)!, "en", env)))
    ).map(facts => ({ ...facts, readAt: 0 }))
  };
}
type Pages = Awaited<ReturnType<typeof pages>>;
let before: Pages;

describe("what the job works out once", () => {
  it("changes nothing a page reads, a run at a time", async () => {
    before = await pages();
    expect(before.lists[0]!.items.length).toBeGreaterThanOrEqual(4);
    expect(before.lists[1]!.items.map(item => item.title)).toContain("Meer");
    expect(before.ours[0]!.doc?.tagColors?.map(colors => colors.length > 0)).toEqual([
      true,
      true,
      false
    ]);
    expect(before.ours[0]!.doc?.items.some(item => item.written)).toBe(true);
    expect(before.ours[1]!.doc?.tags[0]).toBe("blau");
    expect(before.none).toEqual({ doc: null, private: false });
    // the looks kept show wherever a card draws one
    for (const cards of [
      before.lists[0]!.items.flatMap(item => item.preview),
      before.named.items.flatMap(item => item.preview),
      before.ours[0]!.doc!.items,
      before.home.palettes,
      before.shown.map(([, item]) => item)
    ])
      for (const look of LOOKS)
        if (look)
          expect(cards.map(card => card.look?.split("&") ?? [])).toContainEqual(
            expect.arrayContaining(look.split("&"))
          );

    const first = await makeDrawn(env, { names: 7, checks: 5 });
    expect([first.names, first.checks]).toEqual([7, 5]);
    expect(first.strips).toBeGreaterThanOrEqual(4);
    expect(await pages()).toEqual(before);
    while ((await makeDrawn(env)).names);
    expect(await pages()).toEqual(before);
    // and then has nothing to do
    expect(await makeDrawn(env)).toEqual({ names: 0, checks: 0, strips: 0 });
  });

  it("names every palette as its curve does, and hands the names to the cards", async () => {
    const kept = await all<{ seed: string; view: string; name: string }>(
      env.DB,
      "SELECT seed, view, name FROM k_names"
    );
    expect(kept.length).toBeGreaterThanOrEqual(SEEDS.length);
    NAMINGS.clear();
    await publicCollections(env, { sort: "popular", limit: 96 });
    await collectionPage(env, slugs[3]!, null);
    await homeHead(env, get("/"), "");
    expect(NAMINGS.size).toBeGreaterThan(SEEDS.length / 2);
    for (const [key] of NAMINGS) {
      const [seed, view] = key.split(" ") as [string, string];
      const [, style, steps] = /^(\D+)(\d*)$/.exec(view)! as unknown as [string, Style, string];
      expect(seedName(seed, style, Number(steps) || 7), key).toBe(
        readingName(readPalette(decodePalette(seed)!, style, Number(steps) || 7))
      );
    }
    // no page is sent one
    expect(JSON.stringify(await pages())).not.toMatch(/"said":|"\d+ \[\[/);
    expect(await listPalettes(env, { sort: "popular" })).not.toHaveProperty("said");
  });

  it("hands a list's names to its cards from the record cache as from the database, and sends none of them", async () => {
    const waits: Promise<unknown>[] = [];
    const query = listQuery({ sort: "popular" });
    const page = async (list: typeof listPalettes) => {
      NAMINGS.clear();
      const read = await publicList(env, get("/palettes"), query, work => waits.push(work), list);
      await Promise.all(waits.splice(0));
      return read;
    };
    const read = await page(listPalettes);
    expect(read).not.toHaveProperty("said");
    expect(read.items.some(item => item.look)).toBe(true);
    const named = [...NAMINGS];
    expect(named.length).toBeGreaterThan(read.items.length / 2);
    const unread = async () => {
      throw new Error("The record holds this page.");
    };
    expect(await page(Object.assign(unread, { say: listPalettes.say }))).toEqual(read);
    expect([...NAMINGS]).toEqual(named);
  });

  it("is passed over where a collection changed since, and made again by the next run", async () => {
    const slug = slugs[1]!;
    await run(
      env.DB,
      `DELETE FROM k_collection_items WHERE position < 3
       AND collection_id = (SELECT id FROM k_collections WHERE slug = ?)`,
      slug
    );
    await run(env.DB, "UPDATE k_collections SET updated_at = updated_at + 1 WHERE slug = ?", slug);
    const seeds = async () =>
      (await publicCollections(env, { sort: "popular", limit: 96 })).items
        .find(item => item.slug === slug)!
        .preview.map(item => item.seed);
    const now = await seeds();
    expect(now).toHaveLength(11);
    expect(await makeDrawn(env)).toEqual({ names: 0, checks: 0, strips: 1 });
    expect(await seeds()).toEqual(now);
    // a like moves the sum of a collection's likes, not its time: its strip is passed over at once too
    const untrue = () =>
      all<{ slug: string }>(
        env.DB,
        `SELECT c.slug FROM k_collections c JOIN k_collection_strips s ON s.collection_id = c.id
         WHERE s.of <> c.updated_at OR s.likes <> c.likes_sum`
      );
    expect(await untrue()).toEqual([]);
    await run(env.DB, "UPDATE k_palettes SET likes_count = 99 WHERE seed = ?", now[5]!);
    expect((await untrue()).map(row => row.slug)).toContain(slug);
    const after = await seeds();
    expect(after[0]).toBe(now[5]);
    expect((await makeDrawn(env)).strips).toBeGreaterThan(0);
    expect(await untrue()).toEqual([]);
    expect(await seeds()).toEqual(after);
    // one of a palette past the strip's leaves the strip as it was, and it stands again after the next run
    await run(
      env.DB,
      "UPDATE k_collections SET likes_sum = likes_sum + 1 WHERE slug = ?",
      slugs[0]!
    );
    expect(await makeDrawn(env)).toEqual({ names: 0, checks: 0, strips: 1 });
    expect(await untrue()).toEqual([]);
    await run(env.DB, "DELETE FROM k_collection_strips");
    expect(await seeds()).toEqual(after);
  });

  it("carries a look as its row keeps it, which a page reads by the rules of the day", async () => {
    const slug = slugs[0]!;
    const shown = async () =>
      (await publicCollections(env, { sort: "popular", limit: 96 })).items.find(
        item => item.slug === slug
      )!.preview;
    await makeDrawn(env);
    const [kept, ...rest] = await shown();
    // a strip an older deploy left, whose look this one writes another way
    const older = "speed=2&angle=11&style=glass&of=another-day";
    await run(
      env.DB,
      `UPDATE k_collection_strips SET popular = json_set(popular, '$.preview[0].look', ?)
       WHERE collection_id = (SELECT id FROM k_collections WHERE slug = ?)`,
      older,
      slug
    );
    const { look: _, ...plain } = kept!;
    expect(await shown()).toEqual([{ ...plain, look: "style=glass&speed=2" }, ...rest]);
    await run(
      env.DB,
      `UPDATE k_collection_strips SET popular = json_set(popular, '$.preview[0].look', ?)
       WHERE collection_id = (SELECT id FROM k_collections WHERE slug = ?)`,
      "style=an-effect-gone",
      slug
    );
    expect(await shown()).toEqual([plain, ...rest]);
    // and the next run writes the row's own again
    await run(
      env.DB,
      "UPDATE k_collection_strips SET mark = '' WHERE popular LIKE '%effect-gone%'"
    );
    expect((await makeDrawn(env)).strips).toBe(1);
    expect(await shown()).toEqual([kept, ...rest]);
  });

  it("checks a written title anew where its words were changed by hand, its time left as it was", async () => {
    const [text] = await all<{ seed: string; title: string }>(
      env.DB,
      `SELECT t.seed, t.title FROM k_palette_texts t JOIN k_title_checks h ON h.seed = t.seed AND h.holds & 1
       ORDER BY t.seed LIMIT 1`
    );
    const holds = () =>
      all<{ holds: number }>(env.DB, "SELECT holds FROM k_title_checks WHERE seed = ?", text!.seed);
    const say = (title: string) =>
      run(env.DB, "UPDATE k_palette_texts SET title = ? WHERE seed = ?", title, text!.seed);
    // a palette has every color of these four for its title at most by chance, and no palette here does
    await say("Black white red and green");
    expect(await holds()).toEqual([]);
    expect(await makeDrawn(env)).toMatchObject({ names: 0, checks: 1 });
    expect((await holds())[0]!.holds & 1).toBe(0);
    await say(text!.title);
    expect((await makeDrawn(env)).checks).toBe(1);
    expect((await holds())[0]!.holds & 1).toBe(1);
  });

  it("makes the checks and the strips where the names cannot be made, and the run fails at its end", async () => {
    const shown = await pages();
    await run(env.DB, "DELETE FROM k_names");
    await run(env.DB, "DELETE FROM k_title_checks");
    await run(env.DB, "DELETE FROM k_collection_strips");
    await run(
      env.DB,
      `CREATE TRIGGER no_names BEFORE INSERT ON k_names BEGIN SELECT RAISE(ABORT, 'no names today'); END`
    );
    await expect(makeDrawn(env)).rejects.toThrow(/no names today/);
    await run(env.DB, "DROP TRIGGER no_names");
    const count = async (table: string) =>
      (await all<{ n: number }>(env.DB, `SELECT COUNT(*) AS n FROM ${table}`))[0]!.n;
    expect(await count("k_names")).toBe(0);
    expect(await count("k_title_checks")).toBeGreaterThan(0);
    expect(await count("k_collection_strips")).toBeGreaterThanOrEqual(4);
    while ((await makeDrawn(env)).names);
    expect(await pages()).toEqual(shown);
  });

  it("is passed over where another rule made it, a strip's names among it", async () => {
    const slug = slugs[2]!;
    const wrong = `2 ${JSON.stringify([[], ["black"], 0])}`;
    await run(env.DB, "UPDATE k_names SET rule = rule - 1, name = ?", wrong);
    await run(
      env.DB,
      `UPDATE k_collection_strips SET rule = '0-1', colors = '["#000000"]', tags = '[]',
       popular = json_set(popular, '$.said[0]', ?), rising = popular`,
      wrong
    );
    NAMINGS.clear();
    expect((await collectionPage(env, slug, null)).doc?.tagColors?.[0]?.length).toBeGreaterThan(0);
    await publicCollections(env, { sort: "popular", limit: 96 });
    for (const said of NAMINGS.values()) expect(said).not.toBe(wrong);
    const made = await makeDrawn(env);
    expect(made.strips).toBeGreaterThanOrEqual(4);
    expect(made.names).toBeGreaterThan(0);
  });

  it("keeps the colors of tags where the search's files cannot be read, and makes no strip without them", async () => {
    const tagsOf = () =>
      all<{ tags: string }>(env.DB, "SELECT tags FROM k_collection_strips ORDER BY collection_id");
    const kept = await tagsOf();
    const blind = {
      ...env,
      ASSETS: { fetch: async () => new Response(null, { status: 503 }) } as unknown as Fetcher
    };
    // every turn of the tags' colors in one go
    for (let turn = 0; turn < 12; turn++) await makeDrawn(blind, { now: turn * 600_000 });
    expect(await tagsOf()).toEqual(kept);
    await run(env.DB, "DELETE FROM k_collection_strips");
    expect((await makeDrawn(blind)).strips).toBe(0);
    await makeDrawn(env);
    expect(await tagsOf()).toEqual(kept);
  });

  it("lets go of a collection that is public no more, and of palettes the site shows no more", async () => {
    const slug = slugs[3]!;
    const strips = () =>
      all(
        env.DB,
        `SELECT 1 FROM k_collection_strips s JOIN k_collections c ON c.id = s.collection_id WHERE c.slug = ?`,
        slug
      );
    expect(await strips()).toHaveLength(1);
    await run(env.DB, "UPDATE k_collections SET visibility = 'private' WHERE slug = ?", slug);
    expect(await collectionPage(env, slug, null)).toEqual({ doc: null, private: true });
    expect(await collectionPage(env, slug, "de")).toEqual({ doc: null, private: true });
    const listed = await publicCollections(env, { sort: "popular", limit: 96 });
    expect(listed.items.map(item => item.slug)).not.toContain(slug);
    await makeDrawn(env);
    expect(await strips()).toHaveLength(0);
    await run(env.DB, "UPDATE k_collections SET visibility = 'public' WHERE slug = ?", slug);
    await makeDrawn(env);
    expect(await strips()).toHaveLength(1);

    expect(await pruneDrawn(env)).toEqual({ names: 0, checks: 0 });
    await run(env.DB, "INSERT INTO k_names VALUES ('kGone', 'linearGradient', 1, '')");
    await run(env.DB, "INSERT INTO k_title_checks VALUES ('kGone', 1, 1, 3)");
    expect(await pruneDrawn(env)).toEqual({ names: 1, checks: 1 });
  });

  it("calls a palette by its written title where the collection's own is its reader's alone", async () => {
    const account = await makeAccount(env);
    const made = await createCollection(
      env,
      { kind: "user", id: account.id },
      {
        title: unique("Mine"),
        description: "",
        tags: [],
        visibility: "public",
        items: SEEDS.slice(0, 8).map((seed, i) => ({
          ...collectionItem({ seed, style: "linearGradient", steps: 7, angle: 90 })!,
          ...(i % 2 ? { title: "A name for me alone" } : {})
        }))
      }
    );
    const page = (await collectionPage(env, made.slug, null)).doc!;
    const read = (await collectionBySlug(env, made.slug))!;
    expect(page.items).toEqual((await withWritten(env, read)).items);
    expect(JSON.stringify(page)).not.toContain("A name for me alone");
    expect(page.items.some((item, i) => i % 2 && item.written)).toBe(true);
  });

  it("shows a collection's page whole where its one trip fails, a read at a time", async () => {
    const failing: D1Database = new Proxy(env.DB, {
      get(target, key) {
        if (key === "withSession") return () => failing;
        if (key === "batch")
          return async () => {
            throw new Error("D1_ERROR: too many SQL variables");
          };
        const value = Reflect.get(target, key);
        return typeof value === "function" ? value.bind(target) : value;
      }
    });
    // a collection of one color comes with the color's shades and the ones that go with it, either way
    const { slug: burgundy } = await createCollection(
      env,
      { kind: "agent", id: "grabient" },
      {
        title: "Burgundy gradients",
        description: "",
        tags: ["burgundy"],
        visibility: "public",
        items: SEEDS.slice(0, 6).map(
          seed => collectionItem({ seed, style: "linearGradient", steps: 7, angle: 90 })!
        )
      },
      { slug: "burgundy-gradients" }
    );
    const kin = (await collectionColor(burgundy))!.related;
    expect(kin.length).toBeGreaterThan(0);
    expect((await collectionPage(env, burgundy, null)).doc?.color).toEqual({ related: kin });
    expect((await collectionPage(env, slugs[0]!, null)).doc).not.toHaveProperty("color");
    for (const locale of [null, "de"] as const)
      for (const slug of [slugs[0]!, burgundy, "no-such-collection"])
        expect(await collectionPage({ ...env, DB: failing }, slug, locale)).toEqual(
          await collectionPage(env, slug, locale)
        );
  });

  it("asks a database with too much to do once, and lets the page say so", async () => {
    let asks = 0;
    const busy: D1Database = new Proxy(env.DB, {
      get(target, key) {
        if (key === "withSession") return () => busy;
        if (key === "batch" || key === "prepare")
          return (...args: never[]) => {
            if (key === "prepare") return target.prepare(...(args as unknown as [string]));
            asks++;
            throw new Error("D1_ERROR: D1 DB is overloaded. Requests queued for too long.");
          };
        const value = Reflect.get(target, key);
        return typeof value === "function" ? value.bind(target) : value;
      }
    });
    await expect(collectionPage({ ...env, DB: busy }, slugs[0]!, null)).rejects.toThrow(
      "overloaded"
    );
    expect(asks).toBe(1);
  });

  it("is done without where the tables are not there yet", async () => {
    await makeDrawn(env);
    const with_ = await pages();
    for (const table of ["k_names", "k_title_checks", "k_collection_strips"])
      await run(env.DB, `ALTER TABLE ${table} RENAME TO ${table}_aside`);
    expect(await pages()).toEqual(with_);
    for (const table of ["k_names", "k_title_checks", "k_collection_strips"])
      await run(env.DB, `ALTER TABLE ${table}_aside RENAME TO ${table}`);
  });
});
