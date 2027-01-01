import { isSeed } from "../features/editor/address.ts";

/* A page by its kind, as the site's counts name it: the Worker's visits (server/visits/visits.ts) and the slowest
   presses a page reports (app/slow-press.ts) say the same word for the same page, so the two are read side by side. A
   kind never holds an address: a palette, a collection and an account's page are each told as what they are. */

const SLUG = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
/** The pages named by their first segment. */
const NAMED_PAGES = [
  "about",
  "bindings",
  "connect",
  "contact",
  "gradient-generator",
  "login",
  "mcp-server",
  "newsletter",
  "privacy",
  "settings",
  "terms",
  "unsubscribe"
] as const;
const NAMED: ReadonlySet<string> = new Set(NAMED_PAGES);

/** Every kind a page has. */
export const PAGE_KINDS = [
  "home",
  "search",
  "saved",
  "rising",
  "palettes",
  "collections",
  "collection",
  "palette",
  "editor",
  ...NAMED_PAGES,
  "other"
] as const;

/** A page by its kind: a list, a search, a palette, a collection, the editor, or a page by its own name. `path` is
    without its language. */
export function pageKind(path: string, query: URLSearchParams): string {
  const [first = "", second = "", ...more] = path.slice(1).split("/");
  const list = !first || first === "palettes" || first === "collections";
  if (list && query.has("q")) return "search";
  if (!first) return "home";
  if (first === "palettes" || first === "collections") {
    if (second === "saved") return "saved";
    if (first === "palettes") return second === "rising" ? "rising" : "palettes";
    return "collections";
  }
  if (NAMED.has(first)) return first;
  if (first.startsWith("@")) return "collection";
  if (more.length) return "other";
  if (second === "edit") return "editor";
  if (second && second !== "rising") return "other";
  // a collection may be named like a seed (/kingfisher-blue): a seed is one that decodes
  return isSeed(first) ? "palette" : SLUG.test(first) ? "collection" : "other";
}
