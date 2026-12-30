import { getRequestEvent, isServer } from "@solidjs/web";
import { BROWSER_ONLY, TRACKING_PARAM } from "./links.ts";

/* What every page route shares: its search back in the words of its address, which a page reads as the Worker made it
   canonical, the part of it a page's document is drawn from, and the status a page that renders answers with. */

/* On the server a request's search object never changes, and a page asks for its words with every card. In the browser
   the router hands out one that does. */
const written = new WeakMap<Record<string, unknown>, string>();

/** The router's search object as the address wrote it. */
export function searchOf(search: Record<string, unknown>): string {
  if (!isServer) return writeSearch(search);
  let query = written.get(search);
  if (query === undefined) {
    query = writeSearch(search);
    written.set(search, query);
  }
  return query;
}
function writeSearch(search: Record<string, unknown>): string {
  const params = new URLSearchParams();
  for (const [name, value] of Object.entries(search)) {
    const one = Array.isArray(value) ? value[0] : value;
    if (one !== undefined) params.set(name, typeof one === "string" ? one : JSON.stringify(one));
  }
  const query = params.toString().replace(/=(?=&|$)/g, "");
  return query ? `?${query}` : "";
}

/** The router's search as the server draws a page from it: without a landing's campaign tags, which the Worker takes
    off before the app reads the address, and without the browser's own words (the selection, an editor's locks),
    which the edge leaves out of a page's key. In the address's own order, for the page's document to be asked for by. */
export const askedSearch = (search: Record<string, unknown>): Record<string, unknown> =>
  Object.fromEntries(
    Object.entries(search).filter(
      ([name]) => !BROWSER_ONLY.includes(name) && !TRACKING_PARAM.test(name)
    )
  );
/** The same search as a page is known by. A route's loaderDeps read this alone, so the match a document carries is the
    match the browser finds at every address the edge serves that document for, and hydration claims the page. The names
    stand in one order whatever the address's: a crawler that runs scripts can stand at a query in another order than
    the site's own (server/pipeline.ts), and a match told apart by the order would read the whole page again. */
export const drawnSearch = (search: Record<string, unknown>): Record<string, unknown> =>
  Object.fromEntries(Object.entries(askedSearch(search)).sort(([a], [b]) => (a < b ? -1 : 1)));

/** The status the page answers with when it is no 200, said as it renders on the server (server.ts answers with it):
    a list past its end, a private or missing collection, a search an allowance cut short. Its words stay on screen. */
export function answerWith(status: number | undefined): void {
  if (!isServer || !status) return;
  const event = getRequestEvent();
  if (event) event.locals.status = status;
}
