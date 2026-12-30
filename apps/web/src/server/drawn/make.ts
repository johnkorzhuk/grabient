/* What pages show that only the stored rows decide, worked out once here instead of on every page that draws it: the
   name each palette's colors give it, whether they bear its written words out, and each public collection's strip and
   colors. On 26 Dec 2026 the strips and titles read two thirds of the database's rows, and a search named the same
   palettes a page before it had. A schedule of its own (jobs.ts) makes some of what is missing or no longer true each
   ten minutes, and a page works out for itself what is not here yet (read.ts), so nothing waits for it. */
import { decodePalette } from "@grabient/engine";
import { NAMING_RULE, namingText } from "@grabient/engine/naming.ts";
import type { Style } from "@grabient/engine/view.ts";
import { messageKey } from "@grabient/i18n";
import { all, batch, run, type Statement } from "@grabient/server/db/d1.ts";
import type { Env } from "@grabient/server/env.ts";
import {
  type CollectionRow,
  colorsOf,
  readStrips,
  selectWith,
  tagsOf
} from "../collections/read.ts";
import type { SnapshotEnv } from "../search/snapshot.ts";
import { tagColors } from "../search/tags.ts";
import { NAMED_VIEW, STRIP_RULE, TITLE_RULE, textHolds } from "./read.ts";

type JobEnv = Pick<Env, "DB"> & SnapshotEnv;

/** How many names and checks one run makes, a fraction of a millisecond each, and how many collections with no strip
    that stands: a run may take three seconds of the processor, and a new database asks for everything. */
const NAMES_A_RUN = 600;
const CHECKS_A_RUN = 400;
const STRIPS_A_RUN = 160;
/** Rows of one write: D1 takes a hundred values a statement. */
const ROWS = 20;
/** Collections of one read: their palettes come whole. */
const COLLECTIONS = 60;
/** How often a run comes, and among how many runs the collections that stand unchanged have their tags' colors read
    again: a tag's colors move only with the gallery round it, and a thousand tags take half a second. */
const RUN_EVERY = 600_000;
const TAG_TURNS = 12;

function* chunks<T>(list: readonly T[], size: number) {
  for (let i = 0; i < list.length; i += size) yield list.slice(i, i + size);
}
const writes = <T>(
  list: readonly T[],
  into: string,
  values: (one: T) => (string | number)[]
): Statement[] =>
  [...chunks(list, ROWS)].map(rows => {
    const each = rows.map(values);
    const marks = `(${each[0]!.map(() => "?").join(", ")})`;
    return [
      `INSERT OR REPLACE INTO ${into} VALUES ${each.map(() => marks).join(", ")}`,
      ...each.flat()
    ];
  });

/** The names of the palettes lists and collections show, in the views they show them in. */
async function makeNames(env: JobEnv, most: number): Promise<number> {
  const wanted = await all<{ seed: string; style: Style; steps: number; view: string }>(
    env.DB,
    `SELECT v.seed, v.style, v.steps, ${NAMED_VIEW("v")} AS view FROM (
       SELECT seed, style, steps FROM k_palettes UNION
       SELECT i.seed, i.style, i.steps FROM k_collection_items i JOIN k_collections c ON c.id = i.collection_id
       WHERE c.visibility = 'public') v
     WHERE NOT EXISTS (SELECT 1 FROM k_names n WHERE n.seed = v.seed AND n.view = ${NAMED_VIEW("v")}
       AND n.rule = ${NAMING_RULE})
     LIMIT ?`,
    most
  );
  if (wanted.length)
    await batch(
      env.DB,
      writes(wanted, "k_names (seed, view, rule, name)", row => [
        row.seed,
        row.view,
        NAMING_RULE,
        namingText(row.seed, row.style, row.steps) ?? ""
      ])
    );
  return wanted.length;
}

/** The written words a palette's colors bear out. */
async function makeChecks(env: JobEnv, most: number): Promise<number> {
  const wanted = await all<{ seed: string; title: string; embed: string; of: number }>(
    env.DB,
    `SELECT t.seed, t.title, t.embed, t.updated_at AS of FROM k_palette_texts t
     WHERE NOT EXISTS (SELECT 1 FROM k_title_checks h WHERE h.seed = t.seed AND h.of = t.updated_at
       AND h.rule = ${TITLE_RULE})
     LIMIT ?`,
    most
  );
  if (wanted.length)
    await batch(
      env.DB,
      writes(wanted, "k_title_checks (seed, of, rule, holds)", row => {
        const palette = decodePalette(row.seed);
        return [
          row.seed,
          row.of,
          TITLE_RULE,
          palette ? textHolds(row.title, row.embed, palette) : 0
        ];
      })
    );
  return wanted.length;
}

/** A public collection with the sum of its palettes' likes. */
type LikedRow = CollectionRow & { likes_sum: number };

/** Each public collection as pages draw it, written where it moved, and none of one that is public no more. The sum of
    its likes is read before its palettes are, so a like made meanwhile leaves a strip no page takes. */
async function makeStrips(env: JobEnv, now: number): Promise<number> {
  const [rows, held] = await Promise.all([
    all<LikedRow>(
      env.DB,
      `${selectWith("c.likes_sum")} WHERE c.visibility = 'public' ORDER BY c.id`
    ),
    all<{ id: string; of: number; likes: number; rule: string; mark: string; tags: string }>(
      env.DB,
      "SELECT collection_id AS id, of, likes, rule, mark, tags FROM k_collection_strips"
    )
  ]);
  const shown = new Set(rows.map(row => row.id));
  if (held.some(row => !shown.has(row.id)))
    await run(
      env.DB,
      `DELETE FROM k_collection_strips WHERE collection_id NOT IN
         (SELECT id FROM k_collections WHERE visibility = 'public')`
    );
  const kept = new Map(held.map(row => [row.id, row]));
  const standing = (row: CollectionRow) => {
    const strip = kept.get(row.id);
    return strip?.of === row.updated_at && strip.rule === STRIP_RULE ? strip : undefined;
  };
  const turn = Math.floor(now / RUN_EVERY) % TAG_TURNS;
  const again = new Set([
    ...rows.filter((_, i) => i % TAG_TURNS === turn),
    ...rows.filter(row => !standing(row)).slice(0, STRIPS_A_RUN)
  ]);
  const tags = [...new Set([...again].flatMap(row => tagsOf(row.tags)))];
  const colored = await tagColors(env, tags);
  const colorsOfTag = new Map(tags.map((tag, i) => [tag, colored[i]!]));
  // no word has a color where the search's files could not be read: what is kept stands, and a new strip waits
  const read = !tags.length || colored.some(colors => colors.length);
  const tagsText = (row: LikedRow) =>
    again.has(row) && read
      ? JSON.stringify(tagsOf(row.tags).map(tag => colorsOfTag.get(tag) ?? []))
      : standing(row)?.tags;
  let written = 0;
  for (const some of chunks(rows, COLLECTIONS)) {
    const popular = await readStrips(env, some, "popular", false, true);
    const rising = await readStrips(env, some, "rising", false, true);
    const moved = some.flatMap(row => {
      const tagged = tagsText(row);
      if (tagged === undefined) return [];
      const first = popular.get(row.id)!;
      const made = [
        JSON.stringify(first),
        JSON.stringify(rising.get(row.id)),
        // the first palettes in the popular order are the ones a collection's colors are read from (LEAD_SEEDS)
        JSON.stringify(colorsOf(first.preview.map(item => item.seed).join(" "))),
        tagged
      ];
      const mark = messageKey(made.join("\n"));
      const strip = standing(row);
      return strip?.mark === mark && strip.likes === row.likes_sum
        ? []
        : [[row.id, row.updated_at, row.likes_sum, STRIP_RULE, mark, ...made]];
    });
    written += moved.length;
    /* a row is a few kilobytes and a batch takes them one by one; a collection deleted meanwhile takes its row with
       it */
    if (moved.length)
      await batch(
        env.DB,
        moved.map(
          (values): Statement => [
            `INSERT OR REPLACE INTO k_collection_strips
               (collection_id, of, likes, rule, mark, popular, rising, colors, tags)
             SELECT ?, ?, ?, ?, ?, ?, ?, ?, ? WHERE EXISTS (SELECT 1 FROM k_collections WHERE id = ?)`,
            ...values,
            values[0]!
          ]
        )
      );
  }
  return written;
}

export interface DrawnReport {
  names: number;
  checks: number;
  strips: number;
}
/** One run's part. The names come first, since a strip carries its palettes'. Each kind is made by itself: a row one of
    them fails on, which every run would meet again, holds back neither of the others, and the run fails at its end. */
export async function makeDrawn(
  env: JobEnv,
  { names = NAMES_A_RUN, checks = CHECKS_A_RUN, now = Date.now() } = {}
): Promise<DrawnReport> {
  const failed: unknown[] = [];
  const made = async (kind: Promise<number>) => {
    try {
      return await kind;
    } catch (error) {
      failed.push(error);
      return 0;
    }
  };
  const report = {
    names: await made(makeNames(env, names)),
    checks: await made(makeChecks(env, checks)),
    strips: await made(makeStrips(env, now))
  };
  if (failed.length) throw failed[0];
  return report;
}

/** Lets go of the names and checks of palettes the site shows no more. */
export async function pruneDrawn(env: Pick<Env, "DB">): Promise<{ names: number; checks: number }> {
  const names = await run(
    env.DB,
    `DELETE FROM k_names WHERE NOT EXISTS (SELECT 1 FROM k_palettes p WHERE p.seed = k_names.seed)
       AND NOT EXISTS (SELECT 1 FROM k_collection_items i WHERE i.seed = k_names.seed)`
  );
  const checks = await run(
    env.DB,
    `DELETE FROM k_title_checks
     WHERE NOT EXISTS (SELECT 1 FROM k_palette_texts t WHERE t.seed = k_title_checks.seed)`
  );
  return { names: names.changes, checks: checks.changes };
}
