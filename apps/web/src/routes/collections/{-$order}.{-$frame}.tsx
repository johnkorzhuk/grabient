import { createFileRoute, notFound, redirect } from "@tanstack/solid-router";
import { createIsomorphicFn } from "@tanstack/solid-start";
import { ListAppearance } from "../../features/list/ListAppearance.tsx";
import {
  drawnBy,
  loadReading,
  placeSearch,
  readingHead,
  readingPage
} from "../../features/reading/page.tsx";
import { FRESH, NO_STORE, PAGE } from "../../lib/cache.ts";
import { DEFAULT_FRAME, isFrame } from "../../lib/orders.ts";

const live = () => import("../../features/collections/ListAt.tsx");
const server = drawnBy(live);
const read = createIsomorphicFn().server(server.load).client(loadReading(live));
const head = createIsomorphicFn().server(server.head).client(readingHead);
const page = createIsomorphicFn().server(server.draw).client(readingPage(live));

/* The public collections lists, one page that stays as the reader moves between them: Popular (/collections), the
   most saved first, and Rising (/collections/rising) in the week's frame at its own address or a longer one after it.
   Each is searched with `?q=`. A frame an admin turned off leads to the week's. */
export const Route = createFileRoute("/collections/{-$order}/{-$frame}")({
  validateSearch: (search: Record<string, unknown>) => search,
  beforeLoad: ({ params: { order, frame }, search }) => {
    if (
      order === undefined ? frame : order !== "rising" || !(frame === undefined || isFrame(frame))
    )
      throw notFound();
    if (frame === DEFAULT_FRAME) {
      throw redirect({
        to: "/collections/{-$order}/{-$frame}",
        params: { order: "rising", frame: undefined },
        search,
        statusCode: 301
      });
    }
  },
  loaderDeps: ({ search }) => placeSearch(search),
  loader: ({ context, params, location }) =>
    read({ client: context.queryClient, params, location }),
  staleTime: Number.POSITIVE_INFINITY,
  /* kept at the edge as long as the list's data stays fresh in the browser (features/collections/queries.ts), Rising's
     a minute, so the page and the browser's copy go stale together and nothing is redrawn after the page loads */
  headers: ({ params, loaderData }) =>
    loaderData?.status || loaderData?.unkept ? NO_STORE : params.order ? FRESH : PAGE,
  head: ({ match, params, loaderData }) =>
    head({ params, search: match.search as Record<string, unknown> }, loaderData),
  staticData: { corner: ListAppearance },
  component: () => page()
});
