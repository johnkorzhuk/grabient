import { notFound, useLoaderData, useLocation, useParams } from "@tanstack/solid-router";
import { createMemo } from "solid-js";
import type { Head } from "../../lib/head.ts";
import { isFrame } from "../../lib/orders.ts";
import { drawnSearch, searchOf } from "../../lib/route.ts";
import { pagesUnder, readWith } from "../gallery/under.ts";
import type { Address, At, Read } from "../reading/page.tsx";
import { ListRoute } from "./ListRoute.tsx";
import { type ListPlace, listKey, listPlace } from "./params.ts";
import { collectionsQuery } from "./queries.ts";
import { type Loaded, listHead, loadList } from "./route.ts";

/* The public collections lists drawn from their own components: what the server sends, and what the browser wakes. */

type Params = { order?: string; frame?: string };
/** The public list an address names: Popular, or Rising in a frame; none for an order or a frame the lists lack. */
function placeOf(params: Params, search: Record<string, unknown>): ListPlace | null {
  const words = searchOf(drawnSearch(search));
  if (params.order === undefined)
    return params.frame === undefined ? listPlace("popular", undefined, words) : null;
  return params.order === "rising" && (params.frame === undefined || isFrame(params.frame))
    ? listPlace("rising", params.frame, words)
    : null;
}

export async function load({ client, params, location, deep }: At): Promise<Loaded> {
  const search = location.search as Record<string, unknown>;
  const at = placeOf(params, search);
  if (!at) throw notFound();
  // a frame turned off leads to the week's with the selection still open
  const [loaded, under] = await Promise.all([
    loadList(client, at, "selection" in search),
    Promise.all(
      pagesUnder(at.page, deep).map(page =>
        client.ensureQueryData(collectionsQuery({ ...listKey(at), page }))
      )
    )
  ]);
  return readWith(loaded, under);
}

export function head({ params, search }: Address, data: Read | undefined): Head {
  const at = placeOf(params, search);
  return at ? listHead(at, data as Loaded | undefined) : { meta: [], links: [] };
}

export function Page() {
  const params = useParams({ strict: false }) as () => Params | undefined;
  const location = useLocation();
  const data = useLoaderData({ strict: false }) as () => Loaded | undefined;
  /* the page keeps the list it shows while it leaves, once its route's match is gone */
  const at = createMemo<ListPlace | null>(kept => {
    const { pathname, search } = location();
    const here = /^\/collections(\/|$)/.test(pathname) && params();
    return (here && placeOf(here, search as Record<string, unknown>)) || kept || null;
  });
  return <ListRoute place={at()!} loaded={data()} />;
}
