/* The vocabulary's keys: every normalized spelling, translation and emoji that leads to one of its phrases. A query
   found here is answered from stored numbers with no embedding call, the same for a misspelling or a translation as for
   the phrase itself. */
import {
  americanSpelling,
  britishSpelling,
  FORGIVING,
  hangulStem,
  hasPictograph,
  normalizeQuery,
  slip
} from "./text.ts";

/** normalized text -> the row of its phrase in the vocabulary */
export type LexiconFile = Record<string, number>;

export interface LexiconHit {
  phrase: number;
  how: "exact" | "typo";
  key: string;
}

export interface Lexicon {
  /** the text whole: exactly, or one slip off */
  lookup(text: string): LexiconHit | null;
  /** the text whole, exactly, in either spelling */
  exactHit(text: string): LexiconHit | null;
  /** one word: exactly, or a Korean noun without its particle, an Arabic word without its article, a lone Chinese color */
  word(token: string): LexiconHit | null;
}

const ARABIC = /[؀-ۿ]/;
/** Arabic as people type it: the hamza's seats as a bare alef (اخضر for أخضر), alef maqsura as ya, and no short
    vowels or tatweel. Persian keys fold the same way (ابی for آبی). Ta marbuta stays: folded to ha, Arabic words met
    Persian keys that end in ha (زهرة, flower, read as زهره, venus), so a typed ha is tried as ta marbuta instead. */
export const arabicFold = (text: string): string =>
  text
    .replace(/[ً-ٰٟـ]/g, "")
    .replace(/[أإآٱ]/g, "ا")
    .replace(/ى/g, "ي");
/* what Arabic joins to the front of a word: the article, and the article after and, with, as or for; longest first.
   Each with the fewest letters it must leave: و alone only before four, since ورقي (papery) is no و and رقي */
const ARABIC_PREFIXES: readonly (readonly [string, number])[] = [
  ["وال", 3],
  ["بال", 3],
  ["فال", 3],
  ["كال", 3],
  ["لل", 3],
  ["ال", 3],
  ["و", 4]
];
const HAN_ONE = /^\p{Script=Han}$/u;
/* lone characters whose X色 key is no color they name alone: water, rice, tea, and the counts */
const HAN_NOT_COLOR = new Set(["水", "米", "茶", "三", "单", "双"]);

export function createLexicon(file: LexiconFile): Lexicon {
  /* every Arabic-script key by its folded spelling, the first in the file's order; made on the first query it can help */
  let folded: Map<string, string> | undefined;
  const foldedKey = (t: string): string | undefined => {
    if (!folded) {
      folded = new Map();
      for (const key of Object.keys(file)) {
        if (!ARABIC.test(key)) continue;
        const f = arabicFold(key);
        if (!folded.has(f)) folded.set(f, key);
      }
    }
    // a word's last ha may be a ta marbuta typed as ha (ترابيه for ترابية)
    return folded.get(arabicFold(t)) ?? folded.get(arabicFold(t.replace(/ه(?= |$)/g, "ة")));
  };
  const exactHit = (text: string): LexiconHit | null => {
    const t = normalizeQuery(text);
    const key =
      [t, americanSpelling(t), britishSpelling(t)].find(
        spelled => spelled && Object.hasOwn(file, spelled)
      ) ?? (ARABIC.test(t) ? foldedKey(t) : undefined);
    return key ? { phrase: file[key], how: "exact", key } : null;
  };
  /** One word's other forms, tried when it is not a key itself: a Korean noun without its particle, an Arabic word
      without the article (الأخضر is أخضر), a lone Chinese color without 色 (蓝 is 蓝色). */
  const stems = (t: string): string[] => {
    const out: string[] = [];
    const korean = hangulStem(t);
    if (korean) out.push(korean);
    if (ARABIC.test(t)) {
      for (const [p, left] of ARABIC_PREFIXES) {
        if (t.startsWith(p) && t.length - p.length >= left) out.push(t.slice(p.length));
      }
    }
    if (HAN_ONE.test(t) && !HAN_NOT_COLOR.has(t)) out.push(`${t}色`);
    return out;
  };
  /* A slip keeps the first letter, so only keys with the typed text's word count and first letter can be one slip off.
     Grouped once, on the first lookup that forgives, in the file's order, which settles ties as a scan of every key would. */
  let near: Map<string, string[]> | undefined;
  const nearKeys = (words: number, first: string) => {
    if (!near) {
      near = new Map();
      for (const key of Object.keys(file)) {
        const group = `${key.split(" ").length} ${key[0]}`;
        const list = near.get(group);
        if (list) list.push(key);
        else near.set(group, [key]);
      }
    }
    return near.get(`${words} ${first}`) ?? [];
  };
  return {
    exactHit,
    word(token) {
      const hit = exactHit(token);
      if (hit) return hit;
      for (const stem of stems(normalizeQuery(token))) {
        const found = exactHit(stem);
        if (found) return found;
      }
      return null;
    },
    lookup(text) {
      const t = normalizeQuery(text);
      const exact = exactHit(t);
      if (exact || t.length < 4 || !FORGIVING.test(t)) return exact;
      // the same number of words, each equal or one slip off, two slipped words at most; fewest slips, then the shortest key
      const words = t.split(" ");
      let best: (LexiconHit & { slips: number }) | null = null;
      for (const key of nearKeys(words.length, t[0])) {
        const theirs = key.split(" ");
        let slips = 0;
        for (let j = 0; j < words.length && slips <= 2; j++) {
          if (words[j] !== theirs[j]) slips += slip(words[j], theirs[j]) ? 1 : 3;
        }
        if (
          slips > 0 &&
          slips <= 2 &&
          (!best || slips < best.slips || (slips === best.slips && key.length < best.key.length))
        ) {
          best = { phrase: file[key], how: "typo", key, slips };
        }
      }
      return best && { phrase: best.phrase, how: best.how, key: best.key };
    }
  };
}

/** The lexicon with emoji as keys, each leading to the phrase it stands for (🌊 ocean, 🎃 halloween) where the vocabulary
    holds that phrase. A key the lexicon already has is never replaced. */
export function withEmoji(
  file: LexiconFile,
  emoji: Readonly<Record<string, string>>,
  phrases: readonly string[]
): LexiconFile {
  const at = new Map(phrases.map((phrase, i) => [phrase, i]));
  const out: LexiconFile = { ...file };
  for (const [raw, phrase] of Object.entries(emoji)) {
    const key = normalizeQuery(raw);
    const row = at.get(phrase);
    if (key && hasPictograph(key) && row !== undefined && !Object.hasOwn(out, key)) out[key] = row;
  }
  return out;
}
