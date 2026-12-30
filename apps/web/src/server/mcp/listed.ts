import { decodePalette } from "@grabient/engine/codec.ts";
import { type EffectKind, effectView } from "@grabient/engine/effect.ts";
import { paletteTitle, readPalette, writtenTitle } from "@grabient/engine/name.ts";
import type { Style } from "@grabient/engine/view.ts";
import { lookKind } from "../../features/editor/look.ts";
import { texts as paletteTexts, writtenWords } from "../collections/files.ts";
import { card, type Shown, shown } from "./cards.ts";
import type { ToolContext } from "./tool.ts";

/* Palettes under their titles on Grabient, as the account's tools and the search for agents (search/agents.ts) answer
   them: a list's rows as cards, each named as its page names it. */

type PaletteText = Awaited<ReturnType<typeof paletteTexts>>[number];

/** What a palette is called: its written title where its colors bear it out, in whatever view it is drawn, or what
    its colors call it in its view. Played as the effect a kept look plays, it is named as the effect's page names it:
    its written title, else its colors read as that page reads them, and the effect in its style's place. */
export function titleOf(s: Shown, written?: PaletteText, effect?: EffectKind | null): string {
  const own = writtenWords(written, () => s.palette)?.title;
  if (!effect) return own ?? paletteTitle(readPalette(s.palette, s.style, s.steps), s.style);
  const read = effectView(s.palette);
  if (own) return writtenTitle(own, read.style, effect);
  return paletteTitle(
    readPalette(s.palette, read.style, read.steps),
    read.style,
    undefined,
    effect
  );
}

/** A look a save kept, on its palette's card: its address plays it, and `look` says it. */
export const keptOn = (
  c: Pick<ToolContext, "origin">,
  seed: string,
  look: string | null | undefined
) => (look ? { url: `${c.origin}/${seed}?${look}`, look } : {});

/** Rows a list read, as its cards: each in the view it is kept in and any look it keeps, under its title on Grabient. */
export async function cardsOf<
  Row extends { kseed: string; style: string; steps: number; angle: number; look?: string | null }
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
    return [
      card(c.origin, s, titleOf(s, written.get(row.kseed), lookKind(row.look)), {
        ...more(row),
        ...keptOn(c, s.seed, row.look)
      })
    ];
  });
}
