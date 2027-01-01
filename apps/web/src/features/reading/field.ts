import { localHref, t } from "@grabient/i18n";
import type { AnyRouter } from "@tanstack/solid-router";
import { onSettled } from "solid-js";
import { searchOf } from "../../lib/route.ts";
import { inOrder, inView, type ListView, viewParams } from "../list/appearance.ts";
import { askSearch, searched } from "../search/asked.ts";
import { byFinger, noteSearched, wordsOf } from "./frame.ts";
import { loadTyped } from "./parts.ts";
import { openFrom, searchPageAt } from "./place.ts";
import type { StillTags } from "./typed.tsx";

/* The search field as the server drew it, answered where it stands, so a reader's caret, their keyboard and what they
   have typed are never taken from them: Enter searches, the clear press lets go of the words, and the reading of what
   was typed (a palette, a link, exported JSON) loads as the field is first reached. The row under it is redrawn with
   the searches that answer what is typed by its own component (typed.tsx). A picture is the live page's to read: the
   file picked, dropped or pasted here is handed to its field. */

/** The address that searches words on the page a reader is on, in the page's view or the one a pasted link draws in. */
export const searchTo =
  (router: AnyRouter, view: () => ListView) =>
  (words: string, linked?: URLSearchParams): string => {
    const { pathname, search } = router.state.location;
    const said = Object.fromEntries(
      Object.entries(viewParams(view())).filter(([, value]) => value !== undefined)
    );
    const { limit } = search as { limit?: string };
    return localHref(
      pathname +
        searchOf(
          inOrder(limit ? { limit } : {}, {
            q: words || undefined,
            ...(linked ? Object.fromEntries(linked) : {}),
            ...said
          })
        )
    );
  };

export function createStillField(o: {
  host: HTMLElement;
  router: AnyRouter;
  say: (message: string, error?: boolean) => void;
  view: () => ListView;
  words: () => string;
  wake: () => Promise<void>;
  /** the row under the field, alive */
  tags: () => Promise<StillTags | null>;
}): void {
  const form = o.host.querySelector("search form");
  const input = form?.querySelector<HTMLInputElement>('input[type="search"]');
  if (!form || !input) return;
  const [picture, clear] = [...form.querySelectorAll<HTMLButtonElement>("button")].slice(-2) as [
    HTMLButtonElement,
    HTMLButtonElement
  ];
  const reading = () => loadTyped();

  const to = searchTo(o.router, o.view);
  const go = (href: string) => void o.router.navigate({ href });
  const search = (href: string, asked = input.value) => {
    // none leaves for the page they are on
    if (new URL(href, location.href).href !== location.href) noteSearched(input, asked, href);
    searched(wordsOf(href));
    go(href);
  };

  /* the presses at the field's end follow what it holds, as its own component has them */
  const dress = () => {
    const filled = input.value !== "";
    for (const [press, idle] of [
      [picture, filled],
      [clear, !filled]
    ] as const) {
      press.toggleAttribute("data-idle", idle);
      press.tabIndex = idle ? -1 : 0;
      if (idle) press.setAttribute("aria-hidden", "true");
      else press.removeAttribute("aria-hidden");
    }
    if (filled) input.dir = "auto";
    else input.removeAttribute("dir");
  };

  const submit = async (counted: boolean) => {
    const text = input.value;
    const wanted = askSearch();
    const typing = await reading().catch(() => null);
    if (!wanted()) return;
    // with no code to read them by, the words are searched as they stand
    if (!typing) return search(to(text.trim()), text);
    const page = searchPageAt(o.router);
    const read = await typing.readTyped(text, counted ? page : null);
    if (input.value !== text || !wanted()) return;
    if ("error" in read) return o.say(t(read.error), true);
    o.say("");
    if ("open" in read) return go(read.open);
    if (page === "collections") {
      // a title typed out opens its collection
      const slug = await typing.titled(o.router.options.context.queryClient, read.words);
      if (!wanted()) return;
      if (slug) return go(localHref(inView(openFrom(o.router, slug), o.view())));
    }
    search(to(read.words, read.view), text);
  };
  let before = input.value;
  const typed = () => {
    const text = input.value;
    const was = before;
    before = text;
    dress();
    o.say("");
    if (!text.trim() && o.words()) return search(to(""));
    reading()
      .then(({ arrivedWhole }) => {
        if (input.value !== text) return;
        if (arrivedWhole(text, was)) {
          if (byFinger()) input.blur();
          return void submit(false);
        }
        return o.tags().then(row => row?.answer(text));
      })
      // the field still searches at Enter
      .catch(() => {});
  };

  onSettled(() => {
    const stop = new AbortController();
    const on = { signal: stop.signal };
    form.addEventListener(
      "submit",
      e => {
        e.preventDefault();
        void submit(true);
        // a phone's keyboard stands over the answers until the field lets it go
        if (byFinger()) input.blur();
      },
      on
    );
    input.addEventListener("focus", () => void reading().catch(() => {}), on);
    input.addEventListener(
      "input",
      e => {
        if (!(e as InputEvent).isComposing) typed();
      },
      on
    );
    input.addEventListener("compositionend", typed, on);
    clear.addEventListener(
      "click",
      () => {
        input.value = "";
        typed();
        input.focus();
      },
      on
    );
    const picker = form.querySelector<HTMLInputElement>('input[type="file"]');
    const take = async (e: Event, files: FileList | null | undefined) => {
      const file = [...(files ?? [])].find(one => one.type.startsWith("image/"));
      if (!file) return;
      e.preventDefault();
      // the same picture picked again is a picture picked
      if (picker) picker.value = "";
      await o.wake();
      const next = document.querySelector<HTMLInputElement>('main search input[type="file"]');
      // a page that could not wake says so, and its own field reads none
      if (!next || next === picker) return;
      const handed = new DataTransfer();
      handed.items.add(file);
      next.files = handed.files;
      next.dispatchEvent(new Event("change", { bubbles: true }));
    };
    picture.addEventListener("click", () => picker?.click(), on);
    picker?.addEventListener("change", e => void take(e, picker.files), on);
    input.addEventListener("paste", e => void take(e, e.clipboardData?.files), on);
    form.addEventListener("drop", e => void take(e, (e as DragEvent).dataTransfer?.files), on);
    form.addEventListener(
      "dragover",
      e => {
        if ((e as DragEvent).dataTransfer?.types.includes("Files")) e.preventDefault();
      },
      on
    );
    /* a page returned to holds its address's words again, and a reader who typed before the page started is answered */
    if (o.host.dataset.left !== undefined) input.value = before = o.words();
    else if (input.value !== o.words()) typed();
    dress();
    return () => {
      o.host.dataset.left = "";
      stop.abort();
    };
  });
}
