import {
  decodeSnapshot,
  encodeSnapshot,
  type Snapshot,
  TAG_BYTES
} from "@grabient/search/snapshot.ts";
import { expect, test } from "vitest";
import { loadVocabulary } from "./files.ts";
import {
  homeTags,
  mixTags,
  popularSearches,
  refreshTags,
  searchSuggestionsResponse,
  suggestionsFor,
  suggestSearches,
  TAGS_RULE,
  tagColors,
  tagsKey
} from "./tags.ts";
import { assets, fixture, searchEnv, searchFile } from "./testing.ts";

const golden = fixture<{
  popularNoDb: { label: string; href: string; query: string; colors: string[] }[];
  typed: Record<string, string[]>;
  mix: { plain: string[]; cut: string[]; labelled: string[] };
  homeTagsNoDb: string[];
  cache: Record<"typed" | "rest" | "seed", Record<string, string>>;
}>("tags-row.json");
const env = searchEnv();

test("the row at rest, as tags with their colors and addresses", async () => {
  const tags = await popularSearches(env, 24);
  expect(tags.map(({ label, href, query, colors }) => ({ label, href, query, colors }))).toEqual(
    golden.popularNoDb
  );
});

test("what is typed is answered by the phrases it means, begins, holds or is a letter from", async () => {
  for (const [typed, queries] of Object.entries(golden.typed)) {
    expect(
      (await suggestSearches(env, typed, 12)).map(tag => tag.query),
      typed
    ).toEqual(queries);
  }
});

test("the home's row mixes searches and collections, and no tag says a word twice", async () => {
  expect((await homeTags(env, "", 24)).map(tag => tag.label)).toEqual(golden.homeTagsNoDb);
  expect(mixTags(["s1", "s2", "s3"], ["c1", "c2"], 24)).toEqual(golden.mix.plain);
  expect(mixTags(["s1", "s2", "s3"], ["c1", "c2", "c3"], 4)).toEqual(golden.mix.cut);
  expect(
    mixTags(["red", "jade", "blue"], ["Red swatches", "Moss", "Blue gradients"], 24, tag => tag)
  ).toEqual(golden.mix.labelled);
});

test("typed answers are kept an hour, the row five minutes", async () => {
  const get = (query: string) =>
    searchSuggestionsResponse(
      new Request(`https://grabient.test/api/search-suggestions?${query}`),
      env
    );
  const kept = (response: Response) => ({ "Cache-Control": response.headers.get("Cache-Control") });
  const typed = await get("q=blu&limit=3");
  expect(kept(typed)).toEqual(golden.cache.typed);
  expect(
    ((await typed.json()) as { suggestions: { query: string }[] }).suggestions.map(t => t.query)
  ).toEqual(golden.typed.blu.slice(0, 3));
  expect(kept(await get("limit=3"))).toEqual(golden.cache.rest);
  expect(kept(await get("q=kS7Q8Yy5S_SChv0"))).toEqual(golden.cache.seed);
});

test("the edge keeps the tags by what their answer reads: the words as typed, how many, the row, the language", () => {
  const key = (query: string) => tagsKey(new URLSearchParams(query)).toString();
  expect(key("q=%20Dark%20%20BLUE&limit=99&junk=1&lang=en")).toBe("q=dark+blue&limit=24");
  expect(key("q=kS7Q8Yy5S_SChv0&both=1")).toBe("q=kS7Q8Yy5S_SChv0&limit=12");
  expect(key("both=1&lang=ja")).toBe("q=&limit=24&both=1&lang=ja");
  expect(key("both=1&limit=1")).toBe("q=&limit=2&both=1");
  expect(key("limit=junk&lang=xx")).toBe("q=&limit=12");
});

test("a tag in the language asked says and searches Grabient's word for its phrase, where the search reads the word as the phrase", async () => {
  const prepare = (sql: string) => ({
    bind: (locale: string) => ({
      all: async () => ({
        results:
          sql.includes("kind = 'tag'") && locale === "ja"
            ? [
                { key: "blue", title: "青" },
                { key: "retro", title: "レトロ" }
              ]
            : []
      })
    })
  });
  // the words are read from a replica session, which reads as the database does
  const translated = searchEnv({
    DB: { prepare, withSession: () => ({ prepare }) } as unknown as D1Database
  });
  const first = async (query: string) => {
    const [tag] = await suggestionsFor(translated, new URLSearchParams(query));
    return [tag?.label, tag?.href, tag?.query];
  };
  expect(await first("q=blue&limit=1&lang=ja")).toEqual(["青", "/palettes?q=%E9%9D%92", "青"]);
  // the search reads レトロ as no phrase, so its press would find other palettes than retro's
  expect(await first("q=retro&limit=1&lang=ja")).toEqual(["retro", "/palettes?q=retro", "retro"]);
  expect(await first("q=blue&limit=1")).toEqual(["blue", "/palettes?q=blue", "blue"]);
  expect(await first("q=blue&limit=1&lang=de")).toEqual(["blue", "/palettes?q=blue", "blue"]);
});

test("the base holds every phrase's tag, as a search without the table works it out", async () => {
  const vocabulary = (await loadVocabulary({ ASSETS: assets() }))!;
  const { tags, tagsNext, ...bare } = decodeSnapshot(searchFile("snapshot.bin"));
  expect(tags?.length).toBe(vocabulary.phrases.length * TAG_BYTES);
  const read = searchEnv();
  const made = searchEnv({ ASSETS: assets([], { "snapshot.bin": encodeSnapshot(bare) }) });
  for (const typed of ["blu", "sunset", "darkblue", "kS7Q8Yy5S_SChv0", "\u{1f30a}", "zzzz"])
    expect(await suggestSearches(read, typed, 12), typed).toEqual(
      await suggestSearches(made, typed, 12)
    );
  const words = ["rainbow", "red and blue", "swatches", "azul marino", "neon", "warm gray", "nba"];
  expect(await tagColors(read, words)).toEqual(await tagColors(made, words));
});

test("a build reads some phrases' tags again and goes on from there", async () => {
  const vocabulary = (await loadVocabulary({ ASSETS: assets() }))!;
  const snapshot = decodeSnapshot(searchFile("snapshot.bin"));
  const whole = snapshot.tags!.slice();
  const last = vocabulary.phrases.length - 2;
  snapshot.tags!.fill(1, (last + 1) * TAG_BYTES + 1);
  snapshot.tagsNext = last;
  refreshTags(snapshot, vocabulary, 5);
  expect(snapshot.tags).toEqual(whole);
  expect(snapshot.tagsNext).toBe(3);
  // and says again whether each is a search of its own, which the rules of the day decide
  const at = 3 * TAG_BYTES;
  snapshot.tags![at] = whole[at]! ^ 128;
  refreshTags(snapshot, vocabulary, 1);
  expect(snapshot.tags).toEqual(whole);
});

test("a site's table fills over its builds, and a phrase no build has read yet is worked out where it is asked for", async () => {
  const vocabulary = (await loadVocabulary({ ASSETS: assets() }))!;
  const { length } = vocabulary.phrases;
  const whole = decodeSnapshot(searchFile("snapshot.bin"));
  const { tags: _tags, ...bare } = whole;
  const snapshot: Snapshot = bare;
  refreshTags(snapshot, vocabulary, 200);
  expect([snapshot.tagsNext, snapshot.tagsUnread]).toEqual([200, length - 200]);
  // a file and back, as an isolate reads it
  const partly = decodeSnapshot(encodeSnapshot(snapshot));
  expect([partly.tagsNext, partly.tagsUnread, partly.tagsRule]).toEqual([
    200,
    length - 200,
    TAGS_RULE
  ]);
  const at = (s: typeof partly) =>
    searchEnv({ ASSETS: assets([], { "snapshot.bin": encodeSnapshot(s) }) });
  const [read, made] = [at(partly), searchEnv()];
  const words = [vocabulary.phrases[3]!, vocabulary.phrases[length - 3]!, "sunset", "neon"];
  expect(await tagColors(read, words)).toEqual(await tagColors(made, words));
  expect((await tagColors(read, words)).every(colors => colors.length)).toBe(true);
  for (const typed of ["blu", "sunset", "kS7Q8Yy5S_SChv0"])
    expect(await suggestSearches(read, typed, 12), typed).toEqual(
      await suggestSearches(made, typed, 12)
    );
  for (let left = length - 200; left > 0; left -= 200) refreshTags(snapshot, vocabulary, 200);
  expect(snapshot.tagsUnread).toBe(0);
  expect(snapshot.tags).toEqual(whole.tags);
});

test("a table another rule made is not read, and the next build starts anew", async () => {
  const vocabulary = (await loadVocabulary({ ASSETS: assets() }))!;
  const snapshot = decodeSnapshot(searchFile("snapshot.bin"));
  const whole = snapshot.tags!.slice();
  snapshot.tagsRule = TAGS_RULE + 1;
  // the other rule showed no colors and offered none of them
  snapshot.tags!.fill(0);
  const other = searchEnv({ ASSETS: assets([], { "snapshot.bin": encodeSnapshot(snapshot) }) });
  for (const typed of ["blu", "sunset"])
    expect(await suggestSearches(other, typed, 12), typed).toEqual(
      await suggestSearches(searchEnv(), typed, 12)
    );
  refreshTags(snapshot, vocabulary, 200);
  expect([snapshot.tagsRule, snapshot.tagsNext, snapshot.tagsUnread]).toEqual([
    TAGS_RULE,
    200,
    vocabulary.phrases.length - 200
  ]);
  expect(snapshot.tags!.slice(0, 200 * TAG_BYTES)).toEqual(whole.slice(0, 200 * TAG_BYTES));
});
