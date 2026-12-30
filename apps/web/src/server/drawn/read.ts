/* What the schedule worked out once for pages (make.ts: k_names, k_title_checks, k_collection_strips), as the
   pages' reads take it. A row counts only where it was made from what stands now, by the rule that stands now; for
   anything else the page works it out itself, as it does for all of it where the tables are not there yet. */
import { titleFaults } from "@grabient/engine/name.ts";
import { knowNaming, NAMING_RULE } from "@grabient/engine/naming.ts";
import type { Palette } from "@grabient/engine/palette.ts";
import type { Style } from "@grabient/engine/view.ts";

/** The number of the rule a written title is checked by (titleFaults): raised with any change to it. */
export const TITLE_RULE = 1;
/** What a collection's strip was made by: the naming's rule, whose names it carries, and the number of its own shape
    (collections/read.ts Strip), raised with any change to what the job writes of a collection. */
export const STRIP_RULE = `${NAMING_RULE}-1`;

/* An isolate of a deploy whose migration has not run yet finds no such table, reads without them, and looks again
   later: a deploy's own isolates outlive the minute its migration takes. */
const NOT_THERE = /no such table: k_(?:names|title_checks|collection_strips)/;
const LOOK_AGAIN = 60_000;
let missedAt = Number.NEGATIVE_INFINITY;

/** A read that may take what was worked out once: `read` is asked for its SQL with the tables, or without them. */
export async function drawnRead<T>(read: (drawn: boolean) => Promise<T>): Promise<T> {
  if (Date.now() - missedAt < LOOK_AGAIN) return read(false);
  try {
    return await read(true);
  } catch (error) {
    if (!NOT_THERE.test(String(error))) throw error;
    missedAt = Date.now();
    return read(false);
  }
}

/** The view a row's name was kept under (namingView), over the row's columns. */
export const NAMED_VIEW = (at: string) =>
  `CASE WHEN ${at}.style LIKE '%Swatches' THEN ${at}.style || ${at}.steps ELSE ${at}.style END`;

/** The kept name of the palette a row holds, as a column `name`: `at` is the row's table or its alias. */
export const nameColumn = (at: string, drawn: boolean): string =>
  drawn
    ? `(SELECT n.name FROM k_names n WHERE n.seed = ${at}.seed AND n.view = ${NAMED_VIEW(at)}
        AND n.rule = ${NAMING_RULE}) AS name`
    : "NULL AS name";

/** Hands a list's kept names to its cards: `said` holds one, or none, for each item in turn. */
export function sayNames<T extends { style: Style; steps: number }>(
  items: readonly T[],
  seedOf: (item: T) => string,
  said: readonly (string | null | undefined)[] | undefined
): void {
  said?.forEach((name, i) => {
    const item = items[i];
    if (name && item) knowNaming(seedOf(item), item.style, item.steps, name);
  });
}

/** What a text's row says of its check, as a column `holds`: `at` is the text's table or its alias. */
export const holdsColumn = (at: string, drawn: boolean): string =>
  drawn
    ? `(SELECT h.holds FROM k_title_checks h WHERE h.seed = ${at}.seed AND h.of = ${at}.updated_at
        AND h.rule = ${TITLE_RULE}) AS holds`
    : "NULL AS holds";

/** Whether a palette's colors bear out its written title, and its description, summed as the table keeps it. */
export const textHolds = (title: string, embed: string, palette: Palette): number =>
  (titleFaults(title, palette).length ? 0 : 1) +
  (embed && !titleFaults(embed, palette).length ? 2 : 0);
/** The parts of a sum textHolds made. */
export const titleHolds = (holds: number): boolean => (holds & 1) > 0;
export const embedHolds = (holds: number): boolean => (holds & 2) > 0;
