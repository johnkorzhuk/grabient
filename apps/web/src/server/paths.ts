import { accountPage } from "../lib/links.ts";
import { AGENT_SEARCH_PATH } from "./seo/agent-search.ts";

/* The Worker's classes of address, by path without the language. A feature adding an address that fits one of them
   adds it here. */

const PRIVATE_API =
  /^\/api\/(auth(\/|$)|settings\/|likes(\/|$)|like-info$|like-counts$|saved$|contact$|me\/|search\/layers$|searched$|used$|client-error$|slow-press$)/;
const within = (path: string, prefix: string) => path === prefix || path.startsWith(`${prefix}/`);

/** Start's server functions, of which the app has none: Start answers any id there with a 500 and a logged error. */
export const serverFunctionPath = (path: string) => within(path, "/_serverFn");

/** One reader's data and pages: answered directly and never kept, framed only by the site itself. */
export const privatePath = (path: string) => PRIVATE_API.test(path) || accountPage(path);

/** The MCP server, the authorization server and the documents apps read to find them: answered directly. */
export const connectPath = (path: string) =>
  path === "/mcp" ||
  path.startsWith("/oauth/") ||
  within(path, "/.well-known/oauth-authorization-server") ||
  within(path, "/.well-known/oauth-protected-resource");

/** Where an app's request is read and answered, and the newsletter's unsubscribe address, which names an account:
    never framed, never kept, never named in a Referer. */
export const consentPath = (path: string) =>
  path === "/connect" || path.startsWith("/oauth/") || within(path, "/unsubscribe");

/** Answered directly, never through the edge cache: the list API reads its own data cache, and the build probe, a
    random palette and the search's status are new on every ask. */
export const uncachedPath = (path: string) =>
  path === "/api/palettes" ||
  path === "/api/build" ||
  path === "/random" ||
  /^\/random\.(svg|png|css|json|tokens\.json|ase|gpl|grd)$/.test(path) ||
  // a clip answers a player's ranges itself, from R2 (images/video.ts)
  /^\/[^/]+\.mp4$/.test(path) ||
  path === "/api/search/status";

/** The search's JSON, at each of its addresses. */
export const searchJsonPath = (path: string) =>
  /^\/(?:api\/search\.json|api\/palettes\/search|(?:search|palettes)\/.+\.json)$/.test(path);

/** The home, the public palette and collections lists, every search, and the answers that hold them: each read the edge
    cache does not hold runs the search or reads the database, so an address may make sixty a minute (pipeline.ts). The
    list API, which the edge never holds, counts every read. A palette's facts read what its page reads, which nothing
    counts, and a reader resting on a list's cards asks for many. */
export const listingPath = (path: string) =>
  /^\/(?:(?:palettes|collections)(?:\/rising(?:\/[^/]+)?)?)?$/.test(path) ||
  path === "/api/hot" ||
  path === "/api/groups" ||
  path === "/api/palettes" ||
  path === "/api/collections" ||
  path === AGENT_SEARCH_PATH ||
  searchJsonPath(path);

/** Where a route takes another method than GET and HEAD: the API, the MCP and authorization servers, and the documents
    apps read. Start renders a page for any other address whatever the method (pipeline.ts). */
export const methodsPath = (path: string) =>
  within(path, "/api") || connectPath(path) || within(path, "/.well-known");

const PUBLIC_API =
  /^\/api\/(og|png|palette|hot$|search\.json$|search-suggestions$|collections(\/[^/]+)?$)/;

/** A file or an answer any site may fetch from a page of its own (CORS). */
export const publicFile = (path: string) =>
  /\.(png|svg|css|json|md|ase|gpl|grd)$/.test(path) ||
  path === "/mcp/server-card" ||
  path === AGENT_SEARCH_PATH ||
  PUBLIC_API.test(path);
