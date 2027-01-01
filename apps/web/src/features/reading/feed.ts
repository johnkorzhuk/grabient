import { DEFAULT_LOCALE, locale } from "@grabient/i18n";
import { isRedirect } from "@tanstack/solid-router";
import { createEffect, onSettled } from "solid-js";
import { otherBuild } from "../../app/build-watch.ts";
import { type Failed, READ_TIMEOUT, refusal, shownError } from "../../lib/query.ts";
import { searchOf } from "../../lib/route.ts";
import { createFeed, type FeedPage, joinNext } from "../gallery/feed.ts";
import { type ListView, viewParams } from "../list/appearance.ts";
import { fetchPage, type HeadStill } from "./reading.ts";

/* More of a still list: the next page's own document, read as the reader nears the end, and its cards moved into the
   grid beneath the ones that stand, with the effects' stills its head painted. The collections past the few a document
   draws, on the home and on the collections' lists, come as their groups' markup (server/gallery/groups.tsx). What
   joined stays in the page, so a page returned to is as deep as it was left. A list goes on from what it holds: one that
   holds nothing (words that found nothing, a page past a list's end, whose link leads back to its first) has no more.
   After a deploy nothing more can join, the next pages being another build's: the list ends at its link to them, which
   loads the next one whole. */

/* the space between groups: the feed's gap in its styles (GroupFeed.module.css) */
const GAP = 64;
/* The cells of one grid, a whole number of rows whether it has one column or six. A list goes on in grid after grid: a
   press on a card lays its own grid out again and none of the others. */
const CELLS = 60;

/* The window's width, which what was passed by has its height at. */
const widthNow = () => String(document.documentElement.clientWidth);

/** What the reader has come past stands at the height it has, and where a finger reads the browser passes it over until
    it is near the screen again (`data-far` in PaletteGrid.module.css and GroupFeed.module.css). With all of it laid out
    and painted, a press took a phone longer with every page that joined: thirty pages down, four times as long. */
function passBy(blocks: Iterable<HTMLElement>): void {
  const passed = [...blocks]
    .filter(block => block.dataset.far === undefined)
    .map(block => ({ block, box: block.getBoundingClientRect() }))
    .filter(({ box }) => box.height > 0 && box.bottom < 0);
  const width = widthNow();
  for (const { block, box } of passed) {
    block.style.setProperty("contain-intrinsic-block-size", `${box.height}px`);
    block.dataset.far = width;
  }
}
/** A window of another width, a phone turned over, gives what was passed by another height: it is laid out again. */
function layAnew(host: HTMLElement): void {
  const passed = host.querySelectorAll<HTMLElement>("[data-far]");
  if (!passed.length) return;
  const width = widthNow();
  for (const block of passed)
    if (block.dataset.far !== width) {
      delete block.dataset.far;
      block.style.removeProperty("contain-intrinsic-block-size");
    }
}

/* how long a scroll has rested when what stands under the reader's eyes is noted */
const REST_MS = 150;
/** What a reader looks at deep in a list stays under their eyes as the window takes another width: its columns change
    with it, and all that stands above has another height. Browsers hold a place by themselves as a phone turns over, but
    in the list as it stood, before what was passed by is laid out anew. Returns the way out. */
function keepPlace(host: HTMLElement): () => void {
  let width = "";
  /* a card by its place among its neighbours: one a finger has opened since is another element there */
  let place: { among: HTMLCollection; nth: number; top: number } | null = null;
  /* the depth a turn brought the reader to, no scroll of theirs: turned back, the window has the place as they left it */
  let brought = -1;
  let resting: ReturnType<typeof setTimeout> | undefined;
  const turned = () => {
    if (!width || widthNow() === width) return;
    width = widthNow();
    layAnew(host);
    if (!place) return;
    // a card this width leaves out of its collection's few stands where they do; a list under another screen nowhere
    const { among, nth, top } = place;
    const at = [among[nth], among[nth]?.closest("[data-group]")].find(
      el => el?.getClientRects().length
    );
    if (!at) return;
    scrollBy({
      top: at.getBoundingClientRect().top - Math.min(top, innerHeight / 3),
      behavior: "instant"
    });
    brought = scrollY;
  };
  const note = () => {
    // a window may scroll as it turns before it says that it has
    if (width && widthNow() !== width) return turned();
    if (place && scrollY === brought) return;
    width = widthNow();
    place = null;
    // a reader at the page's start is at its start in any window
    if (scrollY < innerHeight) return;
    // down the first of its columns, however many there are
    for (let y = innerHeight * 0.2; y < innerHeight && !place; y += 80) {
      const card = document.elementFromPoint(innerWidth * 0.12, y)?.closest("article");
      if (!card || !host.contains(card)) continue;
      const among = card.parentElement!.children;
      place = { among, nth: [...among].indexOf(card), top: card.getBoundingClientRect().top };
    }
  };
  const scrolled = () => {
    clearTimeout(resting);
    resting = setTimeout(note, REST_MS);
  };
  addEventListener("scroll", scrolled, { passive: true });
  addEventListener("resize", turned);
  return () => {
    clearTimeout(resting);
    removeEventListener("scroll", scrolled);
    removeEventListener("resize", turned);
  };
}

/** Cards joined to a list: to its last grid while that has room, then to one after it. */
function joinCards(list: HTMLElement, cards: readonly Node[]): void {
  const grids = [...(list.firstElementChild!.children as HTMLCollectionOf<HTMLElement>)];
  passBy(grids.slice(0, -1));
  let grid = grids.at(-1)!;
  for (let from = 0; from < cards.length; ) {
    let room = CELLS - grid.querySelectorAll("article, [data-lead]").length;
    if (room <= 0) {
      const next = grid.cloneNode(false) as HTMLElement;
      grid.after(next);
      grid = next;
      room = CELLS;
    }
    grid.append(...cards.slice(from, from + room));
    from += room;
  }
}

/** What came with the cards that joined: the view they are drawn in, and the effects' stills their document painted. */
export interface JoinedAs {
  view: ListView;
  stills: readonly HeadStill[];
}
type Joined = FeedPage & { nodes: Node[]; next: string | null; drawn?: JoinedAs };

/** Which collections stand under each other at an address: a list's in its order, the home's own where it names none. */
function listed({ pathname, search }: { pathname: string; search: { limit?: unknown } }) {
  const [, section, order, frame] = pathname.split("/");
  if (section !== "collections") return {};
  const { limit } = search;
  return { sort: order === "rising" ? order : "popular", frame, ...(limit ? { limit } : {}) };
}

export interface StillFeed {
  /** the press that asks for the next page, in the list's status */
  press: (control: HTMLElement) => boolean;
}

export function createStillFeed(o: {
  host: HTMLElement;
  at: () => { pathname: string; search: { page?: unknown; limit?: unknown } };
  view: () => ListView;
  words: () => string;
  /** what the list says of itself: more on its way, or why none came, with the press that asks again */
  say: (now: { loading: boolean; reason: string; again: () => void }) => void;
  /** cards joined: they take the page's view and the reader's selection */
  joined: (nodes: readonly Node[], drawn: JoinedAs) => void;
}): StillFeed | null {
  const mark = o.host.querySelector<HTMLElement>("[data-mark]");
  /* the list the mark ends, the page's last: the home has its palettes above its collections */
  const list = [...o.host.querySelectorAll<HTMLElement>("[data-count]")].at(-1);
  const groups = list?.querySelector("[data-group]") ? list : null;
  const status = mark?.nextElementSibling;
  const link = () => status?.querySelector<HTMLAnchorElement>("a[href]") ?? null;
  if (!mark || !list?.querySelector("article")) return null;
  const asLink = link();
  // a page kept from before may have been left in a window of another width
  layAnew(o.host);

  /* A list loaded again where its reader was deep in it has had room made for their place before it was painted
     (depth.ts): it gives way to the pages as they join, and goes with the last of them, or where none will come. */
  const made = mark.style.height ? mark.getBoundingClientRect() : null;
  /* no further than the window's foot where the reader is in it: Firefox runs the script before the cards have their
     height, and makes more */
  let till = made
    ? scrollY + (made.top < innerHeight ? Math.min(made.bottom, innerHeight) : made.bottom)
    : 0;
  const fillRoom = (more = true) => {
    if (!till) return;
    /* read with the cards that joined laid out, before the room gives way: with both in one layout Safari's engine takes
       the page for as short as it was without them, and brings the reader up to its end */
    const stands = mark.getBoundingClientRect().top + scrollY;
    const left = more ? till - stands : 0;
    if (left > 0) mark.style.height = `${left}px`;
    else {
      mark.style.removeProperty("height");
      till = 0;
    }
  };
  fillRoom();
  let ended = false;
  /** The end of what this build can join: the link to the rest stays, and leads there. */
  const end = (n: number, next: string | null): Joined => {
    ended = true;
    return { page: n, totalPages: n, nodes: [], next };
  };
  const readList = async (n: number): Promise<Joined> => {
    const at = link()!.getAttribute("href")!;
    const read = await fetchPage(at).catch((reason: unknown) => {
      if (isRedirect(reason)) return null;
      throw reason;
    });
    if (!read) return end(n, at);
    const { host } = read;
    const seen = new Set(
      [...list.querySelectorAll<HTMLElement>("[data-own]")].map(p => p.dataset.own!.split(" ")[0])
    );
    const cards = [...host.querySelectorAll<HTMLElement>("[data-count] article")];
    const nodes = cards.filter(
      card =>
        !seen.has(card.querySelector<HTMLElement>("[data-own]")?.dataset.own?.split(" ")[0] ?? "")
    );
    const more = cards.length ? host.querySelector("[data-mark] + * a[href]") : null;
    const next = more?.getAttribute("href") ?? null;
    return { page: n, totalPages: next ? n + 1 : n, nodes, next, drawn: read };
  };
  /* collections: the rest of the address's own page first, then page after page, as each answer says where the next
     starts; kept on the page, which a return goes on from */
  const drawnGroups = groups?.querySelectorAll("[data-group]").length ?? 0;
  o.host.dataset.next ??=
    asLink || Number(groups?.dataset.count) > drawnGroups
      ? `${Number(o.at().search.page) || 1} ${drawnGroups}`
      : "";
  const drawn = Number(o.host.dataset.joined ?? 0);
  const readGroups = async (n: number): Promise<Joined> => {
    const [page = "1", from = "0"] = o.host.dataset.next!.split(" ");
    const view = o.view();
    const search = searchOf({
      ...(o.words() ? { q: o.words() } : {}),
      page,
      from,
      ...listed(o.at()),
      ...viewParams(view),
      ...(locale() === DEFAULT_LOCALE ? {} : { lang: locale() })
    });
    const response = await fetch(`/api/groups${search}`, {
      signal: AbortSignal.timeout(READ_TIMEOUT)
    });
    // another build's answer first, whatever it is: one from before this one's has no such address
    if (otherBuild(response)) return end(n, o.host.dataset.next!);
    if (!response.ok) throw refusal(response);
    const markup = document.createElement("template");
    markup.innerHTML = await response.text();
    const next = markup.content.querySelector<HTMLElement>("[data-next]")?.dataset.next ?? "";
    const held = new Set(
      [...groups!.querySelectorAll<HTMLElement>("[data-group]")].map(el => el.dataset.group)
    );
    // collections of the pages past the address's own stand from now on, for the page that wakes (page.tsx)
    o.host.dataset.deep = String(Number(page) - (Number(o.at().search.page) || 1));
    const nodes = [...markup.content.querySelectorAll<HTMLElement>("[data-group]")].filter(
      el => !held.has(el.dataset.group)
    );
    return { page: n, totalPages: next ? n + 1 : n, nodes, next, drawn: { view, stills: [] } };
  };

  /* The room of the page's own groups that have not come stands under the ones that have, as the server kept it: the page
     is as tall as it will be, so a reload finds the depth it was left at, and groups come until they fill it. */
  let room = groups?.querySelector<HTMLElement>(":scope > [data-room]") ?? null;
  const keepRoom = (wanted = !ended) => {
    const [first, ...more] = groups!.querySelectorAll<HTMLElement>("[data-group]");
    const here = more.length + 1;
    const left = wanted && o.host.dataset.next ? Number(groups!.dataset.count) - here : 0;
    if (left <= 0 || !first) {
      room?.remove();
      room = null;
      return feed.mark(mark);
    }
    if (!room) {
      room = document.createElement("div");
      room.dataset.room = "";
      room.setAttribute("aria-hidden", "true");
      groups!.append(room);
    }
    const each = more.length
      ? (more.at(-1)!.getBoundingClientRect().bottom - first.getBoundingClientRect().top + GAP) /
        here
      : first.offsetHeight + GAP;
    room.style.height = `${Math.round(left * each - GAP)}px`;
    feed.mark(room);
  };

  const feed = createFeed<Joined>({
    // a reader past the room, at the page's foot, is one the groups are still to come for
    ...(groups ? { margin: "1200px 0px 1200px 0px" } : {}),
    key: () => "still",
    start: () => 1,
    head: () => ({
      page: drawn + 1,
      totalPages: drawn + ((groups ? o.host.dataset.next : asLink) ? 2 : 1),
      nodes: [],
      next: null
    }),
    kept: () => undefined,
    read: n =>
      (groups ? readGroups(n) : readList(n)).catch(
        (reason: unknown): Failed => ({
          failed: shownError(reason, "Something went wrong. Try again.")
        })
      )
  });
  feed.mark(mark);
  let taken = 0;
  createEffect(feed.joined, pages => {
    if (groups && pages.length > taken)
      passBy(groups.querySelectorAll<HTMLElement>("[data-group]"));
    for (const page of pages.slice(taken)) {
      if (groups && room) room.before(...page.nodes);
      else if (groups) groups.append(...page.nodes);
      else {
        joinCards(list, page.nodes);
        list.dataset.count = String(list.querySelectorAll("article").length);
        if (page.drawn) o.host.dataset.deep = String(Number(o.host.dataset.deep ?? 0) + 1);
      }
      const more = link();
      if (groups) {
        o.host.dataset.joined = String(page.page - 1);
        o.host.dataset.next = page.next ?? "";
        if (!page.next) more?.remove();
      } else {
        if (page.next) more?.setAttribute("href", page.next);
        else more?.remove();
        fillRoom(!!page.next);
      }
    }
    const joined = pages.slice(taken);
    taken = pages.length;
    if (groups && pages.length) keepRoom();
    for (const { nodes, drawn } of joined) if (drawn) o.joined(nodes, drawn);
  });
  const press = () =>
    void joinNext(() => feed.next(true), groups ? "main section[aria-label]" : "main article");
  createEffect(
    () => ({ loading: feed.loading(), reason: feed.reason() }),
    ({ loading, reason }) => {
      o.say({ loading, reason, again: press });
      const more = link();
      if (more) more.style.display = loading || reason ? "none" : "";
      // why no more came stands where the ones that did end, with the way to ask again
      if (reason && groups) keepRoom(false);
      else if (reason) fillRoom(false);
    }
  );
  onSettled(() => keepPlace(o.host));
  onSettled(() => {
    if (!groups) return;
    // in this order: a page a moment shorter would take the reader up with its end
    keepRoom();
    groups.style.setProperty("--after", "0px");
  });
  return {
    press: control => {
      if (ended || control !== link()) return false;
      press();
      return true;
    }
  };
}
