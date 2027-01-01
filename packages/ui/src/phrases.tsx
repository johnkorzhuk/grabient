import type { Element } from "solid-js";
import { locale } from "./i18n.ts";

/* Japanese is written with no spaces, and a browser may break its line between any two letters of it: on an iPhone one
   collection's title in four broke inside a word. A title's phrases end after the particles, and after the long words
   these titles are made of, where what follows is not the same word's: a name in kanji, katakana or Latin letters. Two
   words hold a particle of their own, the sun's rising and its setting. Under a title's own styles (Text.module.css) a
   line ends at one of these places alone, and Chromium finds the phrases itself. */
const ENDS =
  /(から|まで|への|[のとへをにで、・]|グラデーション|カラー)(?![出入])(?=[\p{sc=Han}\p{sc=Katakana}A-Za-z0-9])/gu;

/** The phrases a Japanese title is made of, in their order. */
export const phrasesOf = (title: string): string[] => title.replace(ENDS, "$1\n").split("\n");

/** A title's words as a heading sets them: as they are, and in Japanese with a place for a line to end after each
    phrase. */
export const phrased = (title: string): Element =>
  locale() === "ja" ? phrasesOf(title).flatMap((part, i) => (i ? [<wbr />, part] : [part])) : title;
