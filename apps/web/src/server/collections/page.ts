/* A public collection as its page in a language shows it, read in one trip to the database: the collection, its
   palettes, the words written for them, its own words in the site's languages, its tags' words and colors. Read one
   after another, each waiting for the last to name its collection, they were four trips, which a reader far from the
   database waited for in turn; the collection's address names it to every one of them. A collection of one color comes
   with its shades and the colors that go with it, which no read is made for (color.ts). */
import { allOf, overloaded, replica } from "@grabient/server/db/d1.ts";
import type { Env } from "@grabient/server/env.ts";
import { isCollectionSlug } from "../../features/collections/address.ts";
import type { Visibility } from "../../features/collections/schema.ts";
import type { CollectionDocument } from "../../features/collections/types.ts";
import { drawnRead } from "../drawn/read.ts";
import {
  documentStatements,
  localizeDocument,
  localizedDocument,
  type TranslatedLocale
} from "../mcp/admin/translations.ts";
import type { SnapshotEnv } from "../search/snapshot.ts";
import { tagColors } from "../search/tags.ts";
import { collectionColor } from "./color.ts";
import { collectionTexts, type TextRow, withWritten, written } from "./files.ts";
import {
  type CollectionRow,
  collectionBySlug,
  collectionVisibility,
  DRAWN_JOIN,
  documentOf,
  type ItemRow,
  itemsStatement,
  SELECT
} from "./read.ts";

export interface CollectionRead {
  doc: CollectionDocument | null;
  /** a collection its reader may not see lives here */
  private?: boolean;
  /** the languages besides English its words read in */
  languages?: readonly string[];
}

const ID = "(SELECT id FROM k_collections WHERE slug = ? AND visibility = 'public')";

/** The public collection at `slug` for its page in `locale` (null for English), or whether a private one lives there. */
export async function collectionPage(
  env: Pick<Env, "DB"> & SnapshotEnv,
  slug: string,
  locale: TranslatedLocale | null
): Promise<CollectionRead> {
  const db = { DB: replica(env) };
  if (!isCollectionSlug(slug)) return { doc: null, private: false };
  const read = await drawnRead(drawn =>
    allOf<
      [
        CollectionRow,
        { visibility: Visibility },
        ItemRow,
        TextRow,
        unknown,
        unknown,
        { tags: string }
      ]
    >(
      db.DB,
      [`${SELECT} WHERE c.slug = ? AND c.visibility = 'public'`, slug],
      ["SELECT visibility FROM k_collections WHERE slug = ?", slug],
      itemsStatement(ID, slug, drawn),
      /* each palette's own written title, which the page's list of hex codes calls it by: on the English page alone,
         since the titles are written in English and a page in another language names its palettes in its own, as its
         cards do */
      locale ? ["SELECT NULL WHERE 0"] : [collectionTexts(ID, drawn), slug],
      ...documentStatements(locale, slug),
      drawn
        ? [
            `SELECT s.tags FROM k_collections c ${DRAWN_JOIN.replace("LEFT ", "")} WHERE c.slug = ? AND c.visibility = 'public'`,
            slug
          ]
        : ["SELECT NULL WHERE 0"]
    )
  ).catch((error: unknown) => {
    // a database with too much to do is not asked for the same in five parts
    if (overloaded(error)) throw error;
    console.error("A collection's one read failed", String(error));
    return null;
  });
  if (!read) return inTurn(env, slug, locale);
  const [[row], [found], items, texts, words, tagged, [colors]] = read;
  if (!row) return { doc: null, private: found?.visibility === "private" };
  const plain = documentOf(row, items);
  const doc = locale ? plain : written(plain, texts);
  const { doc: shown, languages } = localizedDocument(locale, doc, words, tagged);
  // read from the tags as written, which a translation keeps in their order
  const tags = colors ? (JSON.parse(colors.tags) as string[][]) : await tagColors(env, doc.tags);
  return { doc: await colored(shown, tags), ...(languages.length ? { languages } : {}) };
}

/* the collection with the colors its page draws beside its palettes' */
async function colored(doc: CollectionDocument, tags: string[][]): Promise<CollectionDocument> {
  const color = await collectionColor(doc.slug);
  return { ...doc, tagColors: tags, ...(color ? { color: { related: color.related } } : {}) };
}

/* The same a read at a time, where the one trip failed: the words written for the palettes are left out where they
   alone cannot be read, and the page goes by their colors' names. */
async function inTurn(
  env: Pick<Env, "DB"> & SnapshotEnv,
  slug: string,
  locale: TranslatedLocale | null
): Promise<CollectionRead> {
  const db = { DB: replica(env) };
  const found = await collectionBySlug(db, slug);
  if (!found) return { doc: null, private: (await collectionVisibility(db, slug)) === "private" };
  const doc = locale ? found : await withWritten(db, found).catch(() => found);
  const [{ doc: shown, languages }, colors] = await Promise.all([
    localizeDocument(db, locale, doc),
    tagColors(env, doc.tags)
  ]);
  return { doc: await colored(shown, colors), ...(languages.length ? { languages } : {}) };
}
