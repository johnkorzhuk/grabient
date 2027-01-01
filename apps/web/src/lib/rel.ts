import { decodePalette } from "@grabient/engine/codec.ts";
import { DEFAULT_LOCALE, isPagePath, locale, splitLocale } from "@grabient/i18n";
import { DEFAULT_FRAME } from "./orders.ts";

/* Which of the site's addresses a search engine keeps, as far as the address says, and so how a link to one is marked.
   It stands apart from what a page says of itself (page-meta.ts), which only a page being named needs. */

/** The one origin search engines index. Staging, every Preview and local development say noindex. */
export const PRODUCTION_ORIGIN = "https://grabient.com";
/** Grabient's code. */
export const GITHUB_REPO = "https://github.com/johnkorzhuk/grabient";

/* The site's own pages the index keeps: in every language where their words are translated for it, else in English.
   The rest (sign-in, Settings, an app's consent) are kept out. page-meta.test.ts holds this to what the pages say of
   themselves. */
const FIXED: Readonly<Record<string, "every" | "english" | "none">> = {
  "/gradient-generator": "every",
  "/about": "every",
  "/bindings": "every",
  "/mcp-server": "every",
  "/contact": "every",
  "/newsletter": "english",
  "/privacy": "english",
  "/terms": "english",
  "/login": "none",
  "/connect": "none",
  "/unsubscribe": "none",
  "/settings": "none"
};

/** Whether production indexes the page a link of the site's leads to, as far as its address says: what pageMeta
    decides from a page's kind, language, order, words and page number. A collection reads in English and in
    `languages`, the others its facts name; where those are unknown it is taken as read in every one, as most of
    Grabient's are. What only a page's data knows, a search the vocabulary cannot read or a page past the last, the page
    says itself. Files are no pages to index. */
export function indexedAddress(address: string, languages?: readonly string[]): boolean {
  const url = new URL(address, PRODUCTION_ORIGIN);
  const { locale: language, path } = splitLocale(url.pathname);
  if (!isPagePath(path)) return false;
  const english = language === DEFAULT_LOCALE;
  const words = !!url.searchParams.get("q");
  const [first = "", second, third] = path.slice(1).split("/");
  if (path === "/") return !words && !(Number(url.searchParams.get("page")) > 1);
  if (first === "palettes" || first === "collections") {
    if (second === "saved" || (third !== undefined && third !== DEFAULT_FRAME)) return false;
    /* a search is the palettes' own, in English and in the popular order: the rest repeat it. A search by a palette
       is none, as pageMeta says */
    const byPalette = !!decodePalette(url.searchParams.get("q") ?? "");
    return !words || (first === "palettes" && !second && english && !byPalette);
  }
  const fixed = FIXED[`/${first}`];
  if (fixed) return fixed === "every" || (english && fixed === "english");
  if (decodePalette(first)) return english && !second;
  /* a collection: one under an account is its owner's alone, and its Rising order is its page again */
  if (first.startsWith("@") || second) return false;
  return english || !languages || languages.includes(language);
}
/** The same for a palette's page in the reader's language, where a card's link leads: a palette is read in English
    alone. Said of every card a list draws, without its address read again. */
export const relToPalette = (): string | undefined =>
  locale() === DEFAULT_LOCALE ? undefined : "nofollow";
/** A link's rel: nofollow where production keeps the page it leads to out of the index (indexedAddress). */
export const relTo = (href: string, languages?: readonly string[]): string | undefined =>
  indexedAddress(href, languages) ? undefined : "nofollow";
