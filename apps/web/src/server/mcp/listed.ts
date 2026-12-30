import { decodePalette } from "@grabient/engine/codec.ts";
import { paletteTitle, readPalette } from "@grabient/engine/name.ts";
import type { Style } from "@grabient/engine/view.ts";
import { texts as paletteTexts, writtenWords } from "../collections/files.ts";
import { card, type Shown, shown } from "./cards.ts";
import type { ToolContext } from "./tool.ts";

/* Palettes under their titles on Grabient, as the account's tools and the search for agents (search/agents.ts) answer
   them: a list's rows as cards, each named as its page names it. */

type PaletteText = Awaited<ReturnType<typeof paletteTexts>>[number];

/** What a palette is called: its written title where its colors bear it out, in whatever view it is drawn, or what
    its colors call it in its view. */
export const titleOf = (s: Shown, written?: PaletteText) =>
  writtenWords(written, () => s.palette)?.title ??
  paletteTitle(readPalette(s.palette, s.style, s.steps), s.style);

/** Rows a list read, as its cards: each in the view it is kept in, under its title on Grabient. */
export async function cardsOf<
  Row extends { kseed: string; style: string; steps: number; angle: number }
>(
  c: Pick<ToolContext, "env" | "origin">,
  rows: readonly Row[],
  more: (row: Row) => Record<string, unknown>
) {
  const written = new Map(
    (
      await paletteTexts(
        c.env,
        rows.map(row => row.kseed)
      )
    ).map(t => [t.seed, t])
  );
  return rows.flatMap(row => {
    const palette = decodePalette(row.kseed);
    if (!palette) return [];
    const s = shown(row.kseed, palette, {
      style: row.style as Style,
      steps: Number(row.steps),
      angle: Number(row.angle)
    });
    return [card(c.origin, s, titleOf(s, written.get(row.kseed)), more(row))];
  });
}
