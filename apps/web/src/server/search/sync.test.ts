import { textMark } from "@grabient/search/snapshot.ts";
import { expect, test } from "vitest";
import { KEPT, type SiteRows, siteMark, siteOf } from "./sync.ts";

/* What the job reads of the site's words for its collections' tags, before any snapshot is built from them. */

const collection = (id: string, tags: string[]) => ({
  id,
  slug: id,
  title: id,
  description: null,
  tags: JSON.stringify(tags)
});
const item = (collection_id: string, seed: string) => ({
  collection_id,
  seed,
  title: null,
  description: null
});
const rows: SiteRows = {
  palettes: [],
  titles: [],
  collections: [
    collection("harbor", ["first woodsmoke", "retro tech"]),
    collection("pier", ["retro tech", "Dusk", "retro tech", "Backgrounds"]),
    // without a palette it is no collection of the site a build reads, and its tag is carried by none
    collection("empty", ["emptied"])
  ],
  items: [item("harbor", "kA"), item("pier", "kB")],
  votes: [],
  said: [
    { key: "Backgrounds", title: "背景" },
    { key: "Dusk", title: "dusk" },
    { key: "Dusk", title: "Crépuscule" },
    { key: "carried by none", title: "sin llevar" },
    { key: "emptied", title: "vaciado" },
    { key: "first woodsmoke", title: "erster Holzrauch" },
    { key: "first woodsmoke", title: "Erster  Holzrauch!" },
    { key: "first woodsmoke", title: "Primer humo de leña" },
    { key: "first woodsmoke", title: "First Woodsmoke" },
    { key: "first woodsmoke", title: "…" },
    { key: "retro tech", title: "ретротехника" },
    { key: "retro tech", title: "tecnología retro" }
  ]
};

test("the words the site says its collections' tags with are kept for the tags public collections carry, the most carried first, read as a query is and each once", () => {
  expect(siteOf(rows, "mark").said).toEqual([
    ["retro tech", "ретротехника", "tecnología retro"],
    ["Backgrounds", "背景"],
    ["Dusk", "crépuscule"],
    ["first woodsmoke", "erster holzrauch", "primer humo de leña"]
  ]);
});

test("a site that says none keeps none", () => {
  expect(siteOf({ ...rows, said: undefined }, "mark").said).toEqual([]);
  expect(siteOf({ ...rows, said: [{ key: "emptied", title: "vaciado" }] }, "mark").said).toEqual(
    []
  );
});

test("what a build keeps of the same rows changes only with the number the mark counts, or no run would build it", () => {
  const kept = JSON.stringify(siteOf(rows, "mark"), (_, value) =>
    value instanceof Map ? [...value] : value
  );
  /* When this fails the rule changed: raise KEPT in sync.ts, so the schedule's next run builds, and write the new
     pair here. */
  expect([KEPT, textMark(kept)]).toEqual([1, "14quvaoe9wn.cp"]);
  const none = Object.fromEntries(
    ["palettes", "collections", "votes", "titles", "said", "worded"].map(key => [key, 0])
  ) as Parameters<typeof siteMark>[0];
  expect(siteMark(none, "v1").split(":").slice(0, 3)).toEqual(["v1", "f1", `k${KEPT}`]);
});
