import { decodeSnapshot, encodeSnapshot } from "@grabient/search/snapshot.ts";
import { describe, expect, test } from "vitest";
import { assets, fakeAi, searchEnv, searchFile } from "../search/testing.ts";
import { searchSpace } from "./space.ts";

/* The collections' search reads words as the palettes' does: a collection's tag as another of the site's languages
   says it is read as the tag. */

describe("a collection's tag as another of the site's languages says it", () => {
  const shipped = decodeSnapshot(searchFile("snapshot.bin"));
  /* the shipped copy with what the site calls four tags elsewhere: one the vocabulary reads whole, one it reads in
     part (retro, and no tech), one nothing free reads and one that is a word of form */
  const said = encodeSnapshot({
    ...shipped,
    said: [
      ["medical imaging", "imagen médica", "berge", "sunset", "warm ocean", "crisp", "de crisp"],
      ["retro tech", "tecnología antigua"],
      ["zqunheard tag", "etiqueta inaudita"],
      ["gradients", "degradadozq"]
    ]
  });
  type Calls = { model: string; texts: string[] }[];
  const space = async (calls: Calls, model = true, files = said) => {
    const made = await searchSpace(
      searchEnv({ ASSETS: assets([], { "snapshot.bin": files }), AI: fakeAi(calls) }),
      { model }
    );
    if (!made) throw new Error("the search files could not be read");
    return made;
  };

  test.each([true, false])(
    "is read as the tag and buys nothing (a search made: %s)",
    async made => {
      const calls: Calls = [];
      const read = (await space(calls, made)).read;
      const found = await read("Imagen  médica");
      expect(found.reading?.phrase).toBe("medical imaging");
      expect(found).toEqual(await read("medical imaging"));
      expect(calls).toEqual([]);
    }
  );

  test("where the model must read, it is given the tag's own text, and the reader's words are the ones guessed at", async () => {
    const calls: Calls = [];
    const read = (await space(calls)).read;
    const found = await read("etiqueta inaudita");
    expect(calls.map(call => call.texts)).toEqual([["zqunheard tag"]]);
    expect(found.guessed).toEqual(["etiqueta", "inaudita"]);
    expect(found.reading).toEqual((await read("zqunheard tag")).reading);
    expect(calls).toHaveLength(1);
    // a tag the vocabulary reads in part is the model's too, by its own text, never the part alone
    const partly = await read("tecnología antigua");
    expect(calls.map(call => call.texts)).toEqual([["zqunheard tag"], ["retro tech"]]);
    expect([partly.reading?.unread, partly.guessed]).toEqual([[], ["tecnología", "antigua"]]);
  });

  test("the tag a query says is told for its letters, and a reading by a slip gives way to it where one as written stands", async () => {
    const calls: Calls = [];
    const made = await space(calls);
    expect(
      [
        "Imagen médica",
        "berge",
        "tecnología antigua",
        "degradadozq",
        "sunset",
        "beige",
        "ocean"
      ].map(words => made.said(words))
    ).toEqual(["medical imaging", "medical imaging", "retro tech", "gradients", null, null, null]);
    // berge is one slip from beige, which the vocabulary reads; the site says medical imaging with it
    expect((await made.read("berge")).reading?.phrase).toBe("medical imaging");
    expect((await made.read("sunset")).reading?.phrase).toBe("sunset");
    const plain = await space(calls, true, searchFile("snapshot.bin"));
    expect([plain.said("berge"), (await plain.read("berge")).reading?.phrase]).toEqual([
      null,
      "beige"
    ]);
    expect(calls).toEqual([]);
  });

  test("words that stand as they are written keep their letters: the vocabulary's own, word by word, and a collection's own", async () => {
    const calls: Calls = [];
    const made = await space(calls);
    // warm ocean the vocabulary reads whole word by word; crisp is a tag a public collection carries
    expect([made.said("warm ocean"), made.said("Crisp")]).toEqual([null, null]);
    expect((await made.read("warm ocean")).reading).toEqual(
      (await (await space([], true, searchFile("snapshot.bin"))).read("warm ocean")).reading
    );
    // a collection's own word keeps its letters and is still read as the tag the site says with it
    expect((await made.read("crisp")).reading?.phrase).toBe("medical imaging");
    // beside a word of grammar, which names no collection, the words are a translation's: the tag's letters
    expect(made.said("de crisp")).toBe("medical imaging");
    expect(calls).toEqual([]);
  });

  test("a tag that is words of form alone is no text for the model: the reader's own words are read", async () => {
    const calls: Calls = [];
    const found = await (await space(calls)).read("degradadozq");
    expect(calls.map(call => call.texts)).toEqual([["degradadozq"]]);
    expect(found.guessed).toEqual(["degradadozq"]);
  });

  test("typed in a field it buys nothing, and without the site's words for it the reader's text is the model's", async () => {
    const calls: Calls = [];
    expect((await (await space(calls, false)).read("etiqueta inaudita")).reading).toBeNull();
    expect(calls).toEqual([]);
    await (await space(calls, true, searchFile("snapshot.bin"))).read("imagen médica");
    expect(calls.map(call => call.texts)).toEqual([["imagen médica"]]);
  });
});
