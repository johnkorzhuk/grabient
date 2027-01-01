import { isPagePath } from "@grabient/i18n";
import { isServer } from "@solidjs/web";
import {
  createFileRoute,
  isRedirect,
  notFound,
  redirect,
  useMatch,
  useParams
} from "@tanstack/solid-router";
import { createIsomorphicFn } from "@tanstack/solid-start";
import { createEffect, Errored, Loading, lazy, Match, Show, Switch, untrack } from "solid-js";
import { needed } from "../../app/needed.ts";
import { isCollectionSlug } from "../../features/collections/address.ts";
import { opensEditor } from "../../features/editor/address.ts";
import { booting, endBoot } from "../../features/editor/boot.ts";
import { EditorCorner, editing } from "../../features/editor/EditorCorner.tsx";
import { ListAppearance } from "../../features/list/ListAppearance.tsx";
import { drawnBy, loadReading, readingHead, readingPage } from "../../features/reading/page.tsx";
import { NO_STORE, PAGE, PALETTE_PAGE } from "../../lib/cache.ts";
import { later, pageHeadOf } from "../../lib/head.ts";
import { answerWith, drawnSearch } from "../../lib/route.ts";
import { finishReady } from "../../lib/soft-load.ts";

/* Every one-segment address: a palette's seed, the gradient generator's name, a collection's slug, an old grabient.com
   link, or words that lead to a search. A palette's page is the editor: the server draws its first screen, which the
   browser takes up where it stands, and the static page crawlers and readers without JavaScript read, which a reader
   with JavaScript never sees (features/editor/boot.ts). The generator is the same editor on a gradient to begin with,
   under a name and at an address of its own; its first change is a palette like any other, and one route for both lets
   the page stand through it. A collection is a reading page, which the server alone draws (features/reading/page.tsx),
   and the collections' loader decides its slug: the collection there, the 404 page of a private one, or the palette
   search for its words. An old link the Worker neither maps nor fits (server/seo/legacy-fit.ts) is a 404 to the server;
   the browser fits the ones it can read, and the address becomes the palette's. */
/* a collection loads none of a palette's code: each import stands whole in its lazy, which reads from it what the server
   tells the browser to have before it takes the page up */
type PageCode = typeof import("../../features/editor/page.ts");
let pageCode: Promise<PageCode> | undefined;
/* the browser keeps it: an import asked for again answers in a task of its own, and a frame drawn before that shows the
   palette a reader comes back to at the depth of the one they leave */
const palettes = (): Promise<PageCode> => {
  if (isServer) return import("../../features/editor/page.ts");
  pageCode ??= import("../../features/editor/page.ts").catch((reason: unknown) => {
    pageCode = undefined;
    throw reason;
  });
  return pageCode;
};
const Editor = lazy(() => import("../../features/editor/Editor.tsx"));
const StaticPalette = lazy(() => import("../../features/editor/StaticPalette.tsx"), {
  export: "StaticPalette"
});

const live = () => import("../../features/collections/CollectionAt.tsx");
const server = drawnBy(live);
const read = createIsomorphicFn().server(server.load).client(loadReading(live));
const head = createIsomorphicFn().server(server.head).client(readingHead);
const page = createIsomorphicFn().server(server.draw).client(readingPage(live));

/** An old grabient.com seed the browser can read: `_` and 36 characters, or 44 with its globals. */
const OLD_SEED = /^_[A-Za-z0-9_-]{36}(?:[A-Za-z0-9_-]{8})?$/;

export const Route = createFileRoute("/$id/")({
  // a name with an extension is a file, and no file is here
  beforeLoad: ({ params }) => {
    if (!isPagePath(`/${params.id}`)) throw notFound();
  },
  ssr: ({ params }) => {
    if (params.status !== "success") return true;
    return !OLD_SEED.test(params.value.id);
  },
  /* The view rides the address: a page is read again as it changes, from the address alone, never as the selection
     opens or a lock turns. */
  loaderDeps: ({ search }) => ({ search: drawnSearch(search as Record<string, unknown>) }),
  loader: async ({ context, params, deps, location, preload }) => {
    /* A navigation in the browser keeps the page it leaves until the editor can draw, so nothing is drawn between the
       two: its code is asked for at once, with what its first screen's parts and picture are drawn with. Where that does
       not come the page loads whole, or with no connection says so itself, where it renders. */
    const seed = opensEditor(params.id);
    const code =
      isServer || !seed
        ? null
        : needed(
            () =>
              Promise.all([
                Editor.preload(),
                palettes().then(({ loadParts }) => loadParts(location.searchStr))
              ]),
            location.publicHref
          ).catch((reason: unknown) => (isRedirect(reason) ? reason : null));
    if (seed) {
      const { askFacts, paletteData } = await needed(palettes, location.publicHref);
      const palette = (await paletteData(params.id, deps.search))!;
      /* a palette nothing asked about before the press is asked about now, after the read that waits only for an
         answer asked for before it, and is named by its colors until the answer lands */
      if (code) askFacts(palette.page.seed, location.state);
      /* and a soft picture's blur, on the server too, which draws the first screen with it (lib/picture.ts) */
      const [whole] = await Promise.all([code, finishReady(palette.page.view)]);
      if (isRedirect(whole)) throw whole;
      const { seed, view } = palette.page;
      /* the frame's bar carries the palette from the server's render on, before an editor is open */
      const paint = [{ seed, style: view.style, steps: view.steps, angle: view.angle }];
      return { palette, collection: null, paint };
    }
    if (isCollectionSlug(params.id)) {
      const collection = await read({ client: context.queryClient, params, location, preload });
      /* what the collection's loader hands the frame stands where the frame reads it */
      return { ...collection, palette: null, collection: true };
    }
    if (!isServer && OLD_SEED.test(params.id)) {
      const [{ importedPath }, { searchReader }] = await needed(
        () => Promise.all([import("@grabient/engine/legacy-import.ts"), palettes()]),
        location.publicHref
      );
      const fitted = importedPath(params.id, searchReader(deps.search));
      if (fitted) throw redirect({ href: fitted, replace: true });
    }
    throw notFound();
  },
  headers: ({ loaderData }) => {
    /* the server reads a palette's facts with its page, and has none only where the read failed: no cache keeps that.
       A palette nobody published tells an index to leave its page out, and stops saying so once somebody likes or
       collects it: its page is kept five minutes, as a list's is, so a palette new to the gallery is not held out of
       an index for the day its page would have been kept */
    const facts = loaderData?.palette?.facts;
    if (loaderData?.palette) return facts ? (facts.unpublished ? PAGE : PALETTE_PAGE) : NO_STORE;
    return loaderData?.collection && !loaderData.status ? PAGE : NO_STORE;
  },
  head: async ({ match, params, loaderData }) => {
    const palette = loaderData?.palette;
    if (palette) return later(async () => (await palettes()).paletteHead(palette))(null);
    if (loaderData?.collection)
      return head({ params, search: match.search as Record<string, unknown> }, loaderData);
    return pageHeadOf({ kind: "legacy", path: `/${params.id}` })(null);
  },
  staticData: {
    frame: "app",
    corner: Corner,
    /* a palette's page pins its stops along the foot of the screen, from the boot's first screen on, and a
       collection's nothing: read as the frame draws */
    get strip() {
      return editing() || booting();
    }
  },
  /* Only the server's answer for an old link, which the browser fits alone, shows this: a navigation in the browser
     keeps the page it leaves until the next has loaded, as the lists do. */
  pendingComponent: Unfitted,
  pendingMs: Number.POSITIVE_INFINITY,
  pendingMinMs: 0,
  component: Address
});

/** The header's corner: the editor's own on a palette's page, the lists' appearance on a collection's. */
function Corner() {
  const params = useParams({ strict: false });
  const page = useMatch({
    from: Route.id,
    shouldThrow: false,
    select: match => match.loaderData?.palette?.page
  });
  return (
    <Show when={isCollectionSlug(params().id ?? "")} fallback={<EditorCorner page={page()} />}>
      <ListAppearance />
    </Show>
  );
}

/* An old link has nothing to show until the browser has fitted it, and is a 404 to whoever cannot. */
function Unfitted() {
  answerWith(404);
  return null;
}

function Address() {
  const data = Route.useLoaderData();
  /* An edit is a palette of its own, whose address and head this code reads and words, and the static page stands in
     for an editor that stops: both are had at rest, so a reader whose connection has gone, or whose build a deploy has
     replaced, goes on. */
  createEffect(
    () => !!data().palette,
    palette => {
      if (palette) void Promise.all([palettes(), StaticPalette.preload()]).catch(() => {});
    }
  );
  return (
    <Switch>
      <Match when={data().palette}>
        {palette => {
          /* what the page opened with, read before the editor's code is in: the data may be read again by then */
          const first = untrack(palette);
          /* an editor whose code or parts do not come, or that throws as it mounts, leaves the static page, whole (the
             document's onError reports what a boundary takes, client.tsx) */
          return (
            <Errored
              fallback={() => {
                endBoot();
                return <StaticPalette data={palette()} />;
              }}
            >
              <Loading>
                <Editor data={palette()} first={first} />
              </Loading>
            </Errored>
          );
        }}
      </Match>
      <Match when={data().collection}>{page()}</Match>
    </Switch>
  );
}
