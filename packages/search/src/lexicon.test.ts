import { describe, expect, test } from "vitest";
import { fixture, searchJson, type VocabFile } from "../test/files.ts";
import { createLexicon, type LexiconFile, withEmoji } from "./lexicon.ts";
import { normalizeQuery, queryTokens } from "./text.ts";

const vocab = searchJson<VocabFile>("vocab.json");
const lex = searchJson<LexiconFile>("lex.json");
const emoji = searchJson<Record<string, string>>("emoji.json");
const lexicon = createLexicon(lex);
const said = createLexicon(withEmoji({ ...lex }, emoji, vocab.phrases));
const phraseOf = (text: string) => {
  const hit = said.lookup(text);
  return hit && vocab.phrases[hit.phrase];
};

interface Read {
  text: string;
  lookup: { phrase: string; how: string; key: string } | null;
}

describe("whole-text lookups as G4 made them", () => {
  test.each(
    fixture<{ results: Read[] }>("reads.json").results.map(read => [read.text, read] as const)
  )("%s", (_, read) => {
    const hit = said.lookup(read.text);
    expect(hit && { phrase: vocab.phrases[hit.phrase], how: hit.how, key: hit.key }).toEqual(
      read.lookup
    );
  });
});

test("exact, translated, misspelled", () => {
  expect(phraseOf("Sunset")).toBe("sunset");
  expect(phraseOf("  SUNSET!! ")).toBe("sunset");
  expect(phraseOf("sunsett")).toBe("sunset");
  expect(said.lookup("sunsett")?.how).toBe("typo");
  expect(phraseOf("atardecer")).toBe("sunset");
  expect(phraseOf("coucher de soleil")).toBe("sunset");
  expect(phraseOf("redd")).toBe("red");
  expect(phraseOf("turkis")).toBe("turquoise");
  expect(phraseOf("लाल")).toBe("red");
  for (const typo of ["purpel", "lavendar", "burgandy", "yelow", "oceann", "magneta"]) {
    expect(said.lookup(typo)?.how, typo).toBe("typo");
  }
});

test("forgiveness stops where it would change the meaning", () => {
  expect(phraseOf("beige")).not.toBe("snow");
  expect(said.lookup("xqzv")).toBeNull();
  expect(said.lookup("rde")).toBeNull();
  expect(said.lookup("song")).toBeNull();
  expect(said.lookup("grren")).toBeNull();
  expect(said.lookup("")).toBeNull();
});

test("a Korean noun is read without its particle word by word, never whole", () => {
  expect(vocab.phrases[lexicon.word("바다의")!.phrase]).toBe("ocean");
  expect(lexicon.lookup("바다의")).toBeNull();
});

/* Search Console, 9 Dec 2026: Arabic readers type a bare alef for the hamza's seat and put the article on the color
   (تدرجات الاخضر, 292 impressions in three months), which read as nothing */
test("Arabic is read as it is typed: hamza or none, ta marbuta or ha, with or without the article", () => {
  const phrase = (word: string) => {
    const hit = lexicon.word(word);
    return hit && vocab.phrases[hit.phrase];
  };
  expect(phrase("اخضر")).toBe("green");
  expect(phrase("الاخضر")).toBe("green");
  expect(phrase("الأخضر")).toBe("green");
  expect(phrase("والاحمر")).toBe("red");
  expect(phrase("الوردي")).toBe("pink");
  expect(phrase("ترابيه")).toBe("earthy");
  expect(vocab.phrases[lexicon.lookup("الوان ترابيه")!.phrase]).toBe("earthy");
  // Persian folds the same way
  expect(phrase("ابی")).toBe("blue");
  // the article is taken off only where a word is left: ورد (rose) is no و and رد, ورقي (papery) no و and رقي
  expect(lexicon.word("ورد")?.key).not.toBe("رد");
  expect(lexicon.word("ورقي")).toBeNull();
  // an Arabic ta marbuta never meets a Persian ha (an independent review, 9 Dec 2026): flower, university, click
  expect(lexicon.word("زهرة")).toBeNull();
  expect(lexicon.word("الجامعة")).toBeNull();
  expect(lexicon.word("نقرة")).toBeNull();
});

test("a lone Chinese color is read as the color", () => {
  expect(vocab.phrases[lexicon.word("蓝")!.phrase]).toBe("blue");
  expect(vocab.phrases[lexicon.word("黄")!.phrase]).toBe("yellow");
  expect(lexicon.lookup("蓝")).toBeNull();
  // water, rice, tea and the counts name no color alone
  for (const one of ["水", "米", "茶", "三", "单", "双"]) expect(lexicon.word(one)).toBeNull();
});

/* Bing's AI Topic Portfolio for November 2026 (Color Theory): Spanish readers ask for a color in the plural
   (tonos azules, colores pasteles) and by two names the vocabulary held only in English */
test("a Spanish color is read in the plural, and royal blue and dusty rose by their Spanish names", () => {
  expect(phraseOf("azules")).toBe(phraseOf("azul"));
  expect(phraseOf("pasteles")).toBe("pastel");
  expect(phraseOf("rojos")).toBe("red");
  expect(phraseOf("grises")).toBe("gray");
  expect(phraseOf("azul rey")).toBe("royal blue");
  expect(phraseOf("palo de rosa")).toBe("dusty rose");
});

test("every key normalizes to itself", () => {
  for (const key of Object.keys(lex)) expect(normalizeQuery(key)).toBe(key);
});

test("emoji lead to the phrases they stand for", () => {
  expect(Object.keys(emoji).length).toBeGreaterThan(500);
  for (const [key, phrase] of Object.entries(emoji)) {
    expect(vocab.phrases).toContain(phrase);
    expect(normalizeQuery(key)).toBe(key);
  }
  expect(phraseOf("🌊")).toBe("ocean");
  expect(phraseOf("❄️")).toBe("snow");
  expect(said.lookup("👍🏽💜")).toBeNull();
  expect(queryTokens("เหลืองน้ำเงิน").map(phraseOf)).toEqual(["yellow", "blue"]);
});
