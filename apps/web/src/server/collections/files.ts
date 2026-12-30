import { decodePalette } from "@grabient/engine";
import { MARKDOWN_LEAD, type PaletteWords } from "@grabient/engine/markdown.ts";
import type { Palette } from "@grabient/engine/palette.ts";
import { isStyle, type Style, type View } from "@grabient/engine/view.ts";
import { all, first } from "@grabient/server/db/d1.ts";
import type { CollectionDocument } from "../../features/collections/types.ts";
import { drawnRead, embedHolds, holdsColumn, textHolds, titleHolds } from "../drawn/read.ts";
import { collectionBySlug, collectionsHolding, type Reader, WORDS_PUBLIC } from "./read.ts";

export { isCollectionSlug } from "../../features/collections/address.ts";

/* What a public collection's files (its Markdown and swatch files) and a palette's Markdown read of the collections:
   the files area writes them. Agents read them, so they stay in English. */

/** A public collection as its files write it: each palette in the collection's own order, with the title written for
    it where its colors bear the title out, in whatever view or look the collection holds it, and the whole look the
    collection keeps it in where it keeps one. */
export interface CollectionForFiles {
  slug: string;
  title: string;
  description: string;
  tags: readonly string[];
  itemCount: number;
  /** who collected it, as the file says it */
  owner: string;
  updatedAt: number;
  items: readonly {
    seed: string;
    style: Style;
    steps: number;
    angle: number;
    title?: string;
    description?: string;
    /** the look as the palette's address writes it after its seed (editor/look.ts's keptLook) */
    look?: string;
  }[];
}

/** The view a palette was saved in when its words were written, which they describe, as a JSON array of style, steps
    and angle, for the palette whose seed `seed` names: the gallery's, else the one the first of Grabient's collections
    to take it gave it (an item taken before items kept their times first). Null for a palette neither holds. */
export const SAVED_VIEW = (seed: string) => `COALESCE(
  (SELECT json_array(p.style, p.steps, p.angle) FROM k_palettes p WHERE p.seed = ${seed}),
  (SELECT json_array(i.style, i.steps, i.angle) FROM k_collection_items i
     JOIN k_collections c ON c.id = i.collection_id AND c.owner_kind = 'agent'
     WHERE i.seed = ${seed} ORDER BY i.created_at IS NOT NULL, i.created_at, c.created_at, i.position LIMIT 1))`;

/** One palette's row, by the seed it is read with: the words written for it where any are, and SAVED_VIEW's view
    whether or not they are. */
export const SAVED_TEXT = `SELECT t.title, t.embed, ${SAVED_VIEW("s.seed")} AS saved
  FROM (SELECT ? AS seed) s LEFT JOIN k_palette_texts t ON t.seed = s.seed`;
/** The same with what the kept check of the words says. */
export const savedText = (drawn: boolean) =>
  SAVED_TEXT.replace("t.embed,", `t.embed, ${holdsColumn("t", drawn)},`);

export type SavedView = Pick<View, "style" | "steps" | "angle">;
/** A view SAVED_VIEW read, or none. */
export function savedView(raw: string | null | undefined): SavedView | undefined {
  if (!raw) return undefined;
  try {
    const [style, steps, angle] = JSON.parse(raw) as unknown[];
    return isStyle(style) && Number.isInteger(steps) && Number.isInteger(angle)
      ? { style, steps: steps as number, angle: angle as number }
      : undefined;
  } catch {
    return undefined;
  }
}

export interface TextRow {
  seed: string;
  title: string;
  embed: string;
  /** SAVED_VIEW's */
  saved: string | null;
  /** what the kept check of its words says (drawn/read.ts), where there is one */
  holds?: number | null;
}
/** The rows of the words written for palettes, each with its check, over the seeds `seeds` names as SQL. */
const textsOf = (seeds: string, drawn: boolean) =>
  `SELECT t.seed, t.title, t.embed, ${SAVED_VIEW("t.seed")} AS saved, ${holdsColumn("t", drawn)}
   FROM k_palette_texts t WHERE t.seed IN (${seeds})`;
export const texts = async (env: Reader, seeds: readonly string[]) =>
  seeds.length
    ? await drawnRead(drawn =>
        all<TextRow>(
          env.DB,
          textsOf("SELECT value FROM json_each(?)", drawn),
          JSON.stringify([...new Set(seeds)])
        )
      )
    : [];
/** The words written for a collection's palettes that show no title of the collection's own, by the collection's id as
    SQL: they have none, or it is a reader's, whose words for them are the reader's alone (WORDS_PUBLIC). */
export const collectionTexts = (id: string, drawn: boolean) =>
  textsOf(
    `SELECT i.seed FROM k_collection_items i JOIN k_collections c ON c.id = i.collection_id
     WHERE i.collection_id = ${id} AND (COALESCE(i.title, '') = '' OR NOT ${WORDS_PUBLIC})`,
    drawn
  );

/** A palette's written words where its colors bear the title out, with the view it was saved in, which the description
    describes: the description only where it holds too. The title is the palette's name in every view (John, 12 Nov
    2026: "palettes with an ai generated title use that title"). None for a palette nothing saved. */
export function writtenWords(
  text: TextRow | undefined,
  palette: () => Palette | null
): { title: string; embed: string; view: SavedView } | null {
  const view = savedView(text?.saved);
  if (!text || !view) return null;
  const holds = text.holds ?? checked(text, palette());
  return titleHolds(holds)
    ? { title: text.title, embed: embedHolds(holds) ? text.embed : "", view }
    : null;
}
const checked = (text: TextRow, palette: Palette | null): number =>
  palette ? textHolds(text.title, text.embed, palette) : 0;

/** A public collection with the title written for each of its palettes that has none of the collection's own, in
    whatever view or look the collection holds it: what its English page's list of hex codes calls each palette, as
    its files do. One read for the collection's seeds; none where every palette has the collection's own title. Its
    callers go on without it where it fails. */
export async function withWritten<T extends Pick<CollectionDocument, "items">>(
  env: Reader,
  doc: T
): Promise<T> {
  const bare = doc.items.filter(item => !item.title);
  if (!bare.length) return doc;
  return written(
    doc,
    await texts(
      env,
      bare.map(item => item.kseed)
    )
  );
}
/** The same from the rows a read brought. */
export function written<T extends Pick<CollectionDocument, "items">>(
  doc: T,
  rows: readonly TextRow[]
): T {
  if (!rows.length) return doc;
  const written = new Map(rows.map(text => [text.seed, text]));
  return {
    ...doc,
    items: doc.items.map(item => {
      if (item.title) return item;
      const title = writtenWords(written.get(item.kseed), () => decodePalette(item.kseed))?.title;
      return title ? { ...item, written: title } : item;
    })
  };
}

/** The public collection at `slug`, as its files write it; null for a private one or none. */
export async function collectionForFiles(
  env: Reader,
  slug: string
): Promise<CollectionForFiles | null> {
  const doc = await collectionBySlug(env, slug);
  if (!doc) return null;
  const written = new Map(
    (
      await texts(
        env,
        doc.items.map(item => item.kseed)
      )
    ).map(text => [text.seed, text])
  );
  return {
    slug: doc.slug,
    title: doc.title,
    description: doc.description,
    tags: doc.tags,
    itemCount: doc.itemCount,
    owner:
      doc.owner.kind === "agent"
        ? "Grabient"
        : doc.owner.display || doc.owner.name || "a Grabient account",
    updatedAt: doc.updatedAt,
    // a palette is named as its collection names it, else by the title written for it, in whatever view or look the
    // collection holds it
    items: doc.items.map(item => {
      const title =
        item.title ?? writtenWords(written.get(item.kseed), () => decodePalette(item.kseed))?.title;
      return {
        seed: item.kseed,
        style: item.style,
        steps: item.steps,
        angle: item.angle,
        ...(title ? { title } : {}),
        ...(item.description ? { description: item.description } : {}),
        ...(item.look ? { look: item.look } : {})
      };
    })
  };
}

/** What a palette's Markdown says beyond its colors: the view it was saved in, which its page's address draws, the
    words written for it that its colors bear out, its description cut to the file's lead, which the file names it by in
    that view alone, and the public collections that hold it. */
export async function paletteWords(
  env: Reader,
  seed: string
): Promise<{
  saved?: SavedView;
  written: PaletteWords | null;
  heldBy: { slug: string; title: string }[];
}> {
  const [row, held] = await Promise.all([
    first<{ title: string | null; embed: string | null; saved: string | null }>(
      env.DB,
      SAVED_TEXT,
      seed
    ),
    collectionsHolding(env, seed)
  ]);
  const saved = savedView(row?.saved);
  const text = row?.title
    ? { seed, title: row.title, embed: row.embed ?? "", saved: row.saved }
    : undefined;
  const words = writtenWords(text, () => decodePalette(seed));
  return {
    ...(saved ? { saved } : {}),
    written: words && {
      title: words.title,
      ...(words.embed ? { lead: clip(words.embed, MARKDOWN_LEAD) } : {}),
      view: words.view
    },
    heldBy: held.map(({ slug, title }) => ({ slug, title }))
  };
}

/** Text cut to `max` characters: at the last sentence's end past its first sixty, else at a word past them, with an
    ellipsis. */
function clip(text: string, max: number): string {
  const clean = text.replace(/\s+/g, " ").trim();
  if (clean.length <= max) return clean;
  const cut = clean.slice(0, max);
  let end = 0;
  for (const found of cut.matchAll(/[.!?](?= )|[。！？]/g)) end = found.index + 1;
  if (end > 60) return cut.slice(0, end);
  const word = cut.lastIndexOf(" ");
  return `${(word > 60 ? cut.slice(0, word) : cut.slice(0, max - 1)).replace(/[,;:、，]$/, "")}…`;
}
