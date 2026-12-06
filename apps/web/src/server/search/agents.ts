import { EFFECT_WORDS } from "@grabient/engine/effect.ts";
import { plain } from "@grabient/engine/markdown.ts";
import { colorFacts } from "@grabient/engine/named-colors.ts";
import { styleWords } from "@grabient/engine/view.ts";
import { queryColor } from "@grabient/search/colors.ts";
import { QUERY_MAX } from "@grabient/search/text.ts";
import type { Env } from "@grabient/server/env.ts";
import { lookKind } from "../../features/editor/look.ts";
import { NO_STORE, PAGE, TEXT } from "../../lib/cache.ts";
import { cardsOf } from "../mcp/listed.ts";
import { AGENT_LIMIT, AGENT_LIMIT_MAX, AGENT_SEARCH_PATH } from "../seo/agent-search.ts";
import { publicOrigin } from "../seo/site.ts";
import { AGENT_DATA } from "../seo/text.ts";
import { agentSearchInput, statusOf, waitOf } from "./routes.ts";
import { likedAnswer, type SearchItem, type SearchResult, searchPalettes } from "./search.ts";
import type { Background } from "./snapshot.ts";

/* The search for agents at /.well-known/search (seo/agent-search.ts): the public search, run as the search JSON runs
   it, answered in Markdown. Each palette is the card the MCP's search answers for it, under its title on Grabient, with
   its colors, its likes, its page and its picture. Without words the answer says how to ask. */

type Card = Awaited<ReturnType<typeof cardsOf>>[number];

const code = (text: string) => `\`${text}\``;
const words = (list: readonly string[]) => list.map(plain).join(", ");

/** A palette as a row: its title linking to its page, how it is drawn, its colors, its likes, and its picture, which
    plays the look its address plays as that look's first frame. */
function row(origin: string, card: Card, item: SearchItem | undefined, i: number): string {
  const effect = lookKind(item?.look);
  const likes = item?.likes ?? 0;
  const liked = likes ? `, ${likes.toLocaleString("en-US")} ${likes === 1 ? "like" : "likes"}` : "";
  const picture = card.url.replace(`${origin}/${card.seed}`, `${origin}/${card.seed}.png`);
  return `${i + 1}. [${plain(card.title)}](${card.url}): ${effect ? EFFECT_WORDS[effect] : styleWords(card.style)}, ${card.colors.map(code).join(" ")}${liked}. [PNG](${picture})`;
}

/** What the answer says of a search that found no palettes, by why. */
function nothing(result: SearchResult): string {
  if (result.limited) return result.message ?? "Too many searches. Try again in a moment.";
  if (result.tier === "unavailable") return "The search is unavailable. Try again in a moment.";
  if (result.tier === "account")
    return "The search read none of these words. It reads colors, moods, scenes, seasons and uses in 20 languages, color codes and a palette's seed.";
  return "No palettes answer these words.";
}

/** The answer to a search: its palettes, the best first, what it made of the words, and where to read more. */
function answerText(
  origin: string,
  result: SearchResult,
  cards: readonly Card[],
  cut: boolean,
  limit: number
): string {
  const query = result.query;
  const q = encodeURIComponent(query);
  const color = result.tier === "similar" ? null : colorFacts(queryColor(query));
  const { phrases, unread, excluded } = result.read;
  const items = new Map(result.items.map(item => [item.kseed, item]));
  const more = result.total > cards.length && limit < AGENT_LIMIT_MAX;
  const liked = likedAnswer(result);
  return `# Palettes for "${plain(query)}"

${
  cards.length
    ? `${liked ? `These words name no color, mood or theme, so ${cards.length === 1 ? "this is" : "these are"} the` : "The"} ${cards.length === 1 ? "palette" : `${cards.length} palettes`} on Grabient ${result.tier === "similar" ? "most like this one" : liked ? "that people like most" : `that best ${cards.length === 1 ? "answers" : "answer"} these words`}, of ${result.total} found. Each title links to the palette's page, which opens it in the editor. Its colors are hex codes: the ones a gradient blends between, or a palette's bands.`
    : nothing(result)
}
${cut ? `\nThe words were cut to their first ${QUERY_MAX} characters, as many as a search reads.\n` : ""}${
  color
    ? `\nColor: ${color.name ? `${plain(color.name)}, ` : ""}${[color.hex, color.rgb, color.hsl, color.oklch].map(code).join(" ")}\n`
    : ""
}${phrases.length ? `\nRead: ${words(phrases)}\n` : ""}${unread.length ? `\nNot read: ${words(unread)}\n` : ""}${
  excluded.length
    ? `\nThe search cannot leave out what follows no, not or without: ${words(excluded)}\n`
    : ""
}${cards.length ? `\n${cards.map((card, i) => row(origin, card, items.get(card.seed), i)).join("\n")}\n` : ""}
## More

${more ? `- [More of this search](${origin}${AGENT_SEARCH_PATH}?q=${q}&limit=${AGENT_LIMIT_MAX})\n` : ""}- [This search for a person](${origin}/palettes?q=${q})
- [This search as JSON](${origin}/api/search.json?query=${q}&limit=${AGENT_LIMIT_MAX})
- A palette's facts, CSS and files: \`${origin}/{seed}.md\` or \`.json\`
- [Guide for agents](${origin}/llms.txt)
`;
}

/** How to ask, the answer to the address without words. */
const usage = (origin: string) => `# Search Grabient's palettes

\`${origin}${AGENT_SEARCH_PATH}\` searches Grabient's color palettes and gradients and answers in Markdown: each palette's title, colors, likes, page and picture, the best first.

## Usage

\`\`\`sh
curl '${origin}${AGENT_SEARCH_PATH}?q=warm%20sunset'
\`\`\`

- \`q\`: words in any language (a color, a mood, a scene, a season or a use), color codes such as \`#ff7a59\` or \`rgb(255 122 89)\`, or a palette's seed or address for the palettes most like it. A search reads ${QUERY_MAX} characters at most.
- \`limit\`: how many palettes, 1 to ${AGENT_LIMIT_MAX}, ${AGENT_LIMIT} unless asked.
- A QUERY request asks the same with the words as its body, as plain text or as JSON: \`{"q": "warm sunset"}\`.

[Guide for agents](${origin}/llms.txt)
`;

const markdown = (
  body: string,
  status: number,
  cache: Record<string, string>,
  more: Record<string, string> = {}
) =>
  new Response(body, {
    status,
    headers: {
      ...cache,
      ...AGENT_DATA,
      "Content-Type": "text/markdown; charset=utf-8",
      ...more
    }
  });

/** The search for agents' answer. It runs only when the edge holds no copy, a miss the pipeline has counted against
    the address, as the search JSON's does. */
export async function agentSearchResponse(
  request: Request,
  env: Env,
  ctx?: Background
): Promise<Response> {
  const origin = publicOrigin(env, request);
  const { query, cut, refused, limit } = agentSearchInput(new URL(request.url).searchParams);
  if (refused)
    return markdown(
      `# Search Grabient's palettes\n\nThe search reads 1 to ${QUERY_MAX} characters of words, color codes or a palette's seed, and found none here it can read.\n\n[How to ask](${origin}${AGENT_SEARCH_PATH})\n`,
      400,
      NO_STORE
    );
  if (query === null) return markdown(usage(origin), 200, TEXT);
  const result = await searchPalettes(env, query, { request, ctx, limit });
  const cards = await cardsOf({ env, origin }, result.items, () => ({}));
  const status = statusOf(result);
  return markdown(
    answerText(origin, result, cards, cut, limit),
    status,
    status === 200 && !result.unkept ? PAGE : NO_STORE,
    {
      ...waitOf(result),
      Link: `<${origin}/palettes?q=${encodeURIComponent(query)}>; rel="alternate"; type="text/html"`
    }
  );
}
