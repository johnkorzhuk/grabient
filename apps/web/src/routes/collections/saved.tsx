import { createFileRoute } from "@tanstack/solid-router";
import { needed } from "../../app/needed.ts";
import { ListRoute } from "../../features/collections/ListRoute.tsx";
import { listPlace } from "../../features/collections/params.ts";
import { ListAppearance } from "../../features/list/ListAppearance.tsx";
import { NO_STORE } from "../../lib/cache.ts";
import { later } from "../../lib/head.ts";
import { searchOf } from "../../lib/route.ts";

const lists = () => import("../../features/collections/route.ts");

/* The account's own collections. The server draws the page around them, and the way in for a reader with no session;
   the collections themselves are the browser's to read, from the account's copy or the server. No cache keeps it. */
export const Route = createFileRoute("/collections/saved")({
  validateSearch: (search: Record<string, unknown>) => search,
  loader: async ({ context, location }) =>
    (await needed(lists(), location.publicHref)).loadSaved(context.queryClient),
  headers: () => NO_STORE,
  head: later(async ({ match }: { match: { search: object } }) =>
    (await lists()).listHead(
      listPlace("saved", undefined, searchOf(match.search as Record<string, unknown>)),
      undefined
    )
  ),
  staticData: { corner: ListAppearance },
  component: function SavedCollections() {
    const search = Route.useSearch();
    const loaded = Route.useLoaderData();
    return (
      <ListRoute place={listPlace("saved", undefined, searchOf(search()))} loaded={loaded()} />
    );
  }
});
