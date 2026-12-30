import { createFileRoute } from "@tanstack/solid-router";
import { createIsomorphicFn } from "@tanstack/solid-start";
import { ListAppearance } from "../../features/list/ListAppearance.tsx";
import {
  drawnBy,
  loadReading,
  placeSearch,
  readingHead,
  readingPage
} from "../../features/reading/page.tsx";
import { NO_STORE, PAGE } from "../../lib/cache.ts";

const live = async () => {
  const at = await import("../../features/collections/CollectionAt.tsx");
  return { ...at, head: at.headIn("rising") };
};
const server = drawnBy(live);
const read = createIsomorphicFn().server(server.load).client(loadReading(live));
const head = createIsomorphicFn().server(server.head).client(readingHead);
const page = createIsomorphicFn().server(server.draw).client(readingPage(live));

/* A collection with its rising palettes first, or words that lead to Rising's search. */
export const Route = createFileRoute("/$id/rising")({
  loaderDeps: ({ search }) => placeSearch(search),
  loader: ({ context, params, location, preload }) =>
    read({ client: context.queryClient, params, location, preload }),
  staleTime: Number.POSITIVE_INFINITY,
  headers: ({ loaderData }) => (loaderData && !loaderData.status ? PAGE : NO_STORE),
  head: ({ match, params, loaderData }) =>
    head({ params, search: match.search as Record<string, unknown> }, loaderData),
  staticData: { corner: ListAppearance },
  component: () => page()
});
