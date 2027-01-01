import { delocalizePath, localHref } from "@grabient/i18n";
import { reducesNow } from "@grabient/ui/motion.ts";
import { focusMain } from "@grabient/ui/SkipLink.tsx";
import { type TipText, tooltip } from "@grabient/ui/Tooltip.tsx";
import type { AnyRouter } from "@tanstack/solid-router";
import { createEffect, type Owner, onSettled, runWithOwner, untrack } from "solid-js";
import { offline } from "../../app/connection.ts";
import { DEFAULT_FRAME, framePath, isFrame } from "../../lib/orders.ts";
import { searchOf } from "../../lib/route.ts";
import { listWords } from "../../lib/words.ts";
import { loginHref } from "../account/session.ts";
import {
  listBack,
  recallList,
  rememberList,
  rememberOrder as rememberListOrder
} from "../collections/navigation.ts";
import { preloadHref } from "../gallery/feed.ts";
import { readerOrder, recallOrder, rememberOrder } from "../gallery/order.ts";
import { inOrder, type ListView, viewParams } from "../list/appearance.ts";
import { loadRising } from "./parts.ts";

/* What stands about a still page's cards: the row of lists, which leads where this tab was, the way back to the top,
   and the tooltips of its words and icons. */

const ORDER = /^\/palettes(?:\/(rising|popular)(?:\/([^/]+))?)?$/;
const RISING = /\/rising([/?]|$)/;
const COLLECTIONS = /^\/collections(?:\/(rising)(?:\/([^/]+))?)?$/;

/* What a reader used on a page that the next page replaces, which takes the focus there: a row's choice, or the search
   field. */
let pressed: { on: string; at: number; typed?: Typed } | null = null;
/* a search from the field: the words its page is asked for, and whether the reader has typed on since */
interface Typed {
  field: HTMLInputElement;
  words: string;
  since: boolean;
}
const PRESSED_MS = 10_000;

/** The row of lists: notes the order this tab reads in, and leads the home's sections and a collection's way back
    where the tab was. */
export function rowOfLists(host: HTMLElement, router: AnyRouter, view: () => ListView): void {
  const { pathname, search } = router.state.location;
  const list = ORDER.exec(pathname);
  onSettled(() => {
    recallOrder();
    recallList();
    if (list)
      rememberOrder(
        list[1] === "rising" ? "rising" : "popular",
        list[1] ? frameOf(list[2]) : undefined
      );
    const collections = COLLECTIONS.exec(pathname);
    if (collections)
      rememberList({
        order: collections[1] === "rising" ? "rising" : "popular",
        frame: frameOf(collections[2]),
        query: listWords(String((search as { q?: unknown }).q ?? ""))
      });
    focusPressed(host);
  });
  /* what the tab remembers is a signal, which says what was just read of it a moment later */
  if (pathname === "/")
    createEffect(
      () => ({ ...readerOrder(), said: viewParams(view()) }),
      ({ order, frame, said }) => {
        const { q } = search as { q?: string };
        for (const link of host.querySelectorAll<HTMLAnchorElement>("main nav a[href]")) {
          const section = /\/(palettes|collections)\b/.exec(link.getAttribute("href")!)?.[1];
          if (!section) continue;
          const path =
            order === "rising"
              ? framePath(`/${section}/rising`, frame)
              : order === "saved"
                ? `/${section}/saved`
                : `/${section}`;
          link.setAttribute("href", localHref(path + searchOf(inOrder({ q }, said))));
        }
      }
    );
  // Popular's row leads to Rising in the frame it was read in last, where the site offers more than one
  if (list && list[1] !== "rising" && host.querySelector("main nav [data-form]"))
    createEffect(
      () => readerOrder().frame,
      () =>
        void loadRising().then(
          ({ risingIn }) => risingIn(host, untrack(readerOrder).frame),
          () => {}
        )
    );
  const back = host.querySelector<HTMLAnchorElement>("[data-back] a[href]");
  if (back)
    createEffect(
      () => localHref(listBack(pathname.endsWith("/rising") ? "rising" : "popular", view())),
      href => {
        back.setAttribute("href", href);
      }
    );
}
const note = (on: string, typed?: Typed) => {
  pressed = { on, at: performance.now(), typed };
};
/** Whether a finger leads, whose keyboard stands over half the page while a field has the focus. */
export const byFinger = () => matchMedia("(pointer: coarse)").matches;
/** The words an address searches. */
export const wordsOf = (href: string) =>
  new URL(href, globalThis.location.href).searchParams.get("q") ?? "";
/** Notes a press in a row, for the row of the page it leads to. */
export function notePressed(at: Element): void {
  const nav = at.closest("main nav");
  const row = nav && CSS.escape(nav.getAttribute("aria-label") ?? "");
  if (nav) note(`main nav[aria-label="${row}"] [aria-current="page"]`);
}
export const FIELD = 'main search input[type="search"]';
/** Notes that a reader leaves for the page at `href` from the field, with the words `asked` in it: they go on in that
    page's field, and no other page opened meanwhile takes the focus or the words. Said twice of one move, it stands as
    first said: what the field holds by the second is typed since. What a page of components writes in the field itself,
    as an answer asked for before lands in it, is nobody's typing and fires no `input`. */
export function noteSearched(field: HTMLInputElement, asked: string, href: string): void {
  const words = wordsOf(href);
  if (pressed?.typed?.field === field && pressed.typed.words === words) return;
  const typed: Typed = { field, words, since: field.value !== asked };
  field.addEventListener("input", () => {
    typed.since = true;
  });
  note(FIELD, typed);
}
/** What the reader used on the page before takes the focus in this one, unless they have it elsewhere. A search made on
    a touch screen is over as it is sent, and its answers would be under the keyboard: only a reader who has typed on
    since goes on in the field. */
export function focusPressed(page: ParentNode): void {
  const was = pressed;
  pressed = null;
  if (!was || performance.now() - was.at > PRESSED_MS) return;
  if (was.typed && was.typed.words !== wordsOf(globalThis.location.href)) return;
  if (was.typed && !was.typed.since && byFinger()) return;
  const held = document.activeElement;
  if (held && held !== document.body && held.id !== "main") return;
  const next = page.querySelector<HTMLElement>(was.on);
  next?.focus({ preventScroll: true });
  if (!was.typed || !(next instanceof HTMLInputElement)) return;
  // what was typed while the page was on its way goes on here, the caret with it
  const { field, since } = was.typed;
  if (since) {
    next.value = field.value;
    next.dispatchEvent(new InputEvent("input", { bubbles: true }));
  }
  next.setSelectionRange(field.selectionStart, field.selectionEnd);
}
const frameOf = (frame: string | undefined) => (isFrame(frame) ? frame : DEFAULT_FRAME);

/** A press in the row of lists: the next list, and the way in for the account's own. Whether it was one. */
export function pressInRow(control: HTMLElement, router: AnyRouter, view: () => ListView): boolean {
  const nav = control.closest("main nav");
  if (!nav) return false;
  notePressed(control);
  if (control.localName === "button") {
    const { q } = router.state.location.search as { q?: string };
    const section = COLLECTIONS.test(router.state.location.pathname) ? "collections" : "palettes";
    const saved = `/${section}/saved${searchOf(inOrder({ q }, viewParams(view())))}`;
    void router.navigate({ href: localHref(loginHref(saved)) });
    return true;
  }
  const href = control.getAttribute("href")!;
  const { path } = delocalizePath(href);
  const { pathname } = router.state.location;
  /* a collection's other order is the same page: the reader stays at the depth they read at */
  const collection = !ORDER.test(pathname) && !COLLECTIONS.test(pathname) && pathname !== "/";
  if (collection) rememberListOrder(/\/rising(\?|$)/.test(path) ? "rising" : "popular");
  const [list] = path.split("?");
  const again = control.getAttribute("aria-current") === "page";
  /* Rising pressed again goes on to its next frame, where it has one, in the page's own place, so Back leaves Rising in
     one press. The other choices the page has lead to its list's first page, from a page further on too. In the row of
     orders Rising alone leads to Rising */
  const rising = (link: HTMLAnchorElement) => RISING.test(link.getAttribute("href")!);
  const turn =
    again && RISING.test(path) && [...nav.querySelectorAll("a")].filter(rising).length === 1;
  if (again && list === pathname && (turn || collection)) return true;
  /* the collections' Rising chosen on purpose is read again by the page's own components too, should it wake
     (collections/CollectionsPage.tsx) */
  if (!collection && !again && COLLECTIONS.exec(list!)?.[1])
    void router.options.context.queryClient.invalidateQueries({
      queryKey: ["collections", "rising"]
    });
  void router.navigate({ href, replace: turn, ...(collection ? { resetScroll: false } : {}) });
  return true;
}

/** The lists and the collections a pointer or the keyboard rests on are read before the press. */
export function readAhead(link: HTMLAnchorElement, router: AnyRouter): void {
  if (link.getAttribute("aria-current") === "page" || offline()) return;
  preloadHref(router, delocalizePath(link.getAttribute("href")!).path);
}

/** The way back to the top: shown a screen down the page. Returns the way out. */
export function wayUp(host: HTMLElement): () => void {
  const corner = host.querySelector<HTMLElement>("[data-top]");
  if (!corner) return () => {};
  let frame = 0;
  const read = () => {
    frame = 0;
    const far = scrollY > innerHeight;
    corner.toggleAttribute("data-shown", far);
    corner.toggleAttribute("data-floor", far);
  };
  const later = () => {
    frame ||= requestAnimationFrame(read);
  };
  addEventListener("scroll", later, { passive: true });
  addEventListener("resize", later);
  read();
  return () => {
    removeEventListener("scroll", later);
    removeEventListener("resize", later);
    cancelAnimationFrame(frame);
  };
}
/** Up to the page's start, the keyboard with it. */
export function goUp(): void {
  scrollTo({ top: 0, behavior: reducesNow() ? "auto" : "smooth" });
  focusMain();
}

const tipped = new WeakSet<HTMLElement>();
/** Gives a control or words the server drew their tooltip as a pointer or the keyboard first reaches them: what the
    markup says of them, or an icon's name. */
export function tipAt(target: Element, event: Event, owner: Owner): void {
  const el = target.closest<HTMLElement>(
    "[data-tip], button[aria-label][data-icon], a[aria-label][data-icon]"
  );
  if (!el || tipped.has(el)) return;
  tipped.add(el);
  const text = (): TipText => {
    const [first = "", quiet = ""] = (el.dataset.tip ?? el.getAttribute("aria-label") ?? "").split(
      "\n\n"
    );
    return quiet ? { text: first, quiet } : first;
  };
  runWithOwner(owner, () => tooltip(text)(el));
  el.dispatchEvent(
    event.type === "focusin"
      ? new FocusEvent("focus")
      : new PointerEvent("pointerenter", { pointerType: (event as PointerEvent).pointerType })
  );
}
