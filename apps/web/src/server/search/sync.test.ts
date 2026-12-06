import { textMark } from "@grabient/search/snapshot.ts";
import { expect, test } from "vitest";
import { KEPT, type SiteRows, siteMark, siteOf } from "./sync.ts";

/* What the job makes of the site's rows before any snapshot is built from them: the words for its collections' tags,
   each palette's titles and the names its descriptions write, and the memberships a vote took out. */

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
  titles: [{ seed: "kA", title: "Zorblax fizz" }],
  collections: [
    collection("harbor", ["first woodsmoke", "retro tech"]),
    collection("pier", ["retro tech", "Dusk", "retro tech", "Backgrounds"]),
    // without a palette it is no collection of the site a build reads, and its tag is carried by none
    collection("empty", ["emptied"])
  ],
  items: [
    {
      collection_id: "harbor",
      seed: "kA",
      title: "Smashville gold",
      description: "Home gold of the Preds, at the Bridgestone."
    },
    item("pier", "kB"),
    // an admin voted it out of its collection: it is no palette of it, and its words leave with it
    { collection_id: "pier", seed: "kC", title: "Gone gold", description: "Left by the Bruins." }
  ],
  votes: [{ collection_id: "pier", seed: "kC", up: 0, down: 1, admin_down: 1 }],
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

test("a palette keeps every title it is given and the names its descriptions write, and a membership voted out keeps none", () => {
  const site = siteOf(rows, "mark");
  expect(site.collections.map(c => [c.slug, c.seeds])).toEqual([
    ["harbor", ["kA"]],
    ["pier", ["kB"]]
  ]);
  expect([...site.titles]).toEqual([["kA", "Zorblax fizz\nSmashville gold"]]);
  expect([...(site.described ?? [])]).toEqual([["kA", "bridgestone preds"]]);
});

test("what siteOf keeps of these rows changes only with the number the mark counts", () => {
  const kept = JSON.stringify(siteOf(rows, "mark"), (_, value) =>
    value instanceof Map ? [...value] : value
  );
  /* A tripwire for siteOf's rules as these rows show them: the tags' words, the titles, the descriptions' names and
     a membership voted out. A rule changed moves no row, so no run of the schedule would build what it keeps. When
     this fails, raise KEPT in sync.ts and write the new pair here; a rule of buildSnapshot's own is outside it and
     wants the same raise. */
  expect([KEPT, textMark(kept)]).toEqual([1, "2dmufcw56x5.eh"]);
  const none = Object.fromEntries(
    ["palettes", "collections", "votes", "titles", "said", "worded"].map(key => [key, 0])
  ) as Parameters<typeof siteMark>[0];
  expect(siteMark(none, "v1").split(":").slice(0, 3)).toEqual(["v1", "f1", `k${KEPT}`]);
});
