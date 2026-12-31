import { createFileRoute } from "@tanstack/solid-router";
import { createIsomorphicFn } from "@tanstack/solid-start";
import { ListAppearance } from "../features/list/ListAppearance.tsx";
import {
  drawnBy,
  loadReading,
  placeSearch,
  readingHead,
  readingPage
} from "../features/reading/page.tsx";
import { edgeFor } from "../lib/cache.ts";

const live = () => import("../features/gallery/HomeRoute.tsx");
const server = drawnBy(live);
const read = createIsomorphicFn().server(server.load).client(loadReading(live));
const head = createIsomorphicFn().server(server.head).client(readingHead);
const page = createIsomorphicFn().server(server.draw).client(readingPage(live));

/* The home, the Hot feed: `?q=` searches it, `?page=` starts its collections at a later page. */
export const Route = createFileRoute("/")({
  validateSearch: (search: Record<string, unknown>) => search,
  loaderDeps: ({ search }) => placeSearch(search),
  loader: ({ context, params, location }) =>
    read({ client: context.queryClient, params, location }),
  staleTime: Number.POSITIVE_INFINITY,
  headers: ({ loaderData }) => edgeFor(loaderData?.edge ?? 0),
  head: ({ match, params, loaderData }) =>
    head({ params, search: match.search as Record<string, unknown> }, loaderData),
  staticData: { corner: ListAppearance },
  component: () => page()
});
