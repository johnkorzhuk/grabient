import { isPagePath } from "@grabient/i18n";
import { notFound, useLoaderData, useLocation, useParams } from "@tanstack/solid-router";
import { createMemo } from "solid-js";
import { searchOf } from "../../lib/route.ts";
import type { Address, At, Read } from "../reading/page.tsx";
import { isCollectionSlug, type PaletteOrder } from "./address.ts";
import { CollectionRoute } from "./CollectionRoute.tsx";
import { type CollectionLoaded, collectionHead, loadCollection } from "./route.ts";

/* A collection at a one-segment address, drawn from its own components: what the server sends, and what the browser
   wakes. */

const orderOf = (path: string): PaletteOrder => (path.endsWith("/rising") ? "rising" : "popular");

export function load(at: At): Promise<CollectionLoaded> {
  const { client, params, location, preload } = at;
  const slug = params.id ?? "";
  // a name with an extension is a file, and no file is here; nor is anything that can be no collection's address
  if (!isPagePath(`/${slug}`) || !isCollectionSlug(slug)) throw notFound();
  return loadCollection(client, {
    slug,
    order: orderOf(location.pathname),
    // words that are no collection lead to their search with the selection still open
    searchStr: searchOf(location.search as Record<string, unknown>),
    publicHref: location.publicHref,
    preload,
    wakes: at.deep !== undefined,
    private: at.private
  });
}

/** The head of a collection in an order of its own. */
export const headIn =
  (order: PaletteOrder) =>
  ({ params, search }: Address, data: Read | undefined) =>
    collectionHead({ slug: params.id ?? "", order, search }, data as CollectionLoaded | undefined);
export const head = headIn("popular");

export function Page() {
  const params = useParams({ strict: false }) as () => { id?: string };
  const location = useLocation();
  const data = useLoaderData({ strict: false }) as () => CollectionLoaded | undefined;
  /* the page keeps the collection it shows while it leaves, once its route's match is gone */
  const at = createMemo<{ slug: string; order: PaletteOrder; search: string } | null>(kept => {
    const id = params()?.id;
    return id
      ? {
          slug: id,
          order: orderOf(location().pathname),
          search: searchOf(location().search as Record<string, unknown>)
        }
      : (kept ?? null);
  });
  /* each apart, so the selection's word in the address, or another view, sorts no palettes anew */
  const slug = createMemo(() => at()!.slug);
  const order = createMemo(() => at()!.order);
  const search = createMemo(() => at()!.search);
  return <CollectionRoute slug={slug()} order={order()} search={search()} loaded={data()} />;
}
