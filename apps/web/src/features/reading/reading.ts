import { type ParsedLocation, redirect } from "@tanstack/solid-router";
import { isHydrating } from "solid-js";
import { otherBuild } from "../../app/build-watch.ts";
import { firstHead, type Head, headOf } from "../../lib/head.ts";
import { type Drawn, readOwn } from "../../lib/palette.ts";
import { READ_TIMEOUT, refusal } from "../../lib/query.ts";
import { drawnSearch, searchOf } from "../../lib/route.ts";
import {
  drawnIn,
  type ListView,
  listViewOf,
  lookFinish,
  VIEW_PARAMS,
  viewParams
} from "../list/appearance.ts";
import type { Rest } from "./line.ts";
import type { Live } from "./page.tsx";

/* A reading page in the browser: the document the server drew for its address, as the first load has it or as a move
   fetched it, taken apart into what the frame needs. Its host is the page's own element (its content and its footer),
   which stands under the header as it is; its head is the page's own tags. No page is ever drawn a second time here.

   Pages already read stay in this tab, each with everything done on it (the pages that joined it, the cards that woke).
   They are kept here and nowhere else: the router asks for one each time its route is entered and lets its own copy go
   as the page is left (router.tsx). What a kept page answers:

   - Its own entries of the history, always. Back and Forward return to the page as it was left, however old it is and
     whatever has been read at its address since.
   - Its address while it is on screen, set in another view there.
   - Any other way to its address, a press or a pointer resting on a link, while its lists are fresh: five minutes, and
     ten seconds for Rising, which is chosen for what moved lately. A list that plays an effect is another page there
     than the same list playing none, since a page draws only what the server drew it playing, unless its own components
     draw it, which draw every view.
   - With no connection, every way to its address.

   Reading an address again takes no kept page away: the old one stays for its entries. The last twelve used are kept,
   and one no entry of the history has, read ahead of a press that never came, goes before any a reader can go back to. */

export interface Reading {
  /** the page's element: its main and what stands beside it */
  host: HTMLElement;
  head: Head;
  /** the languages besides English the page reads in, as its footer's menu follows them */
  languages: string[];
  /** when it was read, by this browser's clock */
  at: number;
  /** the view the server drew it in, which its address named */
  view: ListView;
  /** the effects' stills its document's head painted, which stand in this tab's head where the page does: none for the
      page this document opened on, whose head has them */
  stills: readonly HeadStill[];
  /** what its pictures are painted in, and what its links and names say: the view the server drew, until the reader
      sets another */
  painted?: string;
  said?: string;
  /** what its line says at rest */
  rest?: Rest;
  /** its own components, once something on it asked for them: it stays alive from then on */
  live?: Live;
}

/** A page's own reads failed as it woke: why, in the reader's words. */
export class Unread extends Error {}

/** An effect's still as a document's head paints it (server/stills.ts): the style it stands in, by its id, the name
    every element that shows the still gives, and its CSS background. */
export interface HeadStill {
  sheet: string;
  name: string;
  paint: string;
}
const RULE = /\[data-(?:glass|blob|fx)-still="([^"]*)"\]\{background:/;
/** A head's style of stills as the server writes it, a rule a name one after another (server/stills.ts), read back into
    each name and what paints it. */
export function stillRules(css: string): { name: string; paint: string }[] {
  const parts = css.split(RULE);
  const out: { name: string; paint: string }[] = [];
  for (let i = 1; i < parts.length; i += 2)
    out.push({ name: parts[i]!, paint: parts[i + 1]!.replace(/\}\s*$/, "") });
  return out;
}
/* the stills a fetched document's head paints: its styles would stand beside this tab's own of the same id, where nothing
   looks for them */
const headStills = (page: Document): HeadStill[] =>
  [...page.head.querySelectorAll<HTMLElement>("style[data-key]")].flatMap(style =>
    stillRules(style.textContent).map(still => ({ sheet: style.id, ...still }))
  );

/** What shows an effect's still, by the name it goes by (engine/effect.ts, glass-colors.ts). */
export const STILL = "[data-glass-still], [data-blob-still], [data-fx-still]";
/** Whether anything on a page shows one. */
export const hasStills = (host: ParentNode): boolean => host.querySelector(STILL) !== null;

/** The palette a picture on the page draws, with the look its save kept. */
export const ownOf = (picture: Element) => readOwn((picture as HTMLElement).dataset.own);
/** Every picture on the page that is a palette of its own. */
export const picturesIn = (host: ParentNode) => [
  ...host.querySelectorAll<HTMLElement>("[data-own]")
];

/** The bar and the water read at most this many palettes. */
const PAINTED = 8;
/** A page's search without the view its cards are drawn in: what the page is, whatever it is drawn in. */
export const placeSearch = (search: object): Record<string, unknown> =>
  Object.fromEntries(
    Object.entries(drawnSearch(search as Record<string, unknown>)).filter(
      ([name]) => !VIEW_PARAMS.includes(name)
    )
  );
/** The page an address is, by the same. */
export const placeOf = ({ pathname, search }: Pick<ParsedLocation, "pathname" | "search">) =>
  pathname + searchOf(placeSearch(search));

/** The palettes the page opens on, as it draws them, each at its own angle where the view sets none, whatever effect it
    plays (gallery/drawing.ts paintOf): what the frame paints. A page that opens on others than its first pictures says
    so. */
export const paintOf = (host: ParentNode, view: ListView): Drawn[] => {
  const said = host.querySelector<HTMLElement>("main[data-paint]")?.dataset.paint;
  const owns = said ? said.split(",").map(readOwn) : picturesIn(host).slice(0, PAINTED).map(ownOf);
  return owns
    .flatMap(own => own ?? [])
    .map(own => drawnIn(own, view, null, lookFinish(own.look), null));
};

/** What a view has a page's pictures play: its effect with all that is set of it, none for a view of gradients. A page
    paints itself from one view of gradients into another; one that plays an effect stands in that view alone. */
export const playsIn = (view: ListView): string =>
  view.effect ? JSON.stringify(viewParams({ ...view, size: null })) : "";

function readDocument(document: Document, search: string): Reading | null {
  const host = document.getElementById("main")?.parentElement;
  if (!host) return null;
  const own = document === globalThis.document;
  /* a document read with no scripts to run has the words for readers without them as elements, which one that runs them
     never does, and Firefox fails on */
  if (!own) for (const words of host.querySelectorAll("noscript")) words.remove();
  return {
    host,
    head: own ? firstHead() : headOf(document),
    languages: [...host.querySelectorAll('footer a[hreflang]:not([rel~="nofollow"])')].map(
      link => link.getAttribute("hreflang")!
    ),
    at: Date.now(),
    view: listViewOf(new URLSearchParams(search)),
    stills: own ? [] : headStills(document)
  };
}

/* The pages this tab keeps, the one used longest ago first. */
const KEPT = 12;
const FRESH_MS = 5 * 60_000;
const RISING = /^\/(?:palettes|collections)\/rising(?:[/?]|$)/;
const RISING_FRESH_MS = 10_000;
/* A page a press waits for is let go of about halfway to where a read ends as a failure: its data is asked for in its
   place then (page.tsx), and a connection that stood still for the one often brings the other. */
const PAGE_TIMEOUT = 8000;
interface Kept {
  /** its address without the view its cards are drawn in, which the page takes on as it stands */
  place: string;
  /** the effect its pictures play there, which it cannot */
  plays: string;
  /** the entries of the history it stands in, by their keys */
  entries: Set<string>;
  reading: Promise<Reading>;
  /** the page once it has come */
  page?: Reading;
}
let kept: Kept[] = [];
/* the page on screen */
let standing: Reading | null = null;

/* Keeps a page as the last one used, in an entry of the history where it is asked for by one. */
function keep(one: Kept, entry?: string): Promise<Reading> {
  if (entry) {
    for (const other of kept) other.entries.delete(entry);
    one.entries.add(entry);
  }
  kept = [...kept.filter(other => other !== one), one];
  if (kept.length > KEPT) {
    const spare = kept.slice(0, -1).findIndex(other => !other.entries.size);
    kept.splice(Math.max(spare, 0), 1);
  }
  return one.reading;
}

/** The page an entry of the history has at an address, where this tab keeps it. */
export const keptIn = (place: string, entry: string): Reading | null =>
  kept.find(one => one.place === place && one.entries.has(entry))?.page ?? null;

let started = false;
/** The document this tab opened on, as the page the server drew for `place`, in its entry of the history: taken as the app
    starts on it alone, since a page reached by a move finds the page being left in the document. */
export function firstReading(place: string, entry: string): Reading | null {
  if (!isHydrating()) return null;
  if (!started) {
    started = true;
    const page = readDocument(document, globalThis.location.search);
    if (page) {
      const reading = Promise.resolve(page);
      void keep({ place, plays: playsIn(page.view), entries: new Set(), reading, page }, entry);
    }
  }
  return keptIn(place, entry);
}

/** The page is on screen at an address, in the history's `entry` for it: its own, and each one its address takes there
    after (another view, the selection opened over it). Not one of the page the reader has pressed for since, whose
    address is there before it is. */
export function stand(page: Reading, place: string, entry: string): void {
  standing = page;
  const one = kept.find(other => other.page === page);
  if (one?.place === place) void keep(one, entry);
}
/** The page has left the screen. */
export function leave(page: Reading): void {
  if (standing === page) standing = null;
}
/** Whether the page on screen is one at this address. The router tells pages by their address, so it asks for none as the
    reader goes from one entry of the history to another of the same. */
export const standsAt = (place: string): boolean =>
  kept.some(one => one.place === place && !!one.page && one.page === standing);

/** The page at an address, from this tab where one it keeps answers (above), else from the server: its own document, the
    one a load of the address gets. `entry` is the history's entry it is asked for by, none for one read ahead of a press.
    An answer that is no reading page (a refusal, a failure) throws, and the address is then the live page's to answer;
    one the server leads elsewhere leads there. */
export function readPage(o: {
  place: string;
  address: string;
  view: ListView;
  entry?: string;
  offline?: boolean;
}): Promise<Reading> {
  const { place, view, entry } = o;
  const plays = playsIn(view);
  const here = kept.filter(one => one.place === place);
  const fresh = RISING.test(place) ? RISING_FRESH_MS : FRESH_MS;
  const answers = ({ plays: drawn, page }: Kept) =>
    (drawn === plays || !!page?.live) && (!page || !!o.offline || Date.now() - page.at < fresh);
  const found =
    here.find(one => !!entry && one.entries.has(entry)) ??
    here.find(one => !!one.page && one.page === standing) ??
    here.findLast(answers);
  if (found) return keep(found, entry);
  const reading = fetchPage(o.address, PAGE_TIMEOUT);
  const one: Kept = { place, plays, entries: new Set(), reading };
  one.reading.then(
    page => {
      one.page = page;
    },
    () => {
      kept = kept.filter(other => other !== one);
    }
  );
  return keep(one, entry);
}

/* Under `vite dev` a page's styles come with its components' code, which this page never runs: the ones its document has
   come with it. A build has one stylesheet for every page. */
async function devStyles(page: Document): Promise<void> {
  const styles = 'link[rel="stylesheet"], style[data-vite-dev-id]';
  const idOf = (style: Element) =>
    style.getAttribute("href") ?? style.getAttribute("data-vite-dev-id");
  const here = new Set([...document.querySelectorAll(styles)].map(idOf));
  await Promise.all(
    [...page.head.querySelectorAll(styles)].map(style => {
      if (here.has(idOf(style))) return null;
      const read = new Promise(done => {
        for (const over of ["load", "error"]) style.addEventListener(over, done, { once: true });
      });
      document.head.append(document.adoptNode(style));
      return style.localName === "link" ? read : null;
    })
  );
}

/** Reads the page at an address. One another build drew wears the classes of that build's stylesheet, so it cannot stand
    in this tab: it loads whole. */
export async function fetchPage(address: string, limit = READ_TIMEOUT): Promise<Reading> {
  const response = await fetch(address, {
    headers: { Accept: "text/html" },
    signal: AbortSignal.timeout(limit)
  });
  if (otherBuild(response)) throw redirect({ href: address, reloadDocument: true });
  if (response.redirected) {
    const to = new URL(response.url);
    if (to.pathname + to.search !== address)
      throw redirect({ href: to.pathname + to.search, replace: true });
  }
  /* a list whose words found nothing, and one asked for past its end, answer 404 and are pages all the same */
  const missing = response.status === 404;
  if (!response.ok && !missing) throw refusal(response);
  const page = new DOMParser().parseFromString(await response.text(), "text/html");
  const reading = readDocument(page, new URL(address, location.origin).search);
  if (!reading || (missing && !reading.host.querySelector("[data-mark]"))) throw new Error("");
  if (import.meta.env.DEV) await devStyles(page);
  // this document's own before it is drawn: a node of another document is moved in no list
  document.adoptNode(reading.host);
  return reading;
}
