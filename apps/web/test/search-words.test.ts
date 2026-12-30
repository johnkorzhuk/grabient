import { run } from "@grabient/server/db/d1.ts";
import { describe, expect, it } from "vitest";
import { publicCollections } from "../src/server/collections/search.ts";
import { keepTranslations } from "../src/server/mcp/admin/translations.ts";
import { searchPalettes } from "../src/server/search/search.ts";
import { shippedSnapshot, snapshotKey } from "../src/server/search/snapshot.ts";
import { readMark, syncSnapshot } from "../src/server/search/sync.ts";
import {
  freshIsolate,
  makeAccount,
  makeAdmin,
  seedOf,
  type TestEnv,
  testEnv,
  unique
} from "./helpers.ts";

/* The search as a database's own rows make it, through the schedule's build and a fresh isolate's read of the stored
   copy: whose words for their palettes it reads, the mark that says when to build, and the collection-mates that lead
   the palettes like a palette. */

/* palettes in the gallery, enough of them that the nearest twelfth of the site is a few palettes deep */
async function gallery(env: TestEnv, seeds: readonly string[]) {
  const now = Date.now();
  await env.DB.batch(
    seeds.map(seed =>
      env.DB.prepare(
        "INSERT OR IGNORE INTO k_palettes (seed, style, steps, angle, created_at) VALUES (?, 'linearGradient', 7, 90, ?)"
      ).bind(seed, now)
    )
  );
}

type Owner = { kind: "agent" | "user"; id: string };
const GRABIENT: Owner = { kind: "agent", id: "a" };

/* a collection of these palettes in order, as its owner keeps it, each given these words */
async function collection(
  env: TestEnv,
  owner: Owner,
  visibility: "public" | "private",
  title: string,
  seeds: readonly string[],
  words: { title?: string; description?: string } = {}
) {
  const now = Date.now();
  const id = unique("c").replace(/[^a-z0-9]/g, "");
  await run(
    env.DB,
    `INSERT INTO k_collections (id, slug, owner_kind, owner_id, title, description, tags, visibility, item_count, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, '', '[]', ?, ?, ?, ?)`,
    id,
    `c-${id}`,
    owner.kind,
    owner.id,
    title,
    visibility,
    seeds.length,
    now,
    now
  );
  for (const [position, seed] of seeds.entries())
    await run(
      env.DB,
      `INSERT INTO k_collection_items (collection_id, position, seed, style, steps, angle, created_at, title, description)
       VALUES (?, ?, ?, 'linearGradient', 7, 90, ?, ?, ?)`,
      id,
      position,
      seed,
      now,
      words.title ?? null,
      words.description ?? null
    );
  return id;
}

/* a word no vocabulary, title or tag holds: the uuid's 32 digits as letters, since its letters alone may be as few as
   two, and a word that short can stand inside another case's word (zqzqnaa in zqzqnaab, 9 Dec 2026) */
const word = (stem: string) =>
  `zq${stem}${crypto
    .randomUUID()
    .replace(/-/g, "")
    .replace(/\d/g, d => "ghijklmnop"[Number(d)])}`;

/* the stored copy as text, after the build the schedule's next run makes */
async function built(env: TestEnv): Promise<string> {
  expect(await syncSnapshot(env)).toMatchObject({ status: "built" });
  const stored = await env.SEARCH_SNAPSHOTS!.get(snapshotKey("v1"));
  return new TextDecoder().decode(await stored!.arrayBuffer()).toLowerCase();
}

describe("the words public collections give their palettes", () => {
  it("are searched where anyone may read them, Grabient's and an admin's, and never leave D1 otherwise", async () => {
    const env = testEnv();
    const admin = await makeAdmin(env);
    const person = await makeAccount(env);
    const theirs = { kind: "user", id: person.id } as const;
    const admins = { kind: "user", id: admin.id } as const;
    const cases = [
      { who: "Grabient's", owner: GRABIENT, visibility: "public", read: true },
      { who: "an admin's", owner: admins, visibility: "public", read: true },
      // public as no write of a person's could make it, so the words alone keep it to them
      { who: "a person's", owner: theirs, visibility: "public", read: false },
      { who: "an admin's private", owner: admins, visibility: "private", read: false },
      { who: "a person's private", owner: theirs, visibility: "private", read: false }
    ] as const;
    const given = [];
    for (const [i, c] of cases.entries()) {
      const seed = seedOf(`#${i}a${i}f4c`, "#f2c14e", `#1b${i}98b`);
      const words = [word("t"), `Zq${word("n")}`, `Zq${word("n")}`];
      const description = `Home gold of the ${words[1]}, at the ${words[2]}.`;
      await collection(env, c.owner, c.visibility, unique("Words"), [seed], {
        title: words[0],
        description
      });
      given.push({ ...c, seed, words });
    }
    const stored = await built(env);
    for (const c of given)
      for (const w of c.words)
        expect([c.who, w, stored.includes(w.toLowerCase())]).toEqual([c.who, w, c.read]);
    const isolate = freshIsolate(env);
    for (const c of given)
      for (const w of c.words) {
        const { tier, items } = await searchPalettes(isolate, w);
        expect([c.who, w, tier, items[0]?.kseed, items[0]?.lead]).toEqual(
          c.read ? [c.who, w, "named", c.seed, true] : [c.who, w, "account", undefined, undefined]
        );
      }
  });

  it("join the palette's written title, and a word of either finds it from a fresh isolate", async () => {
    const env = testEnv();
    const admin = await makeAdmin(env);
    const seed = seedOf("#3d1f5c", "#f2c14e", "#1b998b");
    const [written, given] = [word("w"), word("t")];
    await run(
      env.DB,
      "INSERT INTO k_palette_texts (seed, title, embed, created_at, updated_at) VALUES (?, ?, '', ?, ?)",
      seed,
      written,
      Date.now(),
      Date.now()
    );
    await collection(env, { kind: "user", id: admin.id }, "public", unique("Words"), [seed], {
      title: given
    });
    await built(env);
    const isolate = freshIsolate(env);
    for (const w of [written, given]) {
      const { tier, items } = await searchPalettes(isolate, w);
      expect([w, tier, items[0]?.kseed, items[0]?.lead]).toEqual([w, "named", seed, true]);
    }
  });

  it("leave the next build once the owner is no admin, and come back with the role; a new title and a private collection rebuild too", async () => {
    const env = testEnv();
    const admin = await makeAdmin(env);
    const seed = seedOf("#5a2d82", "#f2c14e", "#1b998b");
    const [first, second, name] = [word("t"), word("t"), `Zq${word("n")}`];
    const id = await collection(
      env,
      { kind: "user", id: admin.id },
      "public",
      "Tide lines",
      [seed],
      {
        title: first,
        description: `Home gold of the ${name}.`
      }
    );
    const role = (to: string) =>
      run(env.DB, "UPDATE auth_user SET role = ? WHERE id = ?", to, admin.id);
    // the title and the name its description writes
    const held = (stored: string) => [first, name.toLowerCase()].map(w => stored.includes(w));
    expect(held(await built(env))).toEqual([true, true]);
    await role("user");
    expect(held(await built(env))).toEqual([false, false]);
    await role("admin");
    expect(held(await built(env))).toEqual([true, true]);

    // as every app path writes a palette's words: with the collection's time
    await run(
      env.DB,
      "UPDATE k_collection_items SET title = ? WHERE collection_id = ?",
      second,
      id
    );
    await run(
      env.DB,
      "UPDATE k_collections SET updated_at = ? WHERE id = ?",
      Date.now() + 1000,
      id
    );
    const renamed = await built(env);
    expect([renamed.includes(first), renamed.includes(second)]).toEqual([false, true]);
    expect((await searchPalettes(freshIsolate(env), second)).items[0]?.kseed).toBe(seed);

    await run(
      env.DB,
      "UPDATE k_collections SET visibility = 'private', updated_at = ? WHERE id = ?",
      Date.now() + 2000,
      id
    );
    expect((await built(env)).includes(second)).toBe(false);
    expect((await searchPalettes(freshIsolate(env), second)).tier).toBe("account");
  });
});

describe("a collection's tag as another of the site's languages says it", () => {
  it("is searched as the tag from the built copy, and a language's new word for it builds again", async () => {
    const env = testEnv();
    const seed = seedOf("#2f4b3c", "#f2c14e", "#1b998b");
    const [tag, spanish, german] = [word("g"), word("s"), word("d")];
    const id = await collection(env, GRABIENT, "public", unique("Words"), [seed]);
    await run(env.DB, "UPDATE k_collections SET tags = ? WHERE id = ?", JSON.stringify([tag]), id);
    // a word for a tag no public collection carries is no part of the build
    const stray = word("x");
    await keepTranslations(
      env,
      "es",
      [],
      [
        { tag, word: spanish.toUpperCase(), note: "" },
        { tag: word("n"), word: stray, note: "" }
      ]
    );
    const stored = await built(env);
    expect([stored.includes(spanish), stored.includes(stray)]).toEqual([true, false]);

    const isolate = freshIsolate(env);
    const english = await searchPalettes(isolate, tag);
    const found = await searchPalettes(isolate, spanish);
    expect([found.tier, found.query, found.items[0]?.kseed, found.items[0]?.lead]).toEqual([
      "named",
      spanish,
      seed,
      true
    ]);
    expect([found.read, found.items]).toEqual([english.read, english.items]);
    // a language that has no word for it yet reads none, and nothing new is no build, once a new site's tags are read
    expect((await searchPalettes(isolate, german)).tier).toBe("account");
    for (let runs = 0; runs < 20; runs++)
      if ((await syncSnapshot(env)).status === "unchanged") break;
    expect(await syncSnapshot(env)).toMatchObject({ status: "unchanged" });

    await keepTranslations(env, "de", [], [{ tag, word: german, note: "" }]);
    expect((await built(env)).includes(german)).toBe(true);
    const later = await searchPalettes(freshIsolate(env), german);
    expect([later.tier, later.items[0]?.kseed]).toEqual(["named", seed]);

    // a word changed where it stands moves only the latest time, and an older word taken away only the count
    const other = word("o");
    await run(
      env.DB,
      "UPDATE k_translations SET title = ?, updated_at = updated_at + 1000 WHERE kind = 'tag' AND locale = 'de' AND key = ?",
      other,
      tag
    );
    const changed = await built(env);
    expect([changed.includes(other), changed.includes(german)]).toEqual([true, false]);
    await run(
      env.DB,
      "DELETE FROM k_translations WHERE kind = 'tag' AND locale = 'es' AND key = ?",
      tag
    );
    const fewer = await built(env);
    expect([fewer.includes(other), fewer.includes(spanish)]).toEqual([true, false]);
    expect(await syncSnapshot(env)).toMatchObject({ status: "unchanged" });
  });
});

describe("the collections' search of a tag as another language says it", () => {
  /* a collection as the app writes it: with its tags, its description and the text its letters are searched in */
  async function written(
    env: TestEnv,
    title: string,
    seed: string,
    words: { tags?: string[]; description?: string; later?: number } = {}
  ) {
    const id = await collection(env, GRABIENT, "public", title, [seed]);
    const tags = words.tags ?? [];
    await run(
      env.DB,
      "UPDATE k_collections SET tags = ?, description = ?, search_text = ?, updated_at = updated_at + ? WHERE id = ?",
      JSON.stringify(tags),
      words.description ?? "",
      [title, words.description ?? "", ...tags].join(" ").toLowerCase(),
      words.later ?? 0,
      id
    );
    return `c-${id}`;
  }

  it("names the collections that carry the tag and orders them as the tag's own search does, guessing at nothing", async () => {
    const env = testEnv();
    const [tag, spanish] = [word("c"), word("p")];
    // one letter of the tag changed: a title a letter off is a guess, which a collection named for the tag leads. q is
    // no letter a word's uuid gives (a to p), so the letter always changes
    const near = `${tag.slice(0, 5)}q${tag.slice(6)}`;
    const titled = await written(
      env,
      unique(`${tag} lights`),
      seedOf("#3a2f6b", "#f2c14e", "#1b998b")
    );
    const tagged = await written(env, unique("Carried"), seedOf("#3b306c", "#f3c24f", "#1c9a8c"), {
      tags: [tag]
    });
    const mentioning = await written(
      env,
      unique(`${near} hall`),
      seedOf("#3c316d", "#f4c350", "#1d9b8d"),
      { description: `Seen from the ${tag}.`, later: 5000 }
    );
    await keepTranslations(env, "es", [], [{ tag, word: spanish, note: "" }]);
    await built(env);

    const isolate = freshIsolate(env);
    const asked = (query: string) =>
      publicCollections(isolate, { query, sort: "popular" }, { model: true });
    const [english, found, none] = [await asked(tag), await asked(spanish), await asked(word("z"))];
    expect(english.items.map(c => c.slug)).toEqual([titled, tagged, mentioning]);
    expect([found.query, found.items.map(c => c.slug)]).toEqual([
      spanish,
      [titled, tagged, mentioning]
    ]);
    expect(found).not.toHaveProperty("guessed");
    expect(none.items).toEqual([]);
  });

  it("leaves a word a collection's own title writes to that collection, and gives the model the reader's words for a tag of form", async () => {
    const env = testEnv();
    const [tag, own, form] = [word("c"), word("o"), word("f")];
    const carrier = await written(env, unique("Carried"), seedOf("#42356f", "#f5c451", "#1e9c8e"), {
      tags: [tag, "gradients"]
    });
    const named = await written(
      env,
      unique(`${own} nights`),
      seedOf("#43366f", "#f6c552", "#1f9d8f")
    );
    // the site says the tag with a word another collection is called by, and gradients with a word of its own
    await keepTranslations(
      env,
      "de",
      [],
      [
        { tag, word: own, note: "" },
        { tag: "gradients", word: form, note: "" }
      ]
    );
    await built(env);

    const texts: string[] = [];
    const AI = {
      run: async (_: string, input: { text: string[] }) => {
        texts.push(...input.text);
        return { data: input.text.map(() => Array.from({ length: 768 }, (_, i) => Math.sin(i))) };
      }
    } as unknown as Ai;
    const isolate = freshIsolate(env);
    const asked = (query: string) =>
      publicCollections({ ...isolate, AI }, { query, sort: "popular" }, { model: true });
    const stood = await asked(own);
    expect(stood.items.map(c => c.slug)).toContain(named);
    expect(stood.items[0]?.slug).toBe(named);
    // gradients is no text for the model, so the reader's own word is read, and the letters are the tag's
    texts.length = 0;
    const formed = await asked(form);
    expect(texts).toEqual([form]);
    expect(formed.items.map(c => c.slug)).toContain(carrier);
  });
});

describe("a tag that is words of form alone", () => {
  it("answers the gallery's most liked palettes drawn in its form, as the site's word for it in another language does", async () => {
    const env = testEnv();
    const seeds = [
      seedOf("#102a43", "#f0b429", "#829ab1"),
      seedOf("#243b53", "#de911d", "#9fb3c8"),
      seedOf("#334e68", "#cb6e17", "#bcccdc")
    ];
    await gallery(env, seeds);
    // liked past every other palette of the gallery, the last the most
    for (const [at, seed] of seeds.entries())
      await run(
        env.DB,
        "UPDATE k_palettes SET likes_count = ? WHERE seed = ?",
        1_000_000 + at,
        seed
      );
    const id = await collection(env, GRABIENT, "public", unique("Words"), [seeds[0]]);
    await run(
      env.DB,
      "UPDATE k_collections SET tags = ? WHERE id = ?",
      JSON.stringify(["swatches"]),
      id
    );
    const spanish = word("m");
    await keepTranslations(env, "es", [], [{ tag: "swatches", word: spanish, note: "" }]);
    await built(env);

    const isolate = freshIsolate(env);
    const english = await searchPalettes(isolate, "swatches");
    expect([english.tier, english.items.slice(0, 3).map(item => [item.kseed, item.style])]).toEqual(
      ["vocabulary", [...seeds].reverse().map(seed => [seed, "linearSwatches"])]
    );
    const found = await searchPalettes(isolate, spanish);
    expect([found.tier, found.query, found.items]).toEqual(["vocabulary", spanish, english.items]);
  });
});

describe("a palette's collection-mates", () => {
  it("lead the palettes like it from the built copy, and a palette an admin voted out of the collection is no mate and takes its words with it", async () => {
    const env = testEnv();
    await gallery(env, (await shippedSnapshot(env)).seeds.slice(0, 40));
    const [first, kept, out] = [
      seedOf("#0b1d3a", "#4a6fa5", "#c9d6ea"),
      seedOf("#0c1e3c", "#4b70a7", "#cad7eb"),
      seedOf("#0a1c39", "#496ea4", "#c8d5e9")
    ];
    // the one voted out stays in the gallery, as near as the one kept
    await gallery(env, [out]);
    const id = await collection(env, GRABIENT, "public", "Harbor blues", [first, kept, out]);
    // words for the one kept and for the one voted out, which leave the build with it
    const given = async (seed: string) => {
      const words = [word("t"), `Zq${word("n")}`];
      await run(
        env.DB,
        "UPDATE k_collection_items SET title = ?, description = ? WHERE collection_id = ? AND seed = ?",
        words[0],
        `Home gold of the ${words[1]}.`,
        id,
        seed
      );
      return words;
    };
    const [keptWords, outWords] = [await given(kept), await given(out)];
    const admin = await makeAdmin(env);
    await run(
      env.DB,
      "INSERT INTO k_collection_votes (collection_id, seed, user_id, vote, created_at, updated_at) VALUES (?, ?, ?, -1, ?, ?)",
      id,
      out,
      admin.id,
      Date.now(),
      Date.now()
    );
    const stored = await built(env);
    const held = (words: string[]) => words.map(w => stored.includes(w.toLowerCase()));
    expect([held(keptWords), held(outWords)]).toEqual([
      [true, true],
      [false, false]
    ]);

    const { tier, items } = await searchPalettes(freshIsolate(env), first, { limit: 96 });
    expect(tier).toBe("similar");
    expect(items.filter(item => item.lead).map(item => item.kseed)).toEqual([kept]);
    expect(items.find(item => item.kseed === out)).toMatchObject({ kseed: out });
    expect(items.find(item => item.kseed === out)?.lead).toBeUndefined();
  });
});

describe("the mark the schedule compares", () => {
  it("counts the public collections whose words anyone may read, so an owner's role change builds again", async () => {
    const env = testEnv();
    const owner = await makeAdmin(env);
    await collection(env, { kind: "user", id: owner.id }, "public", "Tide lines", [
      seedOf("#123456", "#abcdef")
    ]);
    const role = (to: string) =>
      run(env.DB, "UPDATE auth_user SET role = ? WHERE id = ?", to, owner.id);
    expect(await syncSnapshot(env)).toMatchObject({ status: "built" });
    const before = await readMark(env.DB, "v1");
    // the model's version, the file's format, the build's rule and fourteen numbers
    expect(before.split(":")).toHaveLength(17);

    await role("user");
    const demoted = await readMark(env.DB, "v1");
    expect(demoted).not.toBe(before);
    expect(demoted.split(":").slice(0, -1)).toEqual(before.split(":").slice(0, -1));
    expect(await syncSnapshot(env)).toMatchObject({ status: "built" });
    expect(await syncSnapshot(env)).toMatchObject({ status: "unchanged" });

    await role("admin");
    expect(await readMark(env.DB, "v1")).toBe(before);
    expect(await syncSnapshot(env)).toMatchObject({ status: "built" });
  });
});
