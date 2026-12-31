import { locale, localizePath, splitLocale } from "@grabient/i18n";
import { isServer } from "@solidjs/web";
import { QueryClientProvider } from "@tanstack/solid-query";
import { createRouter, defaultStringifySearch } from "@tanstack/solid-router";
import { ErrorPage } from "./app/ErrorPage.tsx";
import { createQueryClient } from "./lib/query.ts";
import { routeTree } from "./routeTree.gen.ts";

/* A page a link opened starts at its top, and one its reader has scrolled by the time the app has drawn stays where they
   are: the router would bring it to the top. A reload and a page returned to are the router's to place, and so is every
   move after the first page. */
let placed = false;
function readerScrolled(): boolean {
  if (placed) return false;
  placed = true;
  const [load] = performance.getEntriesByType("navigation") as PerformanceNavigationTiming[];
  const scrolled = load?.type === "navigate" && scrollY > 0;
  /* the router keeps for a reload the depths it saw scrolled to since the page was drawn, which this was not: told of
     it now, it has the reader's place */
  if (scrolled) document.dispatchEvent(new Event("scroll"));
  return scrolled;
}

/** Called once per request on the server and once in the browser. The QueryClient rides in the route context, so a
    loader fills the cache the page then reads, and QueryClientProvider carries the server's cache into the document. */
export function getRouter() {
  const queryClient = createQueryClient();
  return createRouter({
    routeTree,
    context: { queryClient },
    /* Routes are addresses without the language: the router takes the prefix off what it reads and puts the page's
       language on every address it writes, links and redirects included. */
    rewrite: {
      input: ({ url }) => {
        url.pathname = splitLocale(url.pathname).path;
        return url;
      },
      output: ({ url }) => {
        url.pathname = localizePath(url.pathname, locale());
        return url;
      }
    },
    /* A parameter that is a word alone, `?selection`, keeps that form in the browser, in the address bar and on every
       navigation. On the server the router writes `selection=`, as Start reads a request's query: it redirects a
       request to its own writing of the address, and the bare word there would redirect the request to itself. */
    stringifySearch: search =>
      isServer
        ? defaultStringifySearch(search)
        : defaultStringifySearch(search).replace(/=(?=&|$)/g, ""),
    defaultPreload: "intent",
    /* The router keeps no page it has left, nor one read ahead of a press: each route is asked again as it is entered,
       and answers from the stores that know what is fresh, the query cache for data and the pages this tab keeps
       (features/reading/reading.ts) */
    defaultPreloadStaleTime: 0,
    defaultGcTime: 0,
    defaultPreloadGcTime: 0,
    scrollRestoration: () => isServer || !readerScrolled(),
    defaultErrorComponent: ErrorPage,
    Wrap: props => <QueryClientProvider client={queryClient}>{props.children}</QueryClientProvider>
  });
}

declare module "@tanstack/solid-router" {
  interface Register {
    router: ReturnType<typeof getRouter>;
  }
}
