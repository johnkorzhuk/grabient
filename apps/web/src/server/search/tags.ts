/* The tags under a search field, as the page draws them: each a search's words, where a press leads, and the colors of
   what it finds. At rest they are the row (popular.ts); while the field holds words, the vocabulary's phrases that
   answer what is typed; while it holds a palette, the searches that palette answers. Each tag's colors are the dominant
   colors of the twelve nearest palettes, read once per phrase and snapshot in an isolate. Nothing here asks a model. */
import { DOMINANT_PALETTES, dominantColors } from "@grabient/engine/dominant.ts";
import { type Snapshot, TAG_BYTES, tagAt, writeTag } from "@grabient/search/snapshot.ts";
import { harmonyFilter, queryTokens } from "@grabient/search/text.ts";
import { FORM_WORDS } from "@grabient/search/words.ts";
import { replica } from "@grabient/server/db/d1.ts";
import type { Env } from "@grabient/server/env.ts";
import { listWords, paletteId } from "../../lib/words.ts";
import { suggestCollections } from "../collections/search.ts";
import { canonicalPaletteSeed } from "../files/resolve.ts";
import {
  collectionWords,
  type TranslatedLocale,
  tagWords as tagTranslations,
  translatedLocale
} from "../mcp/admin/translations.ts";
import { sharedRead } from "../shared-reads.ts";
import { loadVocabulary, phraseVector, type Vocabulary } from "./files.ts";
import { keep } from "./kept.ts";
import {
  kindOf,
  LISTS_AGAIN,
  leadRow,
  popularLists,
  popularRead,
  repeats,
  tagWords,
  yearRank
} from "./popular.ts";
import { seedQueryVector, snapshotPalettes } from "./rank.ts";
import { knownQuery, plainPhrase } from "./read.ts";
import { loadSnapshot, type SnapshotEnv } from "./snapshot.ts";

/** A search as a tag: its words as a label, where a press leads, the colors of what answers, and the words. */
export interface SearchTag {
  label: string;
  href: string;
  colors: string[];
  query: string;
}

type TagEnv = SnapshotEnv & Pick<Env, "DB">;
interface Files {
  snapshot: Snapshot;
  vocabulary: Vocabulary;
}

/** The number of the rule the snapshot's tags are made by: which phrases are searches of their own (plainRow) and the
    colors a search shows (nearestColors). Raised with any change to either (tags.test.ts), it has every isolate work
    its tags out until the builds have read them all anew. */
export const TAGS_RULE = 1;

/* The nearest twelve palettes of a place in the search and their dominant colors take about a millisecond, and a page
   shows a dozen tags or two. So a snapshot's build works out each phrase's colors once, and whether the phrase is a
   search of its own (refreshTags), and a tag of one phrase is read from there: only words that hold several phrases are
   measured here, a phrase no build has read yet, and every tag while the snapshot has no such table. */
const COLORS_KEPT = 512;
const colorsBySnapshot = new WeakMap<Snapshot, Map<string, string[]>>();
function colorsOf({ snapshot, vocabulary }: Files, words: string): string[] {
  let kept = colorsBySnapshot.get(snapshot);
  if (!kept) {
    kept = new Map();
    colorsBySnapshot.set(snapshot, kept);
  }
  const held = kept.get(words);
  if (held) return held;
  const read = knownQuery(vocabulary, words);
  const [row, ...rest] = read?.rows ?? [];
  const one = row !== undefined && !rest.length && read?.how !== "words" ? row : undefined;
  const colors = !read
    ? []
    : ((one === undefined ? null : madeTag({ snapshot, vocabulary }, one))?.colors ??
      nearestColors(snapshot, read));
  return keep(kept, words, colors, COLORS_KEPT);
}
const nearestColors = (
  snapshot: Snapshot,
  at: { vector: ArrayLike<number>; filter: ReturnType<typeof harmonyFilter> }
): string[] =>
  dominantColors(
    snapshotPalettes(snapshot, at.vector, DOMINANT_PALETTES, { filter: at.filter }).map(c => c.seed)
  );
/* the snapshot's table, where it was made for this vocabulary by this rule */
const tableOf = ({ snapshot, vocabulary }: Files): Uint8Array | null =>
  snapshot.tags?.length === vocabulary.phrases.length * TAG_BYTES &&
  (snapshot.tagsRule ?? 1) === TAGS_RULE
    ? snapshot.tags
    : null;
/* a phrase's tag from the table, or null where the builds have not come to it yet */
function madeTag(files: Files, row: number): ReturnType<typeof tagAt> | null {
  const table = tableOf(files);
  if (!table) return null;
  const { tagsNext = 0, tagsUnread = 0 } = files.snapshot;
  const { length } = files.vocabulary.phrases;
  return (row - tagsNext + length) % length < tagsUnread ? null : tagAt(table, row);
}

/** Reads `count` of the vocabulary's phrases again as tags into the snapshot's table, from where the last build left
    off, going round. A build may take three seconds of the Worker's processor and all three thousand take ten, so a tag
    trails the gallery by a few builds. A snapshot that brings no table of this rule starts one: what it does not hold
    yet it counts (`tagsUnread`), and the schedule builds on until it holds every phrase. The base a deploy ships holds
    every one of its own palettes' (scripts/search/index.ts tags). */
export function refreshTags(snapshot: Snapshot, vocabulary: Vocabulary, count: number): void {
  const { phrases } = vocabulary;
  const held = tableOf({ snapshot, vocabulary });
  const tags = held ? held.slice() : new Uint8Array(phrases.length * TAG_BYTES);
  const plain = plainRow(vocabulary);
  const from = held ? (snapshot.tagsNext ?? 0) : 0;
  const unread = held ? (snapshot.tagsUnread ?? 0) : phrases.length;
  for (let k = 0; k < Math.min(count, phrases.length); k++) {
    const row = (from + k) % phrases.length;
    writeTag(tags, row, {
      colors: nearestColors(snapshot, {
        vector: phraseVector(vocabulary, row),
        filter: harmonyFilter(phrases[row]!)
      }),
      plain: plain(row)
    });
  }
  snapshot.tags = tags;
  snapshot.tagsRule = TAGS_RULE;
  snapshot.tagsNext = (from + count) % phrases.length;
  snapshot.tagsUnread = Math.max(0, unread - count);
}

/* a tag leads to the palette list, searched; a page that searches elsewhere writes its own address from `query` */
const searchHref = (words: string) => `/palettes?${new URLSearchParams({ q: words })}`;
const tagOf = (files: Files, words: string, row?: number): SearchTag => ({
  label: words,
  href: searchHref(words),
  colors: (row === undefined ? null : madeTag(files, row))?.colors ?? colorsOf(files, words),
  query: words
});
const bounded = (limit: number, fallback: number) =>
  Math.max(1, Math.min(24, Math.floor(limit) || fallback));

/** What a search field holds, as its tags are asked for and kept: the words in lowercase, 100 characters at most, or a
    palette's seed in its own case. */
export function typedWords(raw: string | null | undefined): string {
  const typed = (raw ?? "").normalize("NFKC").replace(/\s+/gu, " ").trim();
  return paletteId(typed) ?? typed.toLowerCase().slice(0, 100);
}

async function searchFiles(env: SnapshotEnv): Promise<Files | null> {
  const [snapshot, vocabulary] = await Promise.all([loadSnapshot(env), loadVocabulary(env)]);
  return snapshot && vocabulary && snapshot.version === vocabulary.version
    ? { snapshot, vocabulary }
    : null;
}

/** A collection's tags' colors, in the tags' order: the colors the same words' tag shows in the search rows, none for
    words the vocabulary does not read, and none at all without the search files. */
export async function tagColors(env: SnapshotEnv, tags: readonly string[]): Promise<string[][]> {
  const files = tags.length ? await searchFiles(env) : null;
  return tags.map(tag => (files ? colorsOf(files, listWords(tag)) : []));
}

/** The row at rest, as tags; none without the search files, since a tag that finds nothing is no tag. */
export async function popularSearches(env: TagEnv, limit = 24): Promise<SearchTag[]> {
  const files = await searchFiles(env);
  if (!files) return [];
  const row = leadRow(files.vocabulary, await popularLists(env));
  return row.slice(0, bounded(limit, 24)).map(words => tagOf(files, words));
}

/* The vocabulary's phrases that are searches of their own, in its own order. A name written as one word beside the same
   name in two (darkblue, dark blue) is offered once, as the two, and a phrase that only adds a word of form to another
   (green blue gradient) is left out. */
function plainRow(voc: Vocabulary): (row: number) => boolean {
  const spaced = new Set(voc.phrases.filter(p => p.includes(" ")).map(p => p.replace(/ /g, "")));
  return row => {
    const phrase = voc.phrases[row]!;
    return (
      !(spaced.has(phrase) && !phrase.includes(" ")) &&
      !queryTokens(phrase).some(word => FORM_WORDS.has(word)) &&
      plainPhrase(knownQuery(voc, phrase), phrase)
    );
  };
}
/* read once per vocabulary: from the snapshot's table, else worked out, which takes an isolate some forty milliseconds
   for all of them */
const plainByVocabulary = new WeakMap<Vocabulary, { phrase: string; place: number }[]>();
function plainPhrases(files: Files): { phrase: string; place: number }[] {
  const { vocabulary: voc } = files;
  let plain = plainByVocabulary.get(voc);
  if (!plain) {
    let workOut: ReturnType<typeof plainRow> | undefined;
    const isPlain = (row: number) => {
      const made = madeTag(files, row);
      if (made) return made.plain;
      workOut ??= plainRow(voc);
      return workOut(row);
    };
    plain = voc.phrases
      .map((phrase, place) => ({ phrase, place }))
      .filter(({ place }) => isPlain(place));
    plainByVocabulary.set(voc, plain);
  }
  return plain;
}

/** How many of the phrases nearest a palette are read for its tags: enough that a dozen ideas stand once repeats go. */
const NEAR_PHRASES = 60;
/** How many tags of one kind a palette's row takes before the other kinds have had theirs. */
const OF_A_KIND = 4;

/** The searches a palette answers: the plain phrases nearest it, nearest first, each idea once, and no kind more than
    OF_A_KIND times while another has a phrase to give. */
async function likeSearches(
  env: SnapshotEnv,
  files: Files,
  seed: string,
  limit: number
): Promise<SearchTag[]> {
  const vector = await seedQueryVector(env, files.snapshot, seed);
  if (!vector) return [];
  const { vocabulary } = files;
  const near = (place: number) => {
    const phrase = phraseVector(vocabulary, place);
    let dot = 0;
    for (let k = 0; k < phrase.length; k++) dot += phrase[k] * vector[k];
    return dot;
  };
  const nearest = plainPhrases(files)
    .map(({ phrase, place }) => ({ phrase, place, score: near(place) }))
    .sort((a, b) => b.score - a.score)
    .slice(0, NEAR_PHRASES);
  const places = new Map(nearest.map(({ phrase, place }) => [phrase, place]));
  const ideas: string[] = [];
  for (const { phrase } of nearest) if (!repeats(vocabulary, phrase, ideas)) ideas.push(phrase);
  const taken = new Map<string, number>();
  const first: string[] = [];
  const later: string[] = [];
  for (const phrase of ideas) {
    const kind = kindOf(vocabulary, phrase);
    const n = taken.get(kind) ?? 0;
    taken.set(kind, n + 1);
    (n < OF_A_KIND ? first : later).push(phrase);
  }
  const row = new Set([...first, ...later].slice(0, limit));
  return ideas
    .filter(phrase => row.has(phrase))
    .map(phrase => tagOf(files, phrase, places.get(phrase)));
}

/** Whether one letter added, dropped or changed makes one text the other. */
function oneOff(a: string, b: string): boolean {
  const [long, short] = a.length >= b.length ? [a, b] : [b, a];
  if (long.length - short.length > 1) return false;
  let start = 0;
  while (start < short.length && long[start] === short[start]) start++;
  let end = 0;
  while (
    end < short.length - start &&
    long[long.length - 1 - end] === short[short.length - 1 - end]
  )
    end++;
  return long.length - start - end <= 1;
}

/** How well a phrase answers what is typed: itself, one it starts, one that holds it, one the typed words hold, then
    one letter off. Zero is no answer. */
export function closeness(candidate: string, typed: string): number {
  if (!typed) return 1;
  if (candidate === typed) return 6;
  if (candidate.startsWith(typed)) return 5;
  if (candidate.includes(typed)) return 4;
  if (candidate.length >= 3 && typed.includes(candidate)) return 3;
  if (typed.length >= 4 && oneOff(candidate, typed)) return 2;
  return 0;
}

/** The searches that answer what is typed, best first: the phrase the words mean (another language leads to it), then
    the phrases they begin, hold or are a letter from, the most searched first. Nothing typed is the row at rest; a
    palette in the words' place is answered by the searches it answers. */
export async function suggestSearches(env: TagEnv, raw = "", limit = 12): Promise<SearchTag[]> {
  const typed = typedWords(raw);
  if (!typed) return popularSearches(env, limit);
  const files = await searchFiles(env);
  if (!files) return [];
  if (paletteId(typed)) {
    const seed = canonicalPaletteSeed(typed);
    return seed ? likeSearches(env, files, seed, bounded(limit, 12)) : [];
  }
  /* what the words mean, when the vocabulary reads them as one phrase as they stand; a letter off is forgiven below,
     against the phrases alone: forgiven against every language, a word half typed meant something else */
  const read = knownQuery(files.vocabulary, typed);
  const meant =
    read?.whole && read.how === "exact" && read.phrases.length === 1 ? read.phrases[0] : null;
  return plainPhrases(files)
    .map(({ phrase, place }) => ({
      phrase,
      place,
      rank: phrase === meant ? 7 : closeness(phrase, typed)
    }))
    .filter(entry => entry.rank > 0)
    .sort((a, b) => b.rank - a.rank || yearRank(a.phrase) - yearRank(b.phrase) || a.place - b.place)
    .slice(0, bounded(limit, 12))
    .map(entry => tagOf(files, entry.phrase, entry.place));
}

/* the words a tag's label says: lowercase, without the words of form */
const labelWords = (label: string): string[] =>
  label
    .toLowerCase()
    .split(/[^\p{L}\p{N}]+/u)
    .filter(word => word && !FORM_WORDS.has(word));

/** Two kinds of tag in one row, a search and then a collection in turn, each kind in its own order. Given `labelOf`, a
    tag whose label says a word a tag before it said is left out and the next of its kind takes the turn, so Blue
    swatches never stands beside blue. */
export function mixTags<A, B>(
  searches: readonly A[],
  collections: readonly B[],
  limit = 24,
  labelOf?: (tag: A | B) => string
): (A | B)[] {
  const out: (A | B)[] = [];
  const said = new Set<string>();
  const queues: (A | B)[][] = [[...searches], [...collections]];
  const next = (queue: (A | B)[]): A | B | undefined => {
    while (queue.length) {
      const tag = queue.shift() as A | B;
      const words = labelOf ? labelWords(labelOf(tag)) : [];
      if (words.some(word => said.has(word))) continue;
      for (const word of words) said.add(word);
      return tag;
    }
    return undefined;
  };
  while (out.length < limit && queues.some(queue => queue.length)) {
    for (const queue of queues) {
      const tag = out.length < limit ? next(queue) : undefined;
      if (tag !== undefined) out.push(tag);
    }
  }
  return out;
}

/** A tag of the home's row: a search carries its words as `query`, a collection has none. */
export interface HomeTag {
  label: string;
  href: string;
  colors: string[];
  query?: string;
}

/** The home's row: searches and collections in turn. At rest no tag says again a word one before it said; with words,
    the searches and the collections that answer them. */
export async function homeTags(env: TagEnv, words = "", count = 24): Promise<HomeTag[]> {
  const each = Math.ceil(count / 2);
  const [searches, collections] = await Promise.all([
    words ? suggestSearches(env, words, each) : popularSearches(env, each * 2),
    suggestCollections(env, words, words ? each : each * 2)
  ]);
  const asTags = collections.map(c => ({ label: c.title, href: c.href, colors: c.colors }));
  return mixTags<HomeTag, HomeTag>(
    searches,
    asTags,
    each * 2,
    words ? undefined : tag => tag.label
  );
}

/* What the tags' address asks (`q`, `limit`, `both=1` for the home's row at rest, `lang`), read once for the answer
   and for the key the edge keeps it by. */
function asked(params: URLSearchParams) {
  const typed = typedWords(params.get("q"));
  const both = !typed && params.get("both") === "1";
  const limit = Math.floor(Number(params.get("limit") ?? ""));
  return {
    typed,
    both,
    limit: Math.max(both ? 2 : 1, Math.min(24, limit || (both ? 24 : 12))),
    lang: translatedLocale(params.get("lang"))
  };
}

/** The query the tags are kept at the edge by: what their answer reads, as it reads it. */
export function tagsKey(params: URLSearchParams): URLSearchParams {
  const { typed, both, limit, lang } = asked(params);
  return new URLSearchParams({
    q: typed,
    limit: String(limit),
    ...(both ? { both: "1" } : {}),
    ...(lang ? { lang } : {})
  });
}

/* A row as a page in another language shows it: a collection's tag says its translated title, and a search's tag the
   word Grabient translated its phrase as, searched in its place where the search reads it as that phrase, so a press
   finds what the English finds. Any other translation leaves the tag in English: a tag never says one search and makes
   another. */
async function inLanguage(
  env: TagEnv,
  lang: TranslatedLocale | null,
  tags: readonly HomeTag[]
): Promise<HomeTag[]> {
  if (!lang || !tags.length) return [...tags];
  const slugOf = (tag: HomeTag) =>
    !tag.query && /^\/[^?/@]+$/.test(tag.href) ? decodeURIComponent(tag.href.slice(1)) : null;
  const phrases = tags.flatMap(tag => (tag.query ? [tag.query] : []));
  // a page's words, which may trail a write by a moment, from the replica
  const db = { DB: replica(env) };
  const [titles, translated, vocabulary] = await Promise.all([
    collectionWords(
      db,
      lang,
      tags.map(slugOf).filter((slug): slug is string => !!slug)
    ),
    tagTranslations(db, lang, phrases),
    phrases.length ? loadVocabulary(env) : null
  ]);
  return tags.map(tag => {
    const slug = slugOf(tag);
    if (slug) {
      const title = titles.get(slug)?.title;
      return title ? { ...tag, label: title } : tag;
    }
    const word = tag.query && translated.get(tag.query);
    const words = listWords(word);
    if (!word || !vocabulary || tagWords(vocabulary, words) !== tag.query) return tag;
    return words === tag.query
      ? { ...tag, label: word }
      : { ...tag, label: word, href: searchHref(words), query: words };
  });
}

/** The tags for what a field holds, in the language asked: with nothing typed and `both`, the home's row; else the
    searches that answer it. A page's first paint and `GET /api/search-suggestions` both read them here. */
export async function suggestionsFor(
  env: TagEnv,
  params: URLSearchParams,
  now = Date.now()
): Promise<HomeTag[]> {
  const { typed, both, limit, lang } = asked(params);
  const key = typed ? null : `${both ? "both" : "searches"}:${limit}:${lang ?? ""}`;
  const held = key ? heldRows(env.DB) : null;
  const kept = key ? held?.get(key) : undefined;
  if (kept && now - kept.at < ROW_KEPT_MS) return kept.tags;
  const read = async () =>
    inLanguage(
      env,
      lang,
      await (both ? homeTags(env, "", limit) : suggestSearches(env, typed, limit))
    );
  if (!key || !held) return read();
  let made: HomeTag[] = [];
  try {
    const { value: tags, at } = await sharedRead(
      `tags/${key.replaceAll(":", "/")}`,
      ROW_KEPT_MS / 1000,
      async () => {
        made = await read();
        if (!made.length || !popularRead(env)) throw UNKEPT;
        return made;
      }
    );
    held.set(key, { at, tags });
    return tags;
  } catch (error) {
    if (error !== UNKEPT) throw error;
    // no older copy stands in its place: this isolate says it for a minute, while the lists are asked for again
    if (made.length) held.set(key, { at: now - ROW_KEPT_MS + LISTS_AGAIN, tags: made });
    return made;
  }
}
/* a row the data center does not keep: one that came out empty, as where the search files cannot be read, and one made
   while the database could not be read for its lists, which its older copy says better */
const UNKEPT = new Error("no tags");

/* The row at rest is the same for every reader of a language, and `GET /api/search-suggestions` keeps it five minutes
   at the edge; a page's first paint keeps it as long in its isolate, where it was made again from the search files,
   the popular lists and the collections for every page (about a sixth of a list page's CPU, 24 Oct 2026), and its data
   center for as long for the isolates to come, each of which made it with its first page. Only a
   made row is kept, never a request's work (@grabient/server/shared-work.ts); words typed are never kept. */
const ROW_KEPT_MS = 300_000;
const rows = new WeakMap<D1Database, Map<string, { at: number; tags: HomeTag[] }>>();
function heldRows(db: D1Database): Map<string, { at: number; tags: HomeTag[] }> {
  let held = rows.get(db);
  if (!held) {
    held = new Map();
    rows.set(db, held);
  }
  return held;
}

/** `GET /api/search-suggestions?q=&limit=&lang=` (`both=1`: the home's row): public, the same for everyone. Answers to
    typed words are kept an hour, since the vocabulary gives them; the row at rest five minutes, so a search scheduled
    for now is in it soon after its time. */
export async function searchSuggestionsResponse(request: Request, env: TagEnv): Promise<Response> {
  const params = new URL(request.url).searchParams;
  return Response.json(
    { suggestions: await suggestionsFor(env, params) },
    { headers: { "Cache-Control": `public, max-age=${typedWords(params.get("q")) ? 3600 : 300}` } }
  );
}
