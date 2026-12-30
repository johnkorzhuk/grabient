/* The palettes a search may show. D1 is the authority: the snapshot names candidates, and only what D1 holds now is
   shown, each as a list shows it with how fast it rises in each frame, which a search sorts by. */
import { allOf, type Db } from "@grabient/server/db/d1.ts";
import type { SearchItem } from "../../features/gallery/schema.ts";
import { drawnRead, nameColumn } from "../drawn/read.ts";
import { canonicalPaletteSeed } from "../files/resolve.ts";
import { itemOf, type PaletteRow, ROW } from "../gallery/list.ts";

/** A palette as a search shows it, before its score for the words. */
export type Item = Omit<SearchItem, "score">;

interface RisenRow extends PaletteRow {
  rising?: number;
  rising_3m?: number;
  rising_1y?: number;
}

const risingOf = (stored?: number) => Math.round((Number(stored) || 0) * 1e4) / 1e4;

function rowItem(row: RisenRow): Item | null {
  const item: Item | null = itemOf(row);
  if (!item) return null;
  if (risingOf(row.rising) > 0) item.rising = risingOf(row.rising);
  if (risingOf(row.rising_3m) > 0) item.rising3m = risingOf(row.rising_3m);
  if (risingOf(row.rising_1y) > 0) item.rising1y = risingOf(row.rising_1y);
  return item;
}

const marks = (n: number) => Array.from({ length: n }, () => "?").join(",");

/** Palettes as D1 shows them, by canonical seed, and the names kept for them in turn. */
export interface Shown {
  items: Map<string, Item>;
  said: (string | null)[];
}

/** What D1 shows of these palettes, by canonical seed: a gallery palette with its own view and likes, else a palette
    of a public collection drawn as its oldest public membership saved it. Anything else is no longer on the site. */
export async function searchableItems(
  env: { DB: Db },
  rawSeeds: readonly string[]
): Promise<Map<string, Item>> {
  const seeds = rawSeeds.slice(0, 96).flatMap(raw => canonicalPaletteSeed(raw) ?? []);
  return (await shownPalettes(env, seeds, false)).items;
}

/** The same for canonical seeds, 96 at most, with the names kept for them where `names` asks: both reads in one trip
    to the database. */
export async function shownPalettes(
  env: { DB: Db },
  canonical: readonly string[],
  names: boolean
): Promise<Shown> {
  const seeds = [...new Set(canonical.slice(0, 96))];
  const found = new Map<string, Item>();
  if (!seeds.length) return { items: found, said: [] };
  const read = (drawn: boolean) =>
    allOf<[RisenRow, RisenRow]>(
      env.DB,
      [
        `SELECT ${ROW}, rising, rising_3m, rising_1y${drawn ? `, ${nameColumn("k_palettes", true)}` : ""}
         FROM k_palettes WHERE seed IN (${marks(seeds.length)})`,
        ...seeds
      ],
      // CROSS JOIN keeps SQLite on the items' seed index
      [
        `SELECT i.seed, i.style, i.steps, i.angle, COALESCE(i.created_at, c.created_at) AS created_at${drawn ? `, ${nameColumn("i", true)}` : ""}
         FROM k_collection_items i CROSS JOIN k_collections c ON c.id = i.collection_id
         WHERE c.visibility = 'public' AND i.seed IN (SELECT value FROM json_each(?) AS s
           WHERE NOT EXISTS (SELECT 1 FROM k_palettes p WHERE p.seed = s.value))
         ORDER BY created_at ASC`,
        JSON.stringify(seeds)
      ]
    );
  const said = new Map<string, string>();
  for (const row of (await (names ? drawnRead(read) : read(false))).flat()) {
    const item = found.has(row.seed) ? null : rowItem(row);
    if (!item) continue;
    found.set(item.kseed, item);
    if (row.name) said.set(item.kseed, row.name);
  }
  return { items: found, said: names ? [...found.keys()].map(seed => said.get(seed) ?? null) : [] };
}
