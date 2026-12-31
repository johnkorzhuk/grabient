import { StillContext } from "@grabient/ui/still.ts";
import type { QueryClient } from "@tanstack/solid-query";
import {
  isRedirect,
  type ParsedLocation,
  useLoaderData,
  useLocation,
  useRouter
} from "@tanstack/solid-router";
import {
  type Component,
  createEffect,
  createMemo,
  createSignal,
  type Element,
  NoHydration,
  onSettled,
  Show,
  untrack
} from "solid-js";
import { sentFrame } from "../../app/build-watch.ts";
import { offline } from "../../app/connection.ts";
import { takeEarly } from "../../app/early.ts";
import { needed } from "../../app/needed.ts";
import { firstHead, type Head } from "../../lib/head.ts";
import { failed, readSince } from "../../lib/query.ts";
import { askedSearch, searchOf } from "../../lib/route.ts";
import { account } from "../account/session.ts";
import type { CollectionLoaded } from "../collections/route.ts";
import { wakeDeep } from "../gallery/feed.ts";
import type { Loaded } from "../gallery/load.ts";
import { readListView } from "../list/appearance.ts";
import { focusPressed, notePressed } from "./frame.ts";
import { loadStills, loadTakeOver } from "./parts.ts";
import {
  firstReading,
  hasStills,
  keptIn,
  leave,
  paintOf,
  placeOf,
  type Reading,
  readPage,
  stand,
  standsAt,
  Unread
} from "./reading.ts";
import { Still } from "./Still.tsx";

export { placeSearch } from "./reading.ts";

/* A reading page's route: a collection, the home, the palette lists and their searches. The server alone draws it. The
   browser takes the server's page as it came, on the first load and on every move (reading.ts), and gives it the few
   things a reader does there (Still.tsx). The page's own components, the ones the server draws from, load in the
   browser only where the page must be alive: an account's own hearts and presses, an effect that enters the list's view
   or leaves it, a page read with no connection, or a press the still page has no answer of its own for. They then take
   the page's place, drawn from their own reads. A page whose reads fail then is left as it stands: it has everything the
   server gave it. */

/** A page's own components and their reads, loaded once they are needed. */
export interface Live {
  load: (at: At) => Promise<Read>;
  head: (at: Address, data: Read | undefined) => Head;
  Page: Component;
}
/** An address as a head is worded from it. */
export interface Address {
  params: Record<string, string | undefined>;
  search: Record<string, unknown>;
}
/** What a loader reads a page by, on both sides. */
export interface At {
  client: QueryClient;
  params: Record<string, string | undefined>;
  location: ParsedLocation;
  /** how many pages have joined the address's own by the time it wakes: read with it */
  deep?: number;
  /** the page that wakes is the server's of a private collection, which no public read finds */
  private?: boolean;
  /** the router reads the page ahead of a press */
  preload?: boolean;
}
/** What a loader leaves its page: on the server what the page's own loader says, for the head and the answer, and in the
    browser the page's document, or the live page. */
export interface Read extends Partial<Omit<Loaded, "palettes">>, CollectionLoaded {
  reading?: Reading;
  live?: Live;
}
/** Draws a page's own components in its place, at the page's own address, once they have what they read and `ready` is
    done, unless the reader has left it by then: whether they stand. One whose reads fail, or whose code does not come,
    is left as it stands and says why. */
export type Wake = (at: ParsedLocation, ready?: () => Promise<void>) => Promise<boolean>;

/** The server's side of a reading page: its loader, which brings the page's components with its reads, and the page drawn
    whole and left as it is, its cards as plain markup (ui/still.ts). What the loader reads stays there: the document says
    it once, as the page, and the live page reads what it needs as it wakes. */
export function drawnBy(live: () => Promise<Live>) {
  let page: Live;
  return {
    load: async (at: At): Promise<Read> => {
      page = await live();
      at.client.setDefaultOptions({
        ...at.client.getDefaultOptions(),
        dehydrate: { shouldDehydrateQuery: () => false }
      });
      return page.load(at);
    },
    head: (at: Address, data: Read | undefined): Head => page.head(at, data),
    draw: () => {
      const { Page } = page;
      return (
        <NoHydration>
          <StillContext value={true}>
            <Page />
          </StillContext>
        </NoHydration>
      );
    }
  };
}

/* the entry of the history an address is asked for by: none for one read ahead of a press */
const entryOf = (location: ParsedLocation): string =>
  (location.state as { __TSR_key?: string }).__TSR_key ?? "";

/* what a page of components returned to needs to stand as it will be drawn (takeover.ts) */
const readyAgain = (location: ParsedLocation): Promise<void> =>
  loadTakeOver()
    .then(part => part.readyAgain(entryOf(location), location.search as Record<string, unknown>))
    .catch(() => {});

/* The picture a search was made from stands beside it in this tab (search/picture.ts), which only the live page shows. */
const pictured = (search: Record<string, unknown>): boolean => {
  const q = String(search.q ?? "");
  if (!q) return false;
  try {
    return JSON.parse(sessionStorage.getItem("grabient-picture") ?? "null")?.asks === q;
  } catch {
    return false;
  }
};
/** Whether a page has to be alive from the start: its own words say so (a search only an account reads whole, a read
    that failed), or this tab holds what it shows. */
const asksLife = (page: Reading, search: Record<string, unknown>): boolean =>
  page.host.querySelector("main[data-wake]") !== null || pictured(search);

/* The app's frame stands where the server just refused to draw this page (server/ceiling.ts), and would refuse its
   document again: the browser draws it from its data, as the frame is sent for. A page has stood here by the next. */
let stood = false;
const refused = (): boolean => !stood && !!sentFrame();

/** The browser's side of a loader: the page's own document, or the live page where it has to be alive. */
export const loadReading =
  (live: () => Promise<Live>) =>
  async (at: At): Promise<Read> => {
    const { location } = at;
    const asked = location.search as Record<string, unknown>;
    let since = 0;
    if ((!account() || offline()) && !pictured(asked) && !refused()) {
      const now = Date.now();
      try {
        const [path = "", search = ""] = location.publicHref.split(/(?=\?)/);
        // in the address's own order: the Worker leads a browser from any other order to it
        const query = searchOf(askedSearch(Object.fromEntries(new URLSearchParams(search))));
        const view = readListView(asked);
        const reading = await readPage({
          place: placeOf(location),
          address: path + query,
          view,
          entry: entryOf(location),
          offline: offline()
        });
        if (!asksLife(reading, asked)) {
          /* the code that puts the effects' stills on the page, which its document's head had, comes with the page. One
             that does not come leaves them to be asked for again as the page stands (Still.tsx) */
          if (!reading.live && hasStills(reading.host)) await loadStills().catch(() => {});
          if (reading.live) await readyAgain(location);
          return {
            reading,
            paint: paintOf(reading.host, view),
            languages: reading.languages
          };
        }
      } catch (reason) {
        if (isRedirect(reason)) throw reason;
        since = now;
      }
    }
    const page = await needed(live(), location.publicHref);
    const load = () => page.load(at);
    const read = await (since ? readSince(since, load) : load());
    await readyAgain(location);
    return { ...read, live: page };
  };

/** A reading page's head in the browser: its document's own. */
export const readingHead = (at: Address, data: Read | undefined): Head =>
  data?.live ? data.live.head(at, data) : (data?.reading?.head ?? firstHead());

/** The browser's side of a page's component. Its type is said: read off its body, it would wait on the router's, which waits
    on every route's. */
export const readingPage: (live: () => Promise<Live>) => () => Element = live => () => {
  const data = useLoaderData({ strict: false }) as () => Read | undefined;
  const location = useLocation();
  const router = useRouter();
  const at = () => [placeOf(location()), entryOf(location())] as const;
  const first = firstReading(...untrack(at));
  stood = true;
  /* The page the entry has of its own, as it was left, else the one its loader read, which may be one read ahead of a
   press the reader never made. It stays while its address changes in place, and until the next one's page has come */
  const shown = createMemo((was?: { by: Read; page: Reading | null }) => {
    const by = data();
    const [place, entry] = at();
    if (!by) return was;
    const came = was?.by !== by;
    const own = !by.live && (came || standsAt(place)) ? keptIn(place, entry) : null;
    if (own) return { by, page: own };
    return came ? { by, page: by.reading ?? null } : was;
  });
  const reading = createMemo(() => shown()?.page ?? null);
  createEffect(
    () => [reading(), ...at()] as const,
    ([page, place, entry]) => {
      if (!page) return;
      stand(page, place, entry);
      return () => leave(page);
    }
  );
  /* the page woken, while it is the one on screen */
  const [woken, setWoken] = createSignal<{ of: Reading | null; page: Live } | null>(null);
  const alive = createMemo((): Live | null => {
    const awake = woken();
    const here = reading();
    return data()?.live ?? (awake && awake.of === here ? awake.page : (here?.live ?? null));
  });
  /* a wake for each page: one that comes to stand while the page before it is still waking has its own */
  const waking = new Map<Reading | null, Promise<boolean>>();
  const wake: Wake = (asked, ready) => {
    const of = untrack(reading);
    const under = waking.get(of);
    if (under) return under;
    const { queryClient: client } = router.options.context;
    // the page's own: the reader may have pressed for the next one by the time its code has come
    const params = untrack(() => router.state.matches.at(-1)!.params) as At["params"];
    const done = (async () => {
      const page = await live();
      const deep = Number(of?.host.dataset.deep ?? 0);
      // what stands in for a read that has not come, or did not, is read now
      client.removeQueries({
        type: "inactive",
        predicate: ({ state }) =>
          failed(state.data) || !!(state.data as { provisional?: boolean } | undefined)?.provisional
      });
      const read = await page.load({
        client,
        params,
        location: asked,
        deep,
        private: !!of?.host.querySelector('main[data-wake="private"]')
      });
      if (read.unread !== undefined) throw new Unread(read.unread);
      await ready?.();
      // the page's own components read the address, which is the next page's once the reader has pressed for one
      if (untrack(reading) !== of || (of && !standsAt(untrack(at)[0]))) return false;
      wakeDeep(deep);
      // a page returned to is alive at once, at the depth it was left
      if (of) of.live = page;
      setWoken({ of, page });
      return true;
    })().finally(() => waking.delete(of));
    waking.set(of, done);
    return done;
  };
  /* the focus follows a row's press between a live page and a still one, once the page it leads to has drawn */
  createEffect(
    () => !!alive(),
    live => {
      if (!live) return;
      requestAnimationFrame(() => focusPressed(document));
      const press = (e: Event) => notePressed(e.target as globalThis.Element);
      document.addEventListener("click", press, true);
      return () => document.removeEventListener("click", press, true);
    }
  );
  onSettled(() => {
    const page = untrack(reading);
    const asked = untrack(location);
    if (page && !page.live && asksLife(page, asked.search as Record<string, unknown>))
      void wake(asked).catch(() => {});
  });
  return (
    <>
      {alive() ? undefined : reading()?.host}
      <Show when={alive()} keyed>
        {page => <page.Page />}
      </Show>
      <Show when={!alive() && reading()} keyed>
        {page => (
          <Still
            reading={page}
            wake={wake}
            ahead={() => void live().catch(() => {})}
            early={() => (page === first ? takeEarly() : null)}
          />
        )}
      </Show>
    </>
  );
};
