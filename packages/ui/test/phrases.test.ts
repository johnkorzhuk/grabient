import { expect, test } from "vitest";
import { phrasesOf } from "../src/phrases.tsx";

test("a Japanese title's lines may end after its phrases, and never inside a word", () => {
  for (const title of [
    "青と|グレーの|グラデーション",
    "パステル調の|カラー|パレット",
    "CSS グラデーション|ジェネレーター",
    "ベージュから|紫の|虹色の|モールガラス",
    "デスクトップ壁紙の|グラデーション",
    // a particle that is part of a word, and one nothing follows
    "日の出の|グラデーション",
    "木の|葉",
    "森の"
  ])
    expect(phrasesOf(title.replaceAll("|", ""))).toEqual(title.split("|"));
});
