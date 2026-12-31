import { isServer } from "@solidjs/web";
import type { pageHead } from "./page-meta.ts";

/* A route's head as the router asks for it. The server words every head (page-meta.ts). The browser finds the first
   page's own in the document, as the server wrote it, and asks for the code that words heads only once a move leads to
   a page whose document it did not read, so no page loads it to say what its document says already. */

export type Head = ReturnType<typeof pageHead> & { styles?: { children: string }[] };

/** The page's own tags in a document's head, in the form a route says them: the frame's own (the icons, the fonts, the
    viewport) are the root's to say on every page. */
export function headOf(document: Document): Head {
  const head: Head = { meta: [{ title: document.title }], links: [] };
  for (const tag of document.head.querySelectorAll<HTMLElement>("[data-dh]")) {
    const said = (name: string) => tag.getAttribute(name) ?? "";
    const content = said("content");
    if (tag.localName === "meta") {
      const name = tag.getAttribute("name");
      head.meta.push(name ? { name, content } : { property: said("property"), content });
    } else if (tag.localName === "style") {
      head.styles = [...(head.styles ?? []), { children: tag.textContent }];
    } else if (tag.localName === "script" && said("type") === "application/ld+json") {
      head.meta.push({ "script:ld+json": JSON.parse(tag.textContent) });
    } else if (tag.localName === "link") {
      const rel = said("rel");
      const href = said("href");
      if (rel === "canonical") head.links.push({ rel, href });
      else if (rel === "alternate" && tag.hasAttribute("hreflang"))
        head.links.push({ rel, hreflang: said("hreflang"), href });
      else if (rel === "alternate" && said("type") === "text/markdown")
        head.links.push({ rel, type: said("type"), href, title: said("title") });
    }
  }
  return head;
}

let first: Head | null = null;
/** The head of the page the document opened on, as the server wrote it. */
export const firstHead = (): Head => {
  first ??= headOf(document);
  return first;
};

let moving = false;
/** The first page's head is told: every head from now on is a move's (client.tsx). */
export const headsMove = (): void => {
  moving = true;
};

/** Whether heads are a move's by now, and no longer the document's own. */
export const headsMoving = (): boolean => moving;

/** A route's head by the function that words it, asked for with the first move. */
export const later =
  <At>(word: (at: At) => Promise<object> | object) =>
  (at: At): Promise<object> | object =>
    isServer || moving ? word(at) : firstHead();

/** The head of one of the site's own pages, with what else its document needs before it is drawn. */
export const pageHeadOf = (page: Parameters<typeof pageHead>[0], extra: object = {}) =>
  later(async () => ({ ...(await import("./page-meta.ts")).pageHead(page), ...extra }));
