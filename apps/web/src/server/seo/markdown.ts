import { decodePalette } from "@grabient/engine";
import { EFFECT_WORDS, effectView, parseEffect } from "@grabient/engine/effect.ts";
import { KIN_WORDS } from "@grabient/engine/kin.ts";
import { listedColors } from "@grabient/engine/listed.ts";
import { type PaletteWords, paletteMarkdown, plain } from "@grabient/engine/markdown.ts";
import { seedName } from "@grabient/engine/name.ts";
import type { Namer } from "@grabient/engine/precise-names.ts";
import { finishOf, type Style, styleWords, viewSearch } from "@grabient/engine/view.ts";
import { lookKind } from "../../features/editor/look.ts";
import { PAGE, TEXT } from "../../lib/cache.ts";
import {
  collectionCard,
  collectionSheet,
  effectCard,
  type PaletteView,
  paletteAddress
} from "../../lib/page-meta.ts";
import { json } from "../../lib/responses.ts";
import { type ColorAnswer, collectionColorAt } from "../collections/color.ts";
import { addressParams, viewAt } from "../files/address.ts";
import { resolvePalette } from "../files/resolve.ts";
import { AGENT_DATA, isoDay } from "./text.ts";

/* A palette or a collection as Markdown at its address plus .md, for an agent that reads text. A palette's is the
   engine's, with what only the database knows: the words written for it that its colors bear out, and the public
   collections that hold it. A collection's says its words, then every palette with its colors and its address. Both are
   English, out of search results, and name their page as the form of it to read. */

/** A public collection as its files read it. */
export interface CollectionWords {
  slug: string;
  title: string;
  description: string;
  tags: readonly string[];
  itemCount: number;
  /** who collected it, as its page names them: Grabient for its own */
  owner: string;
  updatedAt: number;
  items: readonly {
    seed: string;
    style: Style;
    steps: number;
    angle: number;
    /** the title its collection gives it, else the one written for it that its colors bear out */
    title?: string;
    /** what its collection says of it */
    description?: string;
    /** the whole look its collection keeps it in, as its address writes it after its seed */
    look?: string;
  }[];
}
/** What the files read from the database. A failed read of a palette's words leaves them out. */
export interface MarkdownReads {
  paletteWords(seed: string): Promise<{
    /** the view it was saved in, which its page's address draws */
    saved?: PaletteView;
    written: PaletteWords | null;
    heldBy: readonly { slug: string; title: string }[];
  }>;
  /** a public collection, or null where none is */
  collection(address: string): Promise<CollectionWords | null>;
  /** whether a name has a collection's address's shape */
  isCollection(address: string): boolean;
  /** the precise color names, where the deploy holds them */
  colorNames?(): Promise<Namer | null>;
}

/* out of search results, and naming the page it is a form of */
const markdown = (page: string, cache: Record<string, string>) => ({
  ...cache,
  ...AGENT_DATA,
  "Content-Type": "text/markdown; charset=utf-8",
  Link: `<${page}>; rel="alternate"; type="text/html"`
});

const codes = (hexes: readonly string[]) => hexes.map(hex => `\`${hex}\``).join(" ");

/** A collection as Markdown: its words, then every palette in its order and the view it was saved in, with its colors as
    the collection's page lists them (engine/listed.ts) and what the collection says of it. A palette the collection
    keeps in a look of its own (an effect) is linked playing it. A collection of one color gives the color's codes
    (`color`, server/collections/color.ts), and its shades and the colors that go with it before the palettes, as its
    page does. */
export function collectionMarkdown(
  doc: CollectionWords,
  origin: string,
  color: ColorAnswer | null = null
): string {
  const base = origin.replace(/\/$/, "");
  const rows = doc.items.map((item, i) => {
    const P = decodePalette(item.seed);
    /* a look that plays an effect is drawn as the effect, which its link plays, and named as the effect's page names
       it, its colors read as that page reads them */
    const effect = lookKind(item.look);
    const read = effect && P ? { ...item, ...effectView(P) } : item;
    const colors = P ? codes(listedColors(P, read)) : "";
    const name = item.title ?? (seedName(item.seed, read.style, read.steps) || item.seed);
    const address = `${base}/${item.seed}${item.look ? `?${item.look}` : viewSearch(item)}`;
    const drawn = effect ? EFFECT_WORDS[effect] : styleWords(item.style);
    const said = item.description ? `\n   ${plain(item.description)}` : "";
    return `${i + 1}. [${plain(name)}](${address}): ${drawn}, ${colors}${said}`;
  });
  const related = color?.related.map(
    ({ kind, url, colors }) => `- [${KIN_WORDS[kind]}](${url}): ${codes(colors)}\n`
  );
  return `# ${plain(doc.title)}

${doc.description ? `${plain(doc.description)}\n\n` : ""}![${plain(doc.title)}: a collection of color palettes](${collectionSheet(doc.slug, doc.updatedAt, origin)})

- Page: ${base}/${doc.slug}
- Palettes: ${doc.itemCount}
${color ? `- Color: ${codes([color.hex, color.rgb, color.hsl, color.oklch])}\n` : ""}${doc.tags.length ? `- Tags: ${doc.tags.map(plain).join(", ")}\n` : ""}- Collected by: ${plain(doc.owner)}
- Updated: ${isoDay(doc.updatedAt) ?? ""}
${related ? `\n## Shades and matching colors\n\n${related.join("")}` : ""}
## Palettes

${rows.join("\n")}

## Other forms

- [JSON](${base}/${doc.slug}.json)
- [ASE](${base}/${doc.slug}.ase)
- [GPL](${base}/${doc.slug}.gpl)
- [GRD](${base}/${doc.slug}.grd)
- [Design tokens](${base}/${doc.slug}.tokens.json)
- [Sheet](${collectionSheet(doc.slug, doc.updatedAt, origin)})
- [Sheet as SVG](${base}/${doc.slug}.svg)
- [CSS](${base}/${doc.slug}.css)
- [Image](${base}/api/png/collection?slug=${encodeURIComponent(doc.slug)})
- [Social card](${collectionCard(doc.slug, origin)})
- [More collections](${base}/collections)
- [Guide for agents](${base}/llms.txt)
`;
}

/** The Markdown at /{name}.md: a palette's, by its seed or an old grabient.com id the maps hold, else a public
    collection's. */
export async function markdownFile(
  name: string,
  request: Request,
  origin: string,
  reads: MarkdownReads
): Promise<Response> {
  const base = origin.replace(/\/$/, "");
  const found = resolvePalette(name);
  if (found) {
    const { seed, palette } = found;
    // the view and the effect as the file's cache key reads them (files/keys.ts), so one key never holds two files
    const params = addressParams(new URL(request.url).searchParams);
    const view = viewAt(params, palette.anchors.length);
    const [{ saved, written, heldBy }, names] = await Promise.all([
      reads.paletteWords(seed).catch(() => ({ saved: undefined, written: null, heldBy: [] })),
      reads.colorNames?.() ?? null
    ]);
    /* at an effect's address, the effect's words, which load with the first such file, and its page as the one the
       file is a form of */
    const effect = parseEffect(params);
    const code = effect ? await import("@grabient/engine/effect-code.ts") : null;
    const finish = finishOf(view);
    const words =
      effect &&
      code?.effectMarkdown(base, seed, effect, base + effectCard(seed, effect, view.angle, finish));
    const page =
      effect && code
        ? code.effectPage(base, seed, effect, view.angle, true, finish)
        : base + paletteAddress(seed, saved);
    const text = paletteMarkdown(seed, base, view, written, heldBy, names, words);
    if (text !== null) return new Response(text, { headers: markdown(page, TEXT) });
  }
  if (!found && reads.isCollection(name)) {
    const doc = await reads.collection(name);
    /* a collection changes as palettes join it: its Markdown follows within five minutes, as its page does */
    return doc
      ? new Response(collectionMarkdown(doc, origin, await collectionColorAt(doc.slug, origin)), {
          headers: markdown(`${base}/${doc.slug}`, PAGE)
        })
      : json({ error: "No collection has this address." }, { status: 404 });
  }
  return json({ error: "Invalid palette seed." }, { status: 404 });
}
