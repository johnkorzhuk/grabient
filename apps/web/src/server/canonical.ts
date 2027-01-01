import { canonicalSeedAddress } from "../features/editor/address.ts";
import { canonicalGallery } from "../features/gallery/address.ts";
import { FIXED_PAGES, GENERATOR, GENERATOR_NAMES } from "../lib/links.ts";
import { collectionRules } from "./collections/routing.ts";
import { legacyRedirect, legacySeed } from "./seo/legacy.ts";

/* One address per page. Before any cache is read, the Worker asks these rules for the canonical form of a page's
   address (path and query, without the language) and answers 301 to it in the request's language, so a junk or old
   query string never fills the cache and every link people share leads to one place.

   Each feature adds the rule for the addresses it owns, ahead of the ones it must win over: old grabient.com links
   from the legacy maps lead, since an old id reads to every later rule as words; then a seed's canonical form and
   view, and the lists' query forms (order, defaults, out-of-range values). A rule answers null for an address it does
   not know; the first that answers wins. */

/** The canonical form of `address` ("/path?query"), or null when this rule leaves it alone. */
export type CanonicalRule = (address: string) => string | null;

/** A page whose query changes nothing the server draws stands at its path alone: the edge keeps it by its path, and
    the frame around it reads the words a list is searched by. The gradient generator's other names lead to it, ahead of
    the search their words would be. */
const fixedPage: CanonicalRule = address => {
  const path = address.split("?", 1)[0] ?? address;
  if (GENERATOR_NAMES.includes(path.slice(1))) return GENERATOR;
  return FIXED_PAGES.has(path) ? path : null;
};

/** grabient.com's palettes like an old palette (/palettes/{old id}): the palettes like the keyframe palette the maps
    hold for it, which a search reads by its seed. */
const oldSimilar: CanonicalRule = address => {
  const at = address.indexOf("?");
  const raw = /^\/palettes\/([^/]+)$/.exec(at < 0 ? address : address.slice(0, at))?.[1];
  let id = raw;
  try {
    id = raw && decodeURIComponent(raw);
  } catch {
    // read as it came
  }
  const seed = id ? legacySeed(id) : null;
  return seed ? canonicalGallery(`/palettes/${seed}${at < 0 ? "" : address.slice(at)}`) : null;
};

const RULES: readonly CanonicalRule[] = [
  legacyRedirect,
  fixedPage,
  canonicalSeedAddress,
  oldSimilar,
  canonicalGallery,
  ...collectionRules
];

/** The address a page request should be redirected to, or null when it is canonical already. */
export function canonicalRedirect(address: string, rules = RULES): string | null {
  for (const rule of rules) {
    const canonical = rule(address);
    if (canonical !== null) return canonical === address ? null : canonical;
  }
  return null;
}

/** Whether two addresses are one page's, the parameters of their queries alone in another order. */
export function sameButOrder(a: string, b: string): boolean {
  const read = (address: string) => {
    const at = address.indexOf("?");
    const pairs = [...new URLSearchParams(at < 0 ? "" : address.slice(at))];
    return JSON.stringify([at < 0 ? address : address.slice(0, at), pairs.map(String).sort()]);
  };
  return read(a) === read(b);
}
