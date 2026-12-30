/* The line under a still page that says what happened (ui/Status.tsx), as the page's own components have it: of all that
   has something to say, the one the reader waits for. The next page is on its way; why no more of the list came; what a
   press did or could not do; more is on its way. With none of them it says what the server drew there, that a search
   found nothing or that a page is past its list's end, which stands until something else is said. */

type Who = "moving" | "list" | "press" | "more";

/** What a page's line says at rest: the server's words, and whether they are a failure's. */
export interface Rest {
  words: readonly Node[];
  error: boolean;
}

/** The way to say something on a page's line, for one of them and over what it said before; "" lets it go. The page keeps
    what its line says at rest. */
export function createLine(line: HTMLElement | null, page: { rest?: Rest }) {
  page.rest ??= {
    words: [...(line?.childNodes ?? [])],
    error: !!line?.hasAttribute("data-error")
  };
  const { rest } = page;
  const said: Partial<Record<Who, { words: readonly [string]; error: boolean }>> = {};
  const write = () => {
    const { words, error } = said.moving ?? said.list ?? said.press ?? said.more ?? rest;
    line?.setAttribute("role", error ? "alert" : "status");
    line?.toggleAttribute("data-error", error);
    line?.replaceChildren(...words);
  };
  // a page returned to may have been left as it said something
  if (line?.firstChild !== rest.words[0]) write();
  return (who: Who, message: string, error = false): void => {
    if (message === (said[who]?.words[0] ?? "")) return;
    said[who] = message ? { words: [message], error } : undefined;
    write();
  };
}
