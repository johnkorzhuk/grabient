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
import { edgeFor } from "../../lib/cache.ts";

const live = () => import("../../features/gallery/PalettesRoute.tsx");
const server = drawnBy(live);
const read = createIsomorphicFn().server(server.load).client(loadReading(live));
const head = createIsomorphicFn().server(server.head).client(readingHead);
const page = createIsomorphicFn().server(server.draw).client(readingPage(live));

/* The public palette lists, one page that stays as the reader moves between them: Popular (/palettes), the most
   liked first, and Rising (/palettes/rising), what gained likes lately, in the week's frame at its own address or
   three months or a year after it. Each is searched with `?q=`. A frame an admin turned off leads to the week's list,
   for now. */
export const Route = createFileRoute("/palettes/{-$order}/{-$frame}")({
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
