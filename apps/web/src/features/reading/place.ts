import { splitLocale } from "@grabient/i18n";
import type { AnyRouter } from "@tanstack/solid-router";
import { collectionHref } from "../collections/address.ts";
import type { UseAt, UsePlace } from "../palette-use/use.ts";
import type { SearchPage } from "../search/bodies.ts";
import { searchedHere } from "../search/count.ts";

/* Where a card stands, for counting what a reader opens and takes: read off the address and the page's markup. */

/** The kind of page an address is, with the words it searches and its collection. */
export function pageAt(router: AnyRouter): UsePlace & { slug?: string } {
  const { pathname, search } = router.state.location;
  const words = String((search as { q?: unknown }).q ?? "").trim();
  const asked = (page: SearchPage) =>
    words ? { words, searched: searchedHere(words, page) } : { searched: false };
  if (pathname === "/") return { surface: "home", ...asked("home") };
  if (/^\/palettes(\/|$)/.test(pathname))
    return { surface: words ? "search" : "list", ...asked("palettes") };
  if (/^\/collections(\/|$)/.test(pathname))
    return { surface: "collections", ...asked("collections") };
  return { surface: "collection", slug: pathname.slice(1).replace(/\/rising$/, "") };
}

/** The page whose field searches: what a search counts for, and what its field offers. */
export const searchPageAt = (router: AnyRouter): SearchPage => {
  const { surface } = pageAt(router);
  return surface === "home" || surface === "collections" ? surface : "palettes";
};
/** Where a collection opens from this page: one opened from Rising opens with its palettes rising first. */
export const openFrom = (router: AnyRouter, slug: string): string =>
  collectionHref(
    slug,
    /\/rising(\/|$)/.test(router.state.location.pathname) ? "rising" : "popular"
  );

export interface Place {
  place: UsePlace;
  at: UseAt;
}
/** A card's place: its page, its row, and the public collection it stands under. */
export function placeIn(router: AnyRouter, card: HTMLElement): Place {
  const { slug, ...place } = pageAt(router);
  const group = card.closest("section")?.querySelector("h2 a[href]")?.getAttribute("href");
  const under = group
    ? splitLocale(new URL(group, "https://grabient.invalid").pathname)
        .path.slice(1)
        .replace(/\/rising$/, "")
    : slug;
  const row = card.closest('[data-grid=""]') ?? card.parentElement?.parentElement;
  const position = [...(row?.querySelectorAll("article") ?? [])].indexOf(card);
  return { place, at: { ...(under ? { collection: under } : {}), position } };
}
