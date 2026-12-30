import { decodePalette } from "@grabient/engine";
import { DOMINANT_PALETTES, dominantColors } from "@grabient/engine/dominant.ts";
import { keptKeyframes, knowNaming } from "@grabient/engine/naming.ts";
import { DEFAULT_STYLE, isStyle, STEPS_MIN, type Style } from "@grabient/engine/view.ts";
import { all, type Db, first, type Statement } from "@grabient/server/db/d1.ts";
import {
  isCollectionSlug,
  type PaletteOrder,
  sortCollectionItems
} from "../../features/collections/address.ts";
import {
  type CollectionInput,
  type CollectionItemInput,
  MAX_COLLECTION_ITEMS,
  type Visibility
} from "../../features/collections/schema.ts";
import type {
  CollectionDocument,
  CollectionItem,
  CollectionPage,
  CollectionPreview,
  CollectionSort,
  CollectionSummary
} from "../../features/collections/types.ts";
import { keptLook } from "../../features/editor/look.ts";
import type { RisingFrame } from "../../lib/orders.ts";
import { drawnRead, nameColumn, STRIP_RULE, sayNames } from "../drawn/read.ts";
import { digest, sharedRead } from "../shared-reads.ts";

/* Reading collections: one public collection by its address, a page of a list, the collections that hold a palette,
   and the rows the sitemap, the share cards and the admin's checklist read. Every read is bounded: a page of rows, a
   strip of palettes a row, a collection's hundred palettes. A private collection is its owner's alone: a public read
   names `visibility = 'public'` in its query, and only a caller that has checked who is asking reads past it. */

/** A database to read: the primary (env.DB), or a request's replica session for a public read. */
export type Reader = { DB: Db };

export type OwnerKind = "user" | "agent";
export interface CollectionOwner {
  kind: OwnerKind;
  id: string;
}
/** The stored values behind a collection, for ownership checks and changes. Never sent to a client. */
export interface CollectionRecord {
  id: string;
  slug: string;
  owner: CollectionOwner;
  input: CollectionInput;
  createdAt: number;
  /** a saved copy: the id of the collection it was saved from */
  forkedFrom: string | null;
}

export interface CollectionRow {
  id: string;
  slug: string;
  owner_kind: OwnerKind;
  owner_id: string;
  title: string;
  description: string;
  tags: string;
  visibility: Visibility;
  item_count: number;
  created_at: number;
  updated_at: number;
  fork_count: number;
  forked_from: string | null;
  owner_name: string | null;
  owner_display: string | null;
  /** 1 where WORDS_PUBLIC holds */
  words_public?: number;
  /** its strip in the list's order as the job kept it, null where none stands; absent where a read asked for none */
  strip?: string | null;
}

/** Whose words for their palettes anyone may read, as SQL over a collection `c`: Grabient's and an admin's are the
    site's own, while a person's are theirs alone, whoever may see the collection. The pages, the files, the apps and
    the search all read it here. */
export const WORDS_PUBLIC = `(c.owner_kind = 'agent' OR (c.owner_kind = 'user' AND c.owner_id IN
  (SELECT id FROM auth_user WHERE role = 'admin')))`;

/** A collection's columns, its owner's names (an account's username and display name, an agent's own name) and
    whether anyone may read the words it gives its palettes. */
export const SELECT = `SELECT c.id, c.slug, c.owner_kind, c.owner_id, c.title, c.description, c.tags, c.visibility,
  c.item_count, c.created_at, c.updated_at, c.fork_count, c.forked_from,
  CASE WHEN c.owner_kind = 'user' THEN u.username ELSE c.owner_id END AS owner_name,
  CASE WHEN c.owner_kind = 'user' THEN u.name END AS owner_display,
  ${WORDS_PUBLIC} AS words_public
  FROM k_collections c LEFT JOIN auth_user u ON c.owner_kind = 'user' AND u.id = c.owner_id`;

/** What the schedule worked out for a collection `c`, joined to it while it is still true (drawn/make.ts): no write
    changed it since and its palettes' likes add up to what they did, so a like shows as soon as it does without. What
    neither tells shows with the schedule's next run, ten minutes later at most: a like and an unlike of two of its
    palettes, the week's scores, read again every six hours, and an owner who is an admin no more. */
export const DRAWN_JOIN = `LEFT JOIN k_collection_strips s ON s.collection_id = c.id AND s.of = c.updated_at
  AND s.likes = c.likes_sum AND s.rule = '${STRIP_RULE}'`;
/** SELECT with one more column. */
export const selectWith = (column: string) =>
  SELECT.replace(" AS words_public", ` AS words_public, ${column}`);
/** SELECT with each public collection's strip in an order beside it, as the job kept it. */
export const selectDrawn = (order: PaletteOrder, drawn: boolean) =>
  drawn ? `${selectWith(`s.${order} AS strip`)} ${DRAWN_JOIN}` : selectWith("NULL AS strip");

/** Whether the words a collection gives its palettes may be read by anyone (WORDS_PUBLIC, read with the row). */
export const wordsPublic = (row: Pick<CollectionRow, "words_public">): boolean =>
  row.words_public === 1;

/** How many palettes a list's card of a collection draws, its page's first. */
export const PREVIEW_ITEMS = 12;
/** How many palettes a preview read by position holds, for a caller that names palettes and draws no card. */
export const FIRST_ITEMS = 6;

/** A collection's tags as written; an unreadable list reads as none. */
export function tagsOf(raw: string): string[] {
  try {
    const parsed: unknown = JSON.parse(raw);
    return Array.isArray(parsed)
      ? parsed.filter((tag): tag is string => typeof tag === "string")
      : [];
  } catch {
    return [];
  }
}

export const summaryOf = (row: CollectionRow, preview: CollectionPreview[]): CollectionSummary => ({
  slug: row.slug,
  title: row.title,
  description: row.description,
  tags: tagsOf(row.tags),
  visibility: row.visibility,
  owner: {
    kind: row.owner_kind,
    name: row.owner_name ?? null,
    ...(row.owner_kind === "user" ? { display: row.owner_display?.trim() || null } : {})
  },
  itemCount: Number(row.item_count) || 0,
  createdAt: Number(row.created_at),
  updatedAt: Number(row.updated_at),
  saves: Math.max(0, Number(row.fork_count) || 0),
  preview
});

/* When a palette was made: the first time the site showed it, in the gallery or in a public collection. An agent makes
   most palettes inside a collection and a like brings them into the gallery later, so the gallery's own time alone would
   read as that like's. A private collection's times are its owner's, never another reader's. The collection's own
   membership counts on its own page. A row from before memberships kept times reads as its collection's. */
const FIRST_PUBLIC = (seed: string) => `(SELECT MIN(COALESCE(j.created_at, jc.created_at))
  FROM k_collection_items j JOIN k_collections jc ON jc.id = j.collection_id
  WHERE j.seed = ${seed} AND jc.visibility = 'public')`;
const madeAt = (...times: unknown[]): number | undefined => {
  const known = times.map(Number).filter(time => Number.isFinite(time) && time > 0);
  return known.length ? Math.min(...known) : undefined;
};
/* later than any time a row holds, so a time not known is never the earliest */
const LATE = "9e15";
/** A palette's week's rising score as a page sorts by it, where it has one. */
const risingOf = (raw: unknown) => {
  const rising = Number(raw) || 0;
  return rising > 0 ? { rising: Math.round(rising * 1e4) / 1e4 } : {};
};

export interface ItemRow {
  collection_id: string;
  position: number;
  seed: string;
  style: string;
  steps: number;
  angle: number;
  created_at?: number | null;
  likes_count?: number | null;
  rising?: number | null;
  gallery_at?: number | null;
  first_public?: number | null;
  title?: string | null;
  description?: string | null;
  /** the look the collection keeps it in, as its row keeps it (lookOf) */
  look?: string | null;
  /** the kept name (drawn/read.ts nameColumn) */
  name?: string | null;
}
const styleOf = (raw: string): Style => (isStyle(raw) ? raw : DEFAULT_STYLE);
/** The words a collection gives one of its palettes, where it gives any. */
const wordsOf = (row: { title?: string | null; description?: string | null }) => ({
  ...(row.title ? { title: row.title } : {}),
  ...(row.description ? { description: row.description } : {})
});
/** The look a collection keeps one of its palettes in, where it keeps one: read again beside the view it is kept in
    (keptLook), so it always agrees with it. Anyone who may see the collection may see it, as its view. */
function lookOf(
  seed: string,
  look: string | null | undefined,
  view: Parameters<typeof keptLook>[2]
) {
  const kept = keptLook(seed, look, view);
  return kept ? { look: kept } : {};
}

/** The read of a collection's palettes in its own order, `id` naming the collection as SQL with the one value `of`:
    each with its likes, its week's rising score, when it was made, the words the collection gives it, the look it keeps
    it in and, where `drawn` asks, the name kept for it. */
export const itemsStatement = (id: string, of: string, drawn: boolean): Statement => [
  `SELECT i.position, i.seed, i.style, i.steps, i.angle, i.created_at, i.title, i.description, i.look, p.likes_count,
     p.rising, p.created_at AS gallery_at, ${FIRST_PUBLIC("i.seed")} AS first_public, ${nameColumn("i", drawn)}
   FROM k_collection_items i LEFT JOIN k_palettes p ON p.seed = i.seed
   WHERE i.collection_id = ${id} ORDER BY i.position LIMIT ${MAX_COLLECTION_ITEMS}`,
  of
];
/** Its rows as a page shows them, their words for a reader who may read them (`words`). A kept name goes to the card
    that says it. */
export function itemsFrom(
  rows: readonly ItemRow[],
  row: Pick<CollectionRow, "created_at">,
  words = true
): CollectionItem[] {
  return rows.flatMap(item => {
    // a name is kept for a seed that is a palette's, with its keyframes counted
    const keyframes = item.name
      ? keptKeyframes(item.name)
      : decodePalette(item.seed)?.anchors.length;
    if (!keyframes) return [];
    const view = {
      style: styleOf(item.style),
      steps: Math.max(STEPS_MIN, keyframes, Number(item.steps) || 0),
      angle: Number(item.angle) || 0
    };
    if (item.name) knowNaming(item.seed, view.style, view.steps, item.name);
    return [
      {
        kseed: item.seed,
        ...view,
        likes: Math.max(0, Number(item.likes_count) || 0),
        createdAt:
          madeAt(item.gallery_at, item.first_public, item.created_at ?? row.created_at) ??
          Number(row.created_at),
        position: Number(item.position),
        ...risingOf(item.rising),
        ...(words ? wordsOf(item) : {}),
        ...lookOf(item.seed, item.look, view)
      }
    ];
  });
}
/** A collection's palettes, read by its id. */
export async function itemsOf(
  env: Reader,
  row: Pick<CollectionRow, "id" | "created_at">,
  words = true
): Promise<CollectionItem[]> {
  const [query, ...params] = itemsStatement("?", row.id, false);
  return itemsFrom(await all<ItemRow>(env.DB, query, ...params), row, words);
}

/** A collection's first palettes as a list's card draws them: the first of its page's own order, each with its place and
    its words. */
export const previewOf = (items: readonly CollectionItem[]): CollectionPreview[] =>
  sortCollectionItems(items)
    .slice(0, PREVIEW_ITEMS)
    .map(
      ({ kseed, style, steps, angle, createdAt, likes, position, title, description, look }) => ({
        seed: kseed,
        style,
        steps,
        angle,
        createdAt,
        likes,
        position,
        ...wordsOf({ title, description }),
        ...(look ? { look } : {})
      })
    );

/** A collection's preview palettes as a page draws them, each look as its row keeps it, and the names kept for them in
    turn. */
export interface Strip {
  preview: CollectionPreview[];
  said: (string | null)[];
}
/* A strip's palette as a page shows it, its look read again as every read gives one back (lookOf): what a look says is
   the code's of the day, and the schedule's strips outlive a deploy. */
const shownIn = ({ look, ...item }: CollectionPreview): CollectionPreview => ({
  ...item,
  ...lookOf(item.seed, look, item)
});

/** Each collection's preview palettes, by its id: read, or for a public list (`shared`) as the schedule worked them
    out (drawn/make.ts). One it has none for that is still true, its collection new, changed or a palette of it liked
    since, is read as this data center keeps it for every language and isolate, a minute where the list is Rising's and
    five otherwise. That copy is kept by the collection's last change too, which every write to its palettes moves, so
    an edited collection's strip is read again at once and only likes reorder a kept one. Their words come where
    everyone may read them, and on the owner's own list (`own`). */
async function previews(
  env: Reader,
  rows: readonly CollectionRow[],
  first: boolean,
  order: PaletteOrder,
  shared: boolean,
  own: boolean
): Promise<Map<string, CollectionPreview[]>> {
  if (!rows.length) return new Map();
  if (first) return readFirsts(env, rows);
  const strips = new Map<string, Strip>();
  if (shared) {
    const asked = rows.some(row => row.strip === undefined)
      ? await keptStrips(env, rows, order)
      : new Map(rows.map(row => [row.id, row.strip]));
    for (const [id, strip] of asked) if (strip) strips.set(id, JSON.parse(strip) as Strip);
  }
  const rest = rows.filter(row => !strips.has(row.id));
  if (rest.length) {
    const read = async () => [...(await readStrips(env, rest, order, own, shared)).entries()];
    const ids = rest.map(row => `${row.id}:${row.updated_at}`).join(",");
    const entries = shared
      ? (
          await sharedRead(
            `strips/${order}/${await digest(ids)}`,
            order === "rising" ? 60 : 300,
            read
          )
        ).value
      : await read();
    for (const [id, strip] of entries) strips.set(id, strip);
  }
  const map = new Map<string, CollectionPreview[]>();
  for (const [id, { preview, said }] of strips) {
    sayNames(preview, item => item.seed, said);
    map.set(id, preview.map(shownIn));
  }
  return map;
}

/* the strips the job kept for these collections, by id */
async function keptStrips(
  env: Reader,
  rows: readonly CollectionRow[],
  order: PaletteOrder
): Promise<Map<string, string | null | undefined>> {
  const kept = await drawnRead(async drawn =>
    drawn
      ? all<{ id: string; strip: string | null }>(
          env.DB,
          `SELECT c.id, s.${order} AS strip FROM k_collections c ${DRAWN_JOIN}
           WHERE c.id IN (SELECT value FROM json_each(?))`,
          JSON.stringify(rows.map(row => row.id))
        )
      : []
  );
  return new Map(kept.map(row => [row.id, row.strip]));
}

/* the first few palettes as each collection orders them, by its order's index alone */
async function readFirsts(
  env: Reader,
  rows: readonly CollectionRow[]
): Promise<Map<string, CollectionPreview[]>> {
  const map = new Map<string, CollectionPreview[]>(rows.map(row => [row.id, []]));
  const held = await all<ItemRow>(
    env.DB,
    `SELECT collection_id, position, seed, style, steps, angle, look FROM (
       SELECT i.collection_id, i.position, i.seed, i.style, i.steps, i.angle, i.look,
         ROW_NUMBER() OVER (PARTITION BY i.collection_id ORDER BY i.position) AS n
       FROM k_collection_items i WHERE i.collection_id IN (SELECT value FROM json_each(?)))
     WHERE n <= ? ORDER BY collection_id, n`,
    JSON.stringify(rows.map(row => row.id)),
    FIRST_ITEMS
  );
  for (const row of held) {
    const view = {
      style: styleOf(row.style),
      steps: Number(row.steps),
      angle: Number(row.angle)
    };
    map.get(row.collection_id)?.push({
      seed: row.seed,
      ...view,
      position: Number(row.position),
      ...lookOf(row.seed, row.look, view)
    });
  }
  return map;
}

/** Each collection's palettes its page shows first in `order`, the order the list opens it in, each with its likes,
    its rising score, when it was made and its look as the row keeps it, and with the names kept for them where `names`
    asks. */
export async function readStrips(
  env: Reader,
  rows: readonly CollectionRow[],
  order: PaletteOrder,
  own: boolean,
  names: boolean
): Promise<Map<string, Strip>> {
  const map = new Map<string, Strip>(rows.map(row => [row.id, { preview: [], said: [] }]));
  const worded = new Set(rows.filter(row => own || wordsPublic(row)).map(row => row.id));
  if (!rows.length) return map;
  const created = new Map(rows.map(row => [row.id, Number(row.created_at)]));
  /* sortCollectionItems in SQL: the most liked first, or the rising first and then the newest (madeAt: the earliest
     time known), the collection's own order settling a tie */
  const rising = order === "rising";
  const rank = rising
    ? `MAX(ROUND(COALESCE(p.rising, 0), 4), 0) DESC, MIN(COALESCE(p.created_at, ${LATE}),
         COALESCE(${FIRST_PUBLIC("i.seed")}, ${LATE}), COALESCE(i.created_at, c.created_at)) DESC, i.position`
    : "COALESCE(p.likes_count, 0) DESC, i.position";
  const read = (drawn: boolean) =>
    all<ItemRow>(
      env.DB,
      `SELECT t.collection_id, t.position, t.seed, t.style, t.steps, t.angle, t.created_at, t.title, t.description,
         t.look, t.likes_count, t.rising, t.gallery_at, ${FIRST_PUBLIC("t.seed")} AS first_public,
         ${nameColumn("t", drawn)}
       FROM (SELECT i.collection_id, i.position, i.seed, i.style, i.steps, i.angle, i.created_at, i.title, i.description,
           i.look, p.likes_count, p.rising, p.created_at AS gallery_at,
           ROW_NUMBER() OVER (PARTITION BY i.collection_id ORDER BY ${rank}) AS n
         FROM k_collection_items i ${rising ? "JOIN k_collections c ON c.id = i.collection_id " : ""}LEFT JOIN k_palettes p ON p.seed = i.seed
         WHERE i.collection_id IN (SELECT value FROM json_each(?))) t
       WHERE t.n <= ? ORDER BY t.collection_id, t.n`,
      JSON.stringify(rows.map(row => row.id)),
      PREVIEW_ITEMS
    );
  for (const row of await (names ? drawnRead(read) : read(false))) {
    const strip = map.get(row.collection_id);
    if (!strip) continue;
    strip.preview.push({
      seed: row.seed,
      style: styleOf(row.style),
      steps: Number(row.steps),
      angle: Number(row.angle),
      createdAt:
        madeAt(
          row.gallery_at,
          row.first_public,
          row.created_at ?? created.get(row.collection_id)
        ) ?? created.get(row.collection_id),
      likes: Math.max(0, Number(row.likes_count) || 0),
      position: Number(row.position),
      ...risingOf(row.rising),
      ...(worded.has(row.collection_id) ? wordsOf(row) : {}),
      ...(row.look ? { look: row.look } : {})
    });
    strip.said.push(row.name || null);
  }
  return map;
}

/** Which palettes each collection of a page comes with: the ones its page shows first (a list's cards), the first few
    by position (a caller that names palettes and draws none), or none. */
export type Previews = "page" | "first" | false;

export interface PageOf {
  query: string;
  sort: CollectionSort;
  frame?: RisingFrame;
  page: number;
  limit: number;
  total: number;
  unkept?: boolean;
  guessed?: string[];
}

/** A page of summaries. A public list's strips are `shared` by the data center; an owner's, which can be private, are
    read, and carry the words the owner gives their palettes (`own`). */
export async function pageOf(
  env: Reader,
  rows: readonly CollectionRow[],
  head: PageOf,
  strip: Previews = "page",
  shared = false,
  own = false
): Promise<CollectionPage> {
  const strips = strip
    ? await previews(
        env,
        rows,
        strip === "first",
        head.sort === "rising" ? "rising" : "popular",
        shared,
        own
      )
    : new Map();
  return {
    ...head,
    totalPages: Math.max(1, Math.ceil(head.total / head.limit)),
    items: rows.map(row => summaryOf(row, strips.get(row.id) ?? [])),
    fetchedAt: Date.now()
  };
}

/** A public collection by its address, whole. A caller that has checked who is asking (the owner, an admin on one of
    Grabient's collections) reads a private one with `trusted`. */
export async function collectionBySlug(
  env: Reader,
  slug: string,
  trusted = false
): Promise<CollectionDocument | null> {
  if (!isCollectionSlug(slug)) return null;
  const row = await first<CollectionRow>(
    env.DB,
    `${SELECT} WHERE c.slug = ?${trusted ? "" : " AND c.visibility = 'public'"}`,
    slug
  );
  if (!row) return null;
  const { preview: _, ...summary } = summaryOf(row, []);
  return { ...summary, items: await itemsOf(env, row, trusted || wordsPublic(row)) };
}
/** A public collection from the rows a page's one read brought (page.ts). */
export function documentOf(row: CollectionRow, items: readonly ItemRow[]): CollectionDocument {
  const { preview: _, ...summary } = summaryOf(row, []);
  return { ...summary, items: itemsFrom(items, row, wordsPublic(row)) };
}

/** Whether a collection lives at this address, and who may see it: a one-segment address resolves by it. */
export async function collectionVisibility(env: Reader, slug: string): Promise<Visibility | null> {
  if (!isCollectionSlug(slug)) return null;
  const row = await first<{ visibility: Visibility }>(
    env.DB,
    "SELECT visibility FROM k_collections WHERE slug = ?",
    slug
  );
  return row?.visibility ?? null;
}

async function recordBy(
  env: Reader,
  column: "slug" | "id",
  value: string
): Promise<CollectionRecord | null> {
  const row = await first<CollectionRow>(env.DB, `${SELECT} WHERE c.${column} = ?`, value);
  if (!row) return null;
  const items = await all<{
    seed: string;
    style: string;
    steps: number;
    angle: number;
    title: string | null;
    description: string | null;
    look: string | null;
  }>(
    env.DB,
    "SELECT seed, style, steps, angle, title, description, look FROM k_collection_items WHERE collection_id = ? ORDER BY position LIMIT ?",
    row.id,
    MAX_COLLECTION_ITEMS
  );
  return {
    id: row.id,
    slug: row.slug,
    owner: { kind: row.owner_kind, id: row.owner_id },
    createdAt: Number(row.created_at),
    forkedFrom: row.forked_from ?? null,
    input: {
      title: row.title,
      description: row.description,
      tags: tagsOf(row.tags),
      visibility: row.visibility,
      items: items.map(item => {
        const view = {
          style: styleOf(item.style),
          steps: Number(item.steps),
          angle: Number(item.angle)
        };
        return {
          seed: item.seed,
          ...view,
          ...wordsOf(item),
          ...lookOf(item.seed, item.look, view)
        };
      })
    }
  };
}
/** The stored values behind an address, whoever owns it. */
export const collectionRecord = (env: Reader, slug: string) =>
  isCollectionSlug(slug) ? recordBy(env, "slug", slug) : Promise.resolve(null);
export const recordById = (env: Reader, id: string) => recordBy(env, "id", id);

export const ownedBy = (record: Pick<CollectionRecord, "owner">, owner: CollectionOwner) =>
  record.owner.kind === owner.kind && record.owner.id === owner.id;

/* A collection's colors are read from its first palettes, about a millisecond, and only for the rows a request shows. They
   are a pure function of those palettes, so they are kept by them, the oldest out first. */
const COLORS_KEPT = 512;
const colorsBySeeds = new Map<string, string[]>();
/** One to five colors of the palettes a collection leads with: what its tag shows under the pointer. */
export function colorsOf(seeds: string | null): string[] {
  const key = seeds ?? "";
  const known = colorsBySeeds.get(key);
  if (known) return known;
  const colors = dominantColors(key.split(" ").filter(Boolean));
  if (colorsBySeeds.size >= COLORS_KEPT) colorsBySeeds.delete(colorsBySeeds.keys().next().value!);
  colorsBySeeds.set(key, colors);
  return colors;
}
/** The first palettes of the collection whose id is `id` (a column or a `?`), space separated, in the order its page
    opens in: the most liked first, its own order settling a tie (sortCollectionItems). Its colors are read from these,
    so a collection shows the same colors wherever it is named, and they are the colors its page opens on. */
export const leadSeedsOf = (id: string) => `(SELECT group_concat(seed, ' ') FROM (SELECT i.seed
  FROM k_collection_items i LEFT JOIN k_palettes k ON k.seed = i.seed WHERE i.collection_id = ${id}
  ORDER BY COALESCE(k.likes_count, 0) DESC, i.position LIMIT ${DOMINANT_PALETTES}))`;
/** The same, as a column of a query over collections `c`. */
export const LEAD_SEEDS = leadSeedsOf("c.id");

/** What a collection `c` shows its colors from, as columns: the colors the job kept for it (over DRAWN_JOIN), and its
    first palettes where it kept none. */
export const leadColumns = (drawn: boolean) =>
  drawn
    ? `s.colors, CASE WHEN s.colors IS NULL THEN ${LEAD_SEEDS} END AS seeds`
    : `NULL AS colors, ${LEAD_SEEDS} AS seeds`;
export const leadColors = (row: { colors: string | null; seeds: string | null }): string[] =>
  row.colors ? (JSON.parse(row.colors) as string[]) : colorsOf(row.seeds);

/** The public collections that hold a palette, each once however many views of it it holds, the most saved first:
    where a palette's page leads on to. */
export async function collectionsHolding(
  env: Reader,
  seed: string,
  limit = 6
): Promise<{ slug: string; title: string; colors: string[] }[]> {
  // CROSS JOIN keeps SQLite on the items' seed index
  const rows = await all<{ slug: string; title: string; seeds: string | null }>(
    env.DB,
    `SELECT c.slug, c.title, ${LEAD_SEEDS} AS seeds FROM k_collections c
     WHERE c.id IN (SELECT i.collection_id FROM k_collection_items i WHERE i.seed = ?) AND c.visibility = 'public'
     ORDER BY c.fork_count DESC, c.updated_at DESC, c.id LIMIT ?`,
    seed,
    Math.max(1, Math.min(24, Math.floor(limit) || 6))
  );
  return rows.map(row => ({ slug: row.slug, title: row.title, colors: colorsOf(row.seeds) }));
}

/** collectionsHolding for several palettes in one query, by seed. */
export async function collectionsHoldingEach(
  env: Reader,
  seeds: readonly string[],
  limit = 6
): Promise<Map<string, { slug: string; title: string }[]>> {
  const held = new Map<string, { slug: string; title: string }[]>();
  if (!seeds.length) return held;
  const rows = await all<{ seed: string; slug: string; title: string }>(
    env.DB,
    `SELECT seed, slug, title FROM (
       SELECT seed, slug, title,
         ROW_NUMBER() OVER (PARTITION BY seed ORDER BY fork_count DESC, updated_at DESC, id) AS n
       FROM (SELECT DISTINCT i.seed, c.id, c.slug, c.title, c.fork_count, c.updated_at
         FROM k_collection_items i CROSS JOIN k_collections c ON c.id = i.collection_id
         WHERE i.seed IN (SELECT value FROM json_each(?)) AND c.visibility = 'public'))
     WHERE n <= ? ORDER BY seed, n`,
    JSON.stringify([...new Set(seeds)].slice(0, 96)),
    Math.max(1, Math.min(24, Math.floor(limit) || 6))
  );
  for (const row of rows)
    held.set(row.seed, [...(held.get(row.seed) ?? []), { slug: row.slug, title: row.title }]);
  return held;
}

/** Every public collection's address and when it last changed, newest first: the sitemap's rows. */
export async function collectionSitemapRows(
  env: Reader,
  limit = 45_000
): Promise<{ slug: string; updatedAt: number }[]> {
  const rows = await all<{ slug: string; updated_at: number }>(
    env.DB,
    "SELECT slug, updated_at FROM k_collections WHERE visibility = 'public' ORDER BY updated_at DESC, id LIMIT ?",
    Math.max(1, Math.min(45_000, Math.floor(limit)))
  );
  return rows.map(row => ({ slug: row.slug, updatedAt: Number(row.updated_at) }));
}

/** One of Grabient's collections as an admin's checklist offers it: its first palettes give its colors. */
export interface SiteCollectionChoice {
  slug: string;
  title: string;
  count: number;
  updatedAt: number;
  seeds: string[];
}
const SITE_CHOICE_SEEDS = 6;
/** Grabient's collections, any visibility, the latest changed first. */
export async function siteCollectionChoices(env: Reader): Promise<SiteCollectionChoice[]> {
  const [lists, firsts] = await Promise.all([
    all<{ id: string; slug: string; title: string; count: number; updatedAt: number }>(
      env.DB,
      `SELECT id, slug, title, item_count AS count, updated_at AS updatedAt FROM k_collections
       WHERE owner_kind = 'agent' ORDER BY updated_at DESC, id`
    ),
    all<{ id: string; seed: string }>(
      env.DB,
      `SELECT id, seed FROM (SELECT i.collection_id AS id, i.seed,
         ROW_NUMBER() OVER (PARTITION BY i.collection_id ORDER BY i.position) AS n
       FROM k_collection_items i JOIN k_collections c ON c.id = i.collection_id WHERE c.owner_kind = 'agent')
       WHERE n <= ?`,
      SITE_CHOICE_SEEDS
    )
  ]);
  const seeds = new Map<string, string[]>();
  for (const row of firsts) seeds.set(row.id, [...(seeds.get(row.id) ?? []), row.seed]);
  return lists.map(row => ({
    slug: row.slug,
    title: row.title,
    count: Number(row.count),
    updatedAt: Number(row.updatedAt),
    seeds: seeds.get(row.id) ?? []
  }));
}

const ITEM_KEY = "seed || ' ' || style || ' ' || steps || ' ' || angle";
/** How many of these items each of Grabient's collections holds, for the ones that hold any. */
export async function siteCollectionsHolding(
  env: Reader,
  items: readonly CollectionItemInput[]
): Promise<Record<string, number>> {
  const keys = [...new Set(items.map(i => `${i.seed} ${i.style} ${i.steps} ${i.angle}`))];
  const rows = await all<{ slug: string; n: number }>(
    env.DB,
    `SELECT c.slug, COUNT(*) AS n FROM k_collection_items i JOIN k_collections c ON c.id = i.collection_id
     WHERE c.owner_kind = 'agent' AND i.seed IN (SELECT value FROM json_each(?))
       AND ${ITEM_KEY} IN (SELECT value FROM json_each(?)) GROUP BY c.slug`,
    JSON.stringify([...new Set(items.map(item => item.seed))]),
    JSON.stringify(keys)
  );
  return Object.fromEntries(rows.map(row => [row.slug, Number(row.n)]));
}

/** Grabient's collections that hold a palette, with its place and view in each: what a gallery deletion takes it out of. */
export async function agentCollectionsHolding(
  env: Reader,
  seed: string
): Promise<
  {
    id: string;
    slug: string;
    title: string;
    agent: string;
    position: number;
    style: Style;
    steps: number;
    angle: number;
  }[]
> {
  const rows = await all<{
    id: string;
    slug: string;
    title: string;
    agent: string;
    position: number;
    style: string;
    steps: number;
    angle: number;
  }>(
    env.DB,
    `SELECT c.id, c.slug, c.title, c.owner_id AS agent, i.position, i.style, i.steps, i.angle
     FROM k_collection_items i JOIN k_collections c ON c.id = i.collection_id
     WHERE i.seed = ? AND c.owner_kind = 'agent' ORDER BY c.slug LIMIT 200`,
    seed
  );
  return rows.map(row => ({
    ...row,
    style: styleOf(row.style),
    position: Number(row.position),
    steps: Number(row.steps),
    angle: Number(row.angle)
  }));
}
