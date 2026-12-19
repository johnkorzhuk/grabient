import { localHref } from "@grabient/i18n";
import { framePath } from "../../lib/orders.ts";
import type { ListView } from "../list/appearance.ts";
import { DEFAULT_LIMIT, LIST_PATHS, listSearch } from "./address.ts";
import { readerOrder } from "./order.ts";

/** Where a palette's Similar palettes leads, from a card or the editor: the palettes list searched by the palette,
    its seed, drawn in the view the reader set for every palette (the list's or the collection's the card stands in;
    from the editor the one the tab remembers) and never in the palette's own, a list's cards at its page size, in
    the reader's own order (Saved reads Popular) and Rising in the frame they read it in last, in their language. */
export function similarHref(seed: string, view: ListView & { limit?: number }): string {
  const { order, frame } = readerOrder();
  const list = order === "rising" ? framePath(LIST_PATHS.rising, frame) : LIST_PATHS.popular;
  return localHref(
    list + listSearch({ limit: DEFAULT_LIMIT, ...view, words: seed, page: 1, selection: false })
  );
}
