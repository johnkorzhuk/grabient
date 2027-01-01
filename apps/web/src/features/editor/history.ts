import { localHref } from "@grabient/i18n";
import { inTurn } from "@grabient/ui/turns.ts";
import type { ParsedLocation, useRouter } from "@tanstack/solid-router";
import { createEffect, onSettled, untrack } from "solid-js";
import { rewriteQuietly } from "../../app/navigation.ts";
import { TRACKING_PARAM } from "../../lib/links.ts";
import {
  readEditorPage,
  readSeedPage,
  type SeedPage,
  sameAddress,
  seedAddress,
  seedSearch
} from "./address.ts";
import type { PaletteEditor } from "./editor.ts";
import { searchReader } from "./page.ts";

/* The address follows the palette. History holds pages: an edit, an undo, a redo, a change of view or a lock's turn
   rewrites the page's own entry in place, never adds one, so Back leaves an edited palette in one press. The entry
   keeps the palette's undo and what the page opened with, so Back, Forward and a reload bring them back.

   The address is written at most once per WRITE_MS, the first of a burst at once and the last always: Safari refuses a
   page more than a hundred history calls in thirty seconds, and a drag or a run of presses makes that many in a few.
   Those writes are the browser's alone, whole in themselves for a reload, a copy or a share. The route takes the
   address once it has stood for REST_MS: it reads the page again for its head (the title, the canonical address, the
   structured data) and the language menu's links, which a phone feels in the middle of an edit and nobody reads before
   one ends. REST_MS keeps the two together under Safari's allowance, however the presses are timed. While a pointer is
   down both wait for its release: nobody reads the address of a drag until it ends.
   A press on a link or on the way into the selection lands the last write before it is followed, and so does leaving
   the page. Another address arriving (Back, Forward, a link to another palette) is the editor's to take in, and a
   write waiting for its turn is dropped with the entry it was for. The campaign tags a reader landed with stay on
   their entry through its rewrites, where a copy of the address and analytics read them. */
const WRITE_MS = 350;
const REST_MS = 700;

type Router = ReturnType<typeof useRouter>;
interface EntryState {
  edits?: unknown;
  opened?: unknown;
}

/* The address the editor's page stands at. The effect it names is the one the reader picked or the address came
   with, never the reader's own choice laid over an address that named no style (effects.ts `addressed`): such a page
   stands at the address it came at, drawn as its gradient is, at the gradient's own angle. */
const addressOf = (e: PaletteEditor) => {
  const effect = e.effects.addressed();
  return seedAddress({
    seed: e.seed(),
    view: {
      style: e.style(),
      steps: e.steps(),
      angle: e.angleIn(effect?.kind ?? null),
      soft: e.soft(),
      grain: e.grain(),
      size: e.size()
    },
    effect,
    locks: e.locks(),
    selection: e.selecting()
  });
};

/** The palette page the router's location names, or null where it names none. */
export const pageAt = (location: ParsedLocation): SeedPage | null =>
  readEditorPage(
    location.pathname.slice(1),
    searchReader(location.search as Record<string, unknown>)
  );
const tagsAt = (location: ParsedLocation) =>
  Object.fromEntries(
    Object.entries(location.search as Record<string, unknown>).filter(([name]) =>
      TRACKING_PARAM.test(name)
    )
  );

export function followAddress(
  e: PaletteEditor,
  router: Router,
  location: () => ParsedLocation,
  arrived: (page: SeedPage) => void
) {
  /* the address the entry shows: the editor's last write, or the address that arrived. It starts as the address the
     page landed on, which stands while nothing on the page changes: an effect the reader's choice plays over an
     address that names no style is written into none (addressOf), so the page a search engine renders keeps the
     address, the title and the description the server gave it. Read from the router as it stands, for the editor's
     start (Editor.tsx) */
  const landed = pageAt(router.latestLocation);
  let shown = landed ? seedAddress(landed) : untrack(() => addressOf(e));
  let latest: string | null = null;
  let lastAt = 0;
  let timer: ReturnType<typeof setTimeout> | undefined;
  /* the address written that the route has yet to take */
  let untaken: string | null = null;
  let rest: ReturnType<typeof setTimeout> | undefined;
  /* the path of the route's own move on its way to the router: an edit's new seed is a new path, and the page stays */
  let writing: string | null = null;
  const cancel = () => {
    latest = untaken = null;
    clearTimeout(timer);
    clearTimeout(rest);
    timer = undefined;
  };
  /* in the entry's place, with what the entry keeps, and with the tags it was landed on by */
  function write() {
    timer = undefined;
    const to = latest;
    if (!to) return;
    latest = null;
    lastAt = Date.now();
    shown = untaken = to;
    const tags = new URLSearchParams(
      Object.entries(tagsAt(location())).map(([name, value]) => [name, String(value)])
    ).toString();
    rewriteQuietly(localHref(to) + (tags && `${to.includes("?") ? "&" : "?"}${tags}`), {
      ...history.state,
      ...e.entry()
    });
    takeSoon();
  }
  function flush() {
    clearTimeout(timer);
    write();
    take();
  }
  function take() {
    clearTimeout(rest);
    const to = untaken;
    if (!to) return;
    untaken = null;
    lastAt = Date.now();
    const page = readSeedPage(
      to.slice(1).split("?")[0],
      new URLSearchParams(to.split("?")[1] ?? "")
    );
    if (!page) return;
    writing = `/${page.seed}`;
    void router.navigate({
      to: "/$id",
      params: { id: page.seed },
      search: { ...seedSearch(page), ...tagsAt(location()) },
      replace: true,
      resetScroll: false,
      state: prev => ({ ...prev, ...e.entry() })
    });
  }
  /* a write leaves the change that asked for it, and the frame that shows it. One that comes due while a pointer is
     down is the release's to write, as the route's turn is */
  const due = () => {
    if (!untrack(e.pressing)) return void inTurn(write, true);
    timer = undefined;
  };
  const writeSoon = () => {
    if (!timer) timer = setTimeout(due, Math.max(0, WRITE_MS - (Date.now() - lastAt)));
  };
  const rested = () => {
    if (!untrack(e.pressing)) take();
  };
  const takeSoon = () => {
    clearTimeout(rest);
    rest = setTimeout(rested, REST_MS);
  };
  createEffect(e.pressing, down => {
    if (down) return;
    if (latest) writeSoon();
    if (untaken) takeSoon();
  });

  createEffect(
    () => addressOf(e),
    address => {
      if (address === shown) {
        /* a value dragged back to the address while another waits: the wait keeps this one */
        if (latest) latest = address;
        return;
      }
      latest = address;
      writeSoon();
    }
  );

  createEffect(location, at => {
    const page = pageAt(at);
    /* the page left for another, which may still be loading: a write waiting would land on that one's entry */
    if (!page) {
      cancel();
      return;
    }
    const address = seedAddress(page);
    /* an address written another way than the canonical (a link from elsewhere) is rewritten in place. The generator's
       is its own while the page is as it opens, and the palette's from the first change on */
    let write = page.generator
      ? address !== `/${page.seed}`
      : !sameAddress(address, at.pathname + at.searchStr);
    if (address !== shown) {
      cancel();
      shown = address;
      /* The selection opening over this palette, closing, or setting the size it exports at: the same page, whose
         undo and record stay, so a step taken in the selection is walked in its place among the edits. The
         selection's entry keeps them as the page's does, for a reload there. */
      const selecting = untrack(e.selecting);
      if (page.seed === untrack(e.seed) && (page.selection || selecting)) {
        write ||= page.selection && !selecting;
        e.take(page);
      } else {
        arrived(page);
        e.arrive(page, at.state as EntryState);
      }
    }
    if (write) {
      latest = address;
      writeSoon();
    }
  });

  /* A press that leads to another entry (a link, the way into the selection) writes what waits first: the entry it
     leaves keeps the router's address, and the selection's is made from it. Other presses, a drag's end among them,
     wait their turn, since a run of presses would otherwise write once each. A page being left writes what it has
     not. */
  const leaving = (event: Event) => {
    if (event.target instanceof Element && event.target.closest("a[href], [data-selection]"))
      flush();
  };
  onSettled(() => {
    addEventListener("click", leaving, true);
    addEventListener("pagehide", flush);
    /* A navigation begun to another page, Back above all, which no press here makes: a write coming due meanwhile
       would land on the entry gone to. And an address the route is taking leaves the router told to keep the scroll
       (resetScroll: false), which only a navigation it makes resets: Back, a history move, makes none, so the list
       Back returns to was left at the editor's scroll rather than its own (a style set on a palette just opened from a
       list is an address the route takes a moment later, which a quick Back overtook). The router scrolls that page as
       it would any. The editor's own address is no leaving, though an edit's seed is a new path: the page keeps its
       scroll. */
    const leave = router.subscribe("onBeforeNavigate", event => {
      const own = writing;
      writing = null;
      const to = event.toLocation.pathname;
      if (to === event.fromLocation?.pathname || to === own) return;
      cancel();
      router._scroll.n = true;
    });
    /* the page left for another: its address was written as the press that left it landed */
    return () => {
      cancel();
      leave();
      removeEventListener("click", leaving, true);
      removeEventListener("pagehide", flush);
    };
  });
  return {
    /** The entry keeps what the editor holds, its address unchanged, at the next write: a Save made the page stand
        for the palette saved, which a reload or a return finds. A write waits its turn, by which time the change that
        asked for it has settled. */
    keep() {
      latest ??= shown;
      writeSoon();
    },
    /** The address bar shows the palette now, out of turn: for what reads it there (U copies it). The router hands
        the browser its writes a moment later, unless told to now. */
    settle() {
      flush();
      router.history.flush();
    }
  };
}
