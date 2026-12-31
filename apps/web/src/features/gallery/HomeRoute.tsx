import { getRouteApi } from "@tanstack/solid-router";
import { createMemo, untrack } from "solid-js";
import { pageHead } from "../../lib/page-meta.ts";
import { answerWith, drawnSearch, searchOf } from "../../lib/route.ts";
import type { Address, At, Read } from "../reading/page.tsx";
import { galleryPlace } from "./address.ts";
import { readTags } from "./Find.tsx";
import { Home } from "./Home.tsx";
import { type Loaded, loadHome } from "./load.ts";
import { homeCollectionsQuery } from "./queries.ts";
import { metaPage } from "./titles.ts";
import { pagesUnder, readWith } from "./under.ts";

/* The home drawn from its own components: what the server sends, and what the browser wakes. */

type Place = Extract<NonNullable<ReturnType<typeof galleryPlace>>, { kind: "home" }>;
const place = (search: Record<string, unknown>) =>
  galleryPlace("/", searchOf(drawnSearch(search))) as Place;
const route = getRouteApi("/");

export async function load({ client, location, deep }: At): Promise<Loaded> {
  const { params } = place(location.search as Record<string, unknown>);
  const [loaded, under] = await Promise.all([
    loadHome(client, params),
    Promise.all(
      pagesUnder(params.page, deep).map(n =>
        client.ensureQueryData(homeCollectionsQuery(params.words, n))
      )
    ),
    deep === undefined ? null : readTags(client, params.words, true)
  ]);
  return readWith(loaded, under);
}

export const head = ({ search }: Address, data: Read | undefined) =>
  pageHead(metaPage(place(search), { palettes: data?.palettes, robots: data?.robots }));

export function Page() {
  const search = route.useSearch();
  answerWith((untrack(route.useLoaderData()) as Loaded | undefined)?.status);
  /* read once an address: the page and every card on it read its params, which a prop would read the address for */
  const at = createMemo(() => place(search() as Record<string, unknown>));
  return <Home params={at().params} />;
}
