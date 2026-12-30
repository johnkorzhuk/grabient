import { env } from "cloudflare:workers";
import { decodePalette, encodePalette, type Palette } from "@grabient/engine";
import { DEFAULT_LOCALE, isLocale, type Locale, messageKey, msg } from "@grabient/i18n";
import { all, allOf, replica } from "@grabient/server/db/d1.ts";
import type { Env } from "@grabient/server/env.ts";
import type { PaletteFacts } from "../../features/editor/facts.ts";
import { PALETTE_PAGE } from "../../lib/cache.ts";
import { json } from "../../lib/responses.ts";
import { savedText, savedView } from "../collections/files.ts";
import { DRAWN_JOIN, leadColors, leadColumns } from "../collections/read.ts";
import { drawnRead, embedHolds, textHolds, titleHolds } from "../drawn/read.ts";

/* What only the database knows of a palette, for its page: the view it was saved in, which its canonical address
   draws, the words written for it that its colors bear out, which its page wears in that view alone, the public
   collections that hold it, the most saved first, each titled in the page's language where it is translated, and how
   many like it. The page's title, its canonical, its description, its static page for crawlers and its Markdown read
   them, and its heart starts from the count. Read once per page, or per answer to a browser that opens the palette,
   the edge has no copy of, from a replica, in one round of three queries. A failed read of the words or the
   collections leaves the facts out: the page goes by the palette's colors, and no cache keeps it. A count that cannot
   be read is left out alone, and the browser asks for it. */

const HELD_MAX = 6;

/* each collection's first palettes come with it for its colors, in the order its page opens in; CROSS JOIN keeps
   SQLite on the items' seed index */
const holding = (
  drawn: boolean
) => `SELECT c.slug, c.title, c.description, t.title AS said, t.source, ${leadColumns(drawn)}
  FROM k_collection_items i CROSS JOIN k_collections c ON c.id = i.collection_id
  ${drawn ? DRAWN_JOIN : ""} LEFT JOIN k_translations t ON t.kind = 'collection' AND t.key = c.id AND t.locale = ?
  WHERE i.seed = ? AND c.visibility = 'public'
  GROUP BY c.id ORDER BY c.fork_count DESC, c.updated_at DESC, c.id LIMIT ${HELD_MAX}`;

interface SavedRow {
  title: string | null;
  embed: string | null;
  saved: string | null;
  holds: number | null;
}
interface HeldRow {
  slug: string;
  title: string;
  description: string;
  said: string | null;
  source: string | null;
  colors: string | null;
  seeds: string | null;
}

/** A palette's facts, or null when a read failed. Among them, whether the reads say nobody published it: the gallery
    holds no row of it and no public collection holds it. Such a palette is its maker's link to share, one of as many
    pages as there are palettes, and its page tells an index to leave it out: every seed has a page, whoever made it
    and however (the editor, an app through the MCP server, an old grabient.com link), where the index's are the
    palettes the gallery or a public collection holds. Google asks this of pages made to be shared by their link
    (Search Central, "Prevent user-generated spam", Oct 2026: only index content meant for Search), and of the 357
    English palette pages in its sample of pages it had crawled and left out on 4 Dec 2026, 338 were palettes the
    gallery does not hold, while palettes the sitemap lists waited to be crawled. A collection kept private publishes
    nothing, Grabient's own included, though its view is the palette's saved one; a count that could not be read
    leaves the word out, and the next read decides. */
export async function paletteFacts(
  seed: string,
  palette: Palette,
  locale: Locale,
  source: Pick<Env, "DB"> = env
): Promise<PaletteFacts | null> {
  const db = replica(source);
  const [read, counted] = await Promise.all([
    drawnRead(drawn =>
      allOf<[SavedRow, HeldRow]>(
        db,
        [savedText(drawn), seed],
        [holding(drawn), locale === DEFAULT_LOCALE ? "" : locale, seed]
      )
    ).catch((error: unknown) => {
      console.error("Palette facts unread", String(error));
      return null;
    }),
    all<{ n: number }>(db, "SELECT likes_count AS n FROM k_palettes WHERE seed = ?", seed).then(
      rows => ({ held: rows.length > 0, likes: Math.max(0, Number(rows[0]?.n) || 0) }),
      (error: unknown) => void console.error("Palette likes unread", String(error))
    )
  ]);
  if (!read) return null;
  const [texts, held] = read;
  const text = texts[0];
  const view = savedView(text?.saved);
  /* a title the colors contradict is left out, and the description goes with it, as are the words of a palette nothing
     saved, which no view is theirs */
  const title = text?.title;
  const holds = title ? (text.holds ?? textHolds(title, text.embed ?? "", palette)) : 0;
  const written =
    title && view && titleHolds(holds)
      ? {
          title,
          ...(text.embed && embedHolds(holds) ? { description: text.embed } : {}),
          view
        }
      : undefined;
  return {
    ...(view ? { saved: view } : {}),
    ...(written ? { written } : {}),
    heldBy: held.map(row => {
      /* a translation counts while the English it was made from is still the collection's */
      const current = row.said && row.source === messageKey(`${row.title}\n${row.description}`);
      return {
        slug: row.slug,
        title: current ? (row.said as string) : row.title,
        ...(current ? { english: row.title } : {}),
        colors: leadColors(row)
      };
    }),
    ...(counted === undefined ? {} : { likes: counted.likes }),
    ...(counted && !counted.held && !held.length ? { unpublished: true as const } : {}),
    readAt: Date.now()
  };
}

/** `GET /api/palette-facts?seed=&lang=`: a palette's facts for a page the browser opens on it, in the page's language
    (English where `lang` names none of the site's), its written words as they were written; kept at the edge as its
    page is. An address that is no palette's canonical seed is 404, and a failed read 503, which the browser takes for
    no facts and asks again. */
export async function paletteFactsResponse(
  request: Request,
  source: Pick<Env, "DB"> = env
): Promise<Response> {
  const params = new URL(request.url).searchParams;
  const seed = params.get("seed") ?? "";
  const palette = decodePalette(seed);
  if (!palette || encodePalette(palette) !== seed)
    return json({ error: msg("Not found") }, { status: 404 });
  const asked = params.get("lang");
  const facts = await paletteFacts(seed, palette, isLocale(asked) ? asked : DEFAULT_LOCALE, source);
  return facts
    ? json(facts, { headers: PALETTE_PAGE })
    : json({ error: msg("Something went wrong. Try again.") }, { status: 503 });
}
