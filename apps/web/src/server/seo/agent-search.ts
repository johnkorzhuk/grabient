/* The search for agents: the public palette search answered in Markdown at /.well-known/search, the address and form
   Cloudflare's Search for Agents gives a site's search (developers.cloudflare.com/ai-search/how-to/search-for-agents),
   and the tags every page's head names it with. An agent asks with GET and its words in `q`, or with QUERY (RFC 10008)
   and its words as the body, which the pipeline answers as that GET (agent-query.ts). The answer itself
   (search/agents.ts) loads only with its route. */

/** Where an agent searches the site's palettes. */
export const AGENT_SEARCH_PATH = "/.well-known/search";
/** How many palettes the search answers unless asked, and at most: an MCP search's. */
export const AGENT_LIMIT = 12;
export const AGENT_LIMIT_MAX = 48;

/** The search's `agent:` tags, as a page's head carries them. */
export const agentSearchTags = (origin: string) =>
  Object.entries({
    instructions:
      "Search Grabient's color palettes and gradients by words, color codes or a palette's seed. The answer is Markdown with each palette's title, colors and address.",
    endpoint: `${origin}${AGENT_SEARCH_PATH}?q={query}`,
    method: "GET",
    documentation: `${origin}/llms.txt`
  }).map(([name, content]) => ({ name: `agent:${name}`, content }));
