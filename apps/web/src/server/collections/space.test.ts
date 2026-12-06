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
      ["medical imaging", "imagen médica"],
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
