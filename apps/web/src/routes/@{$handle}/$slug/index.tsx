import { createFileRoute, notFound } from "@tanstack/solid-router";
import { needed } from "../../../app/needed.ts";
import { isCollectionSlug } from "../../../features/collections/address.ts";
import { CollectionRoute } from "../../../features/collections/CollectionRoute.tsx";
import type { CollectionLoaded } from "../../../features/collections/route.ts";
import { ListAppearance } from "../../../features/list/ListAppearance.tsx";
import { NO_STORE, PAGE } from "../../../lib/cache.ts";
import { later } from "../../../lib/head.ts";
import { drawnSearch, searchOf } from "../../../lib/route.ts";

const collections = () => import("../../../features/collections/route.ts");

const slugOf = (params: { handle: string; slug: string }) => `@${params.handle}/${params.slug}`;

/* An account's collection: always a collection page, never a search, 404 when nothing is there. */
export const Route = createFileRoute("/@{$handle}/$slug/")({
  beforeLoad: ({ params }) => {
    if (!isCollectionSlug(slugOf(params))) throw notFound();
  },
  loaderDeps: ({ search }) => ({ search: drawnSearch(search as Record<string, unknown>) }),
  loader: async ({ context, params, deps, location }) =>
    (await needed(collections(), location.publicHref)).loadCollection(context.queryClient, {
      slug: slugOf(params),
      order: "popular",
      searchStr: searchOf(deps.search),
      publicHref: location.publicHref
    }),
  headers: ({ loaderData }) => (loaderData && !loaderData.status ? PAGE : NO_STORE),
  head: later(
    async (at: {
      match: { search: object };
      params: { handle: string; slug: string };
      loaderData?: CollectionLoaded;
    }) =>
      (await collections()).collectionHead(
        {
          slug: slugOf(at.params),
          order: "popular",
          search: at.match.search as Record<string, unknown>
        },
        at.loaderData
      )
  ),
  staticData: { corner: ListAppearance },
  component: function Collection() {
    const params = Route.useParams();
    const search = Route.useSearch();
    const loaded = Route.useLoaderData();
    return (
      <CollectionRoute
        slug={slugOf(params())}
        order="popular"
        search={searchOf(search())}
        loaded={loaded()}
      />
    );
  }
});
