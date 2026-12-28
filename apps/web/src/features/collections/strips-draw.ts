import { decodePalette } from "@grabient/engine/codec.ts";
import { luminance } from "@grabient/engine/contrast.ts";
import { type ColorKind, colorCode } from "@grabient/engine/css.ts";
import { effectView } from "@grabient/engine/effect.ts";
import { type ColorKin, type KinKind, kinView } from "@grabient/engine/kin.ts";
import { listedColors } from "@grabient/engine/listed.ts";
import { DEFAULT_LOCALE, locale, t } from "@grabient/i18n";
import { relTo } from "../../lib/page-meta.ts";
import { nameOf, paletteHref } from "../gallery/drawing.ts";
import { cardPlays, drawnIn, type ListView, lookEffect, lookFinish } from "../list/appearance.ts";
import { inputOf, keyOf } from "./client.ts";
import type { CollectionDocument, CollectionItem } from "./types.ts";

/* Palettes as strips of their colors, a bar a color with its code on it, as a paint maker's cards show a color's
   steps. Written as one string of markup, by the server and by the browser alike: hundreds of bars are one node to
   hydrate, and the page's words where nothing runs. */

/** One palette as its strip shows it. */
export interface Strip {
  /** what its card calls it */
  name: string;
  /** its page, in the view and the look its card shows it in */
  href: string;
  rel?: string;
  /** its colors, as its picture shows them (engine/listed.ts) */
  hexes: readonly string[];
}

/** The ink that reads better on a color, as the editor's strip chooses it: white, where it has more contrast. */
const dark = (hex: string) => luminance(hex) < 0.179;
const escaped = (text: string) => text.replace(/[&<>"]/g, c => `&#${c.charCodeAt(0)};`);
/** The strips as markup, their codes in a spelling, each press named by `named` (strips.ts), in the page's `styles`. The
    first bar holds the list's one Tab stop. */
export function stripsHtml(
  strips: readonly Strip[],
  kind: ColorKind,
  named: (code: string) => string,
  styles: Readonly<Record<string, string>>
): string {
  const bar = (hex: string, first: boolean) => {
    const code = colorCode(kind, hex);
    return `<button type="button" class="${styles.bar}" tabindex="${first ? 0 : -1}"${dark(hex) ? " data-dark" : ""} style="--c:${hex}" aria-label="${escaped(named(code))}"><span>${code}</span></button>`;
  };
  return strips
    .map(
      ({ name, href, rel, hexes }, i) =>
        `<li class="${styles.strip}"${kind === "oklch" ? " data-long" : ""}><a class="${styles.name}" href="${escaped(href)}"${rel ? ` rel="${rel}"` : ""}>${escaped(name)}</a><span class="${styles.bars}">${hexes.map((hex, j) => bar(hex, !i && !j)).join("")}</span></li>`
    )
    .join("");
}

const barsOf = (within?: Element | null) => [
  ...(within?.querySelectorAll<HTMLElement>("button") ?? [])
];
/** A list drawn anew, the keyboard's place in it kept: on the same palette's bar where the palette stands, else on the
    list's first. */
export function drawStrips(list: HTMLElement, html: string): void {
  const held = document.activeElement;
  const strip = list.contains(held) ? held!.closest("li") : null;
  const href = strip?.querySelector("a")?.getAttribute("href");
  const at = barsOf(strip).indexOf(held as HTMLElement);
  list.innerHTML = html;
  if (!strip) return;
  const link = [...list.querySelectorAll("a")].find(a => a.getAttribute("href") === href);
  const bars = barsOf(link?.closest("li"));
  (at < 0 ? link : (bars[Math.min(at, bars.length - 1)] ?? barsOf(list)[0]))?.focus({
    preventScroll: true
  });
}

/** The names of a color's kin, in the reader's language. */
const KIN: Record<KinKind, () => string> = {
  shades: () => t("Shades"),
  complementary: () => t("Complementary"),
  analogous: () => t("Analogous"),
  triadic: () => t("Triadic"),
  split: () => t("Split complementary")
};

/** A color's kin as strips, each linked to its palette's page as those colors alone (engine/kin.ts). */
export const kinStrips = (related: readonly ColorKin[], view: ListView): Strip[] =>
  related.map(({ kind, colors, seed }) => {
    const href = paletteHref({ seed, ...kinView(colors.length) }, view.size);
    return { name: KIN[kind](), href, rel: relTo(href), hexes: colors };
  });

/** A collection's palettes as strips. Each is its card in words: linked where the card's Edit leads (the palette in the
    page's view over the one the collection saved it in, playing the look the collection keeps it in while the page
    draws every palette as saved), named as the card is, by the collection's own title, else, on the English page, the
    title written for it (`written`), else what its colors call it, and listed by the colors the card shows. */
export function paletteStrips(
  items: readonly CollectionItem[],
  read: CollectionDocument | null | undefined,
  view: ListView
): Strip[] {
  /* the titles as the collection's public read brought them, in English: an admin's and an owner's page is drawn from
     another read, which brings none, and its strips are named as every reader's are */
  const written = new Map(
    locale() === DEFAULT_LOCALE ? read?.items.map(item => [keyOf(item), item.written]) : []
  );
  return items.map(item => {
    const shown = drawnIn(inputOf(item), view, null, lookFinish(item.look));
    const plays = cardPlays(
      view,
      null,
      item.kseed,
      item.look ? lookEffect(item.kseed, item.look) : null
    );
    const P = decodePalette(item.kseed);
    /* playing an effect, it is read as the effect's page reads it: the colors the effect is drawn from */
    const as = plays && P ? { ...shown, ...effectView(P) } : shown;
    const href = paletteHref(shown, view.size, plays, true);
    return {
      name: item.title ?? item.written ?? written.get(keyOf(item)) ?? nameOf(as),
      href,
      rel: relTo(href),
      hexes: P ? listedColors(P, as) : []
    };
  });
}
