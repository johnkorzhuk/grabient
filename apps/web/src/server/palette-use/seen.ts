import { run } from "@grabient/server/db/d1.ts";
import type { Env } from "@grabient/server/env.ts";
import { checkLimits } from "@grabient/server/limits/check.ts";

/* The palettes of a public collection's page a reader had on screen (POST /api/used, action `seen`): one row a day,
   collection and palette. With the takes made on the same page it says how often a palette is taken by those who saw it,
   which the page's own view cannot, since few readers reach a page's end. An address counts a palette of a collection
   once a day, as this isolate remembers it. Nothing names the reader. The triggers of migration 0065 keep the totals. */

const SLUG = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const SEED = /^k[\w-]{1,63}$/;
const SEEN_MAX = 50;
const DAY = 86_400_000;

/** What an address was counted seeing today, `address slug` to its seeds: the oldest go past ADDRESSES_MAX. */
const ADDRESSES_MAX = 2000;
/** more than any collection holds (MAX_COLLECTION_ITEMS): past it an address is making seeds up */
const SEEDS_MAX = 100;
const counted = new Map<string, Set<string>>();
let countedDay = 0;
function fresh(address: string, slug: string, seeds: readonly string[], day: number): string[] {
  if (day !== countedDay) {
    counted.clear();
    countedDay = day;
  }
  const key = `${address} ${slug}`;
  const had = counted.get(key) ?? new Set<string>();
  counted.delete(key);
  counted.set(key, had);
  if (counted.size > ADDRESSES_MAX) counted.delete(counted.keys().next().value!);
  return seeds.filter(seed => had.size < SEEDS_MAX && !had.has(seed) && had.add(seed));
}

interface SeenInput {
  collection: string;
  seeds: string[];
}
/** The body as sent, checked: null for any other. */
function seenInput(body: unknown): SeenInput | null {
  if (!body || typeof body !== "object") return null;
  const { action, collection, seeds } = body as Record<string, unknown>;
  if (action !== "seen" || typeof collection !== "string" || !Array.isArray(seeds)) return null;
  if (collection.length > 80 || !SLUG.test(collection)) return null;
  if (!seeds.length || seeds.length > SEEN_MAX) return null;
  const read = [...new Set(seeds)];
  return read.every((seed): seed is string => typeof seed === "string" && SEED.test(seed))
    ? { collection, seeds: read }
    : null;
}

/** Counts them: only palettes the public collection holds. */
export async function countSeen(
  env: Env,
  address: string,
  body: unknown,
  now = Date.now()
): Promise<void> {
  const input = seenInput(body);
  if (!input) return;
  const allowed = async (...check: Parameters<typeof checkLimits>[1][number]) =>
    (await checkLimits(env, [check]))?.success === true;
  if (!(await allowed(`seen:${address}`, "paletteSeen", input.seeds.length))) return;
  const day = Math.floor(now / DAY);
  const seeds = fresh(address, input.collection, input.seeds, day);
  if (!seeds.length || !(await allowed("palette-seen", "paletteSeenDaily", seeds.length))) return;
  await run(
    env.DB,
    `INSERT INTO k_palette_seen (day, collection, seed, count)
     SELECT DISTINCT ?, c.slug, i.seed, 1 FROM k_collections c JOIN k_collection_items i ON i.collection_id = c.id
     WHERE c.slug = ? AND c.visibility = 'public' AND i.seed IN (SELECT value FROM json_each(?))
     ON CONFLICT (day, collection, seed) DO UPDATE SET count = count + 1`,
    day,
    input.collection,
    JSON.stringify(seeds)
  );
}
