import { localHref } from "@grabient/i18n";
import { getRouteApi, notFound, redirect } from "@tanstack/solid-router";
import { createMemo, untrack } from "solid-js";
import type { Head } from "../../lib/head.ts";
import { DEFAULT_FRAME } from "../../lib/orders.ts";
import { pageHead } from "../../lib/page-meta.ts";
import { answerWith, drawnSearch, searchOf } from "../../lib/route.ts";
import type { Address, At, Read } from "../reading/page.tsx";
import { galleryPlace } from "./address.ts";
import { readTags } from "./Find.tsx";
import { type Loaded, loadPalettes } from "./load.ts";
import { Palettes } from "./Palettes.tsx";
import { framesQuery } from "./queries.ts";
import { readPage } from "./sources.ts";
import { metaPage } from "./titles.ts";
import { pagesUnder, readWith } from "./under.ts";

/* The palette lists drawn from their own components: what the server sends, and what the browser wakes. */

type Place = Extract<NonNullable<ReturnType<typeof galleryPlace>>, { kind: "list" }>;
/** The public list an address names; none for an order or a frame the lists do not have. */
function place(
  params: { order?: string; frame?: string },
  search: Record<string, unknown>
): Place | null {
  const path = ["/palettes", params.order, params.frame].filter(Boolean).join("/");
  const at = galleryPlace(path, searchOf(search));
  return at?.kind === "list" ? at : null;
}
const route = getRouteApi("/palettes/{-$order}/{-$frame}");

export async function load({ client, params, location, deep }: At): Promise<Loaded> {
  const search = location.search as Record<string, unknown>;
  const at = place(params, drawnSearch(search));
  if (!at) throw notFound();
  if (at.frame !== DEFAULT_FRAME) {
    const offered = await client.ensureQueryData(framesQuery());
    // a redirect's address is written as it is given, so it names the reader's language itself
    if (!offered.includes(at.frame))
      throw redirect({ href: localHref(`/palettes/rising${searchOf(search)}`), statusCode: 302 });
  }
  const source = { kind: "list", sort: at.order, frame: at.frame, params: at.params } as const;
  const [loaded, under] = await Promise.all([
    loadPalettes(client, at),
    Promise.all(pagesUnder(at.params.page, deep).map(n => readPage(client, source, n))),
    deep === undefined ? null : readTags(client, at.params.words, false)
  ]);
  return readWith(loaded, under);
}

export function head({ params, search }: Address, data: Read | undefined): Head {
  const at = place(params, search);
  return at
    ? pageHead(metaPage(at, { palettes: data?.palettes, robots: data?.robots }))
    : { meta: [], links: [] };
}

export function Page() {
  const search = route.useSearch();
  const params = route.useParams();
  answerWith((untrack(route.useLoaderData()) as Loaded | undefined)?.status);
  /* read once an address: the page and every card on it read the place, which a prop would read the address for. The page
     keeps the list it shows while it leaves, once its route's match is gone */
  const at = createMemo<Place | null>(
    kept => (params() && place(params(), search() as Record<string, unknown>)) || kept || null
  );
  return <Palettes place={at()!} />;
}
