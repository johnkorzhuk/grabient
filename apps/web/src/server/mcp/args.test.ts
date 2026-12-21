import { beforeAll, describe, expect, it } from "vitest";
import { readyOldIds } from "../seo/legacy.ts";
import { paletteNamed, readArgs } from "./args.ts";
import namedGolden from "./fixtures/paletteNamed.json" with { type: "json" };
import readGolden from "./fixtures/read-args.json" with { type: "json" };
import accountGolden from "./fixtures/tools-account.json" with { type: "json" };
import { slugOf } from "./tools/account.ts";

// the old addresses' maps load on first need; these tests read them through the plain functions
beforeAll(readyOldIds);

const SEED = "kSWUkczDNDewdRK";

describe("an account tool's arguments", () => {
  it("are read as the schema says, each change said, and refused only for what a tool cannot do without", () => {
    for (const golden of readGolden) {
      const schema = accountGolden.find(tool => tool.name === golden.tool)!.inputSchema;
      expect(readArgs(schema, golden.args), golden.tool).toEqual(golden.read);
    }
  });

  it("are read in time in step with their length, whatever text a call is built from", () => {
    const schemaOf = (tool: string) => accountGolden.find(t => t.name === tool)!.inputSchema;
    const began = performance.now();
    /* a number written as text is read only where it is short: digits and a letter took the square of their length
       to refuse, 4 s of one call's 64,000 and several times that of these, so the fault come back fails here in
       seconds */
    expect(readArgs(schemaOf("search_palettes"), { limit: `${"9".repeat(100_000)}x` })).toEqual({
      args: {},
      notes: [
        `limit is a whole number from 1 to 48: "${"9".repeat(58)}… was sent. It was left out.`
      ]
    });
    // forty characters are a number still, and one more is none
    expect(readArgs(schemaOf("search_palettes"), { limit: `${" ".repeat(37)}12 ` })).toEqual({
      args: { limit: 12 },
      notes: []
    });
    expect(
      (readArgs(schemaOf("search_palettes"), { limit: `${"0".repeat(40)}7` }) as { args: object })
        .args
    ).toEqual({});
    /* a text whose schema names no length is read to 2,000 characters, and said so: a tool is never handed a call's
       whole body as one text */
    const long = readArgs(schemaOf("get_collection"), { slug: "a".repeat(100_000) }) as {
      args: { slug: string };
      notes: string[];
    };
    expect(long.args.slug).toBe("a".repeat(2000));
    expect(long.notes).toEqual(["slug takes 2000 characters at most: the first 2000 were read."]);
    /* a text is cut before it is composed: composing takes the square of a run of combining marks in the wrong
       order, 2 s of the 31,000 one call holds and 7 s of these, with a length of its own or with none */
    const marks = `${"\u0344".repeat(30_000)}${"\u0316".repeat(30_000)}`;
    for (const [tool, field, most] of [
      ["search_palettes", "query", 400],
      ["get_collection", "slug", 2000]
    ] as const) {
      const read = readArgs(schemaOf(tool), { [field]: `a${marks}` }) as {
        args: Record<string, string>;
        notes: string[];
      };
      expect(read.args[field]?.length).toBeLessThanOrEqual(most);
      expect(read.notes).toEqual([
        `${field} takes ${most} characters at most: the first ${most} were read.`
      ]);
    }
    // a letter and its marks compose to one character, so text four times its length may still be whole
    expect(readArgs(schemaOf("search_palettes"), { query: "e\u0301".repeat(400) })).toEqual({
      args: { query: "\u00e9".repeat(400) },
      notes: []
    });
    // a slug is cut before its slashes are trimmed, which took the square of a run that is not at its end
    expect(slugOf(`a${"/".repeat(100_000)}b`)).toBe("a");
    expect(slugOf(`https://grabient.com/ja/warm-sunsets/?x=${"/".repeat(100_000)}`)).toBe(
      "warm-sunsets"
    );
    expect(performance.now() - began).toBeLessThan(2000);
  });

  it("name a palette by its seed or any of its addresses, carrying the address's view", () => {
    const named = [
      SEED,
      `https://x.test/${SEED}.svg?style=linearSwatches&steps=4`,
      `/api/og?seed=${SEED}&angle=10`,
      "k-nope",
      "x".repeat(401)
    ];
    expect(named.map(paletteNamed)).toEqual(namedGolden.map(golden => golden.read));
  });

  it("name a palette by an address that plays a look: the look, the angle it names, and no gradient it names none of", () => {
    expect(paletteNamed(`https://x.test/${SEED}?speed=2&style=glass&angle=30`)).toEqual({
      seed: SEED,
      angle: 30,
      look: "style=glass&angle=30&speed=2"
    });
    expect(paletteNamed(`/${SEED}?style=blob&shape=12`)).toEqual({
      seed: SEED,
      look: "style=blob&shape=12"
    });
    // the sandstone's steps are its look's, within its range; another effect's address names none
    expect(paletteNamed(`/${SEED}?steps=12&style=strata`)).toEqual({
      seed: SEED,
      look: "style=strata&steps=12"
    });
    expect(paletteNamed(`/${SEED}?style=strata&steps=99`)?.look).toBe("style=strata&steps=40");
    expect(paletteNamed(`/${SEED}?style=strata&steps=28`)?.look).toBe("style=strata");
    expect(paletteNamed(`/${SEED}?style=papercut&steps=12`)?.look).toBe("style=papercut");
    // the strings' ground is their look's, a clear one too; another effect's address names none
    expect(paletteNamed(`/${SEED}?bg=%23f4efe6&style=strings&shape=3`)).toEqual({
      seed: SEED,
      look: "style=strings&shape=3&bg=%23f4efe6"
    });
    expect(paletteNamed(`/${SEED}?style=strings&bg=%2300000000`)?.look).toBe(
      "style=strings&bg=%2300000000"
    );
    expect(paletteNamed(`/${SEED}?style=silk&bg=%23f4efe6`)?.look).toBe("style=silk");
    // a gradient's address names its view, which is all it says
    expect(paletteNamed(`/${SEED}?style=radialGradient&angle=30`)).toEqual({
      seed: SEED,
      style: "radialGradient",
      steps: 7,
      angle: 30
    });
    // so does one whose style is no gradient's and no effect's, an effect the site plays no more among them (the zen
    // garden, style=zen, 8 to 10 Nov 2026): the palette in the default style, with what else the address says
    for (const style of ["zen", "wobble"])
      expect(paletteNamed(`/${SEED}?style=${style}&steps=12&shape=7&speed=2`), style).toEqual({
        seed: SEED,
        style: "linearGradient",
        steps: 12,
        angle: 90
      });
  });

  it("name a palette by its old grabient.com id, alone or in its old address", () => {
    const old = "_gQxgJrgI8f-cgENf8Gf3_f5vf1hgBDf-wgBu";
    const seed = "kY4mpDazO-mUuu_fuLqXU49dvVP6";
    expect(paletteNamed(old)).toEqual({ seed });
    expect(paletteNamed(`https://grabient.com/${old}?style=radialGradient`)).toEqual({
      seed,
      style: "radialGradient",
      steps: 7,
      angle: 90
    });
  });
});
