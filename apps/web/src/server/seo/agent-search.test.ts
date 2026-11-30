import { expect, test } from "vitest";
import { queryAsGet } from "./agent-query.ts";
import { AGENT_SEARCH_PATH, agentSearchTags } from "./agent-search.ts";

test("every page's head names the search as Cloudflare's Search for Agents names a site's", () => {
  expect(agentSearchTags("https://grabient.com")).toEqual([
    {
      name: "agent:instructions",
      content:
        "Search Grabient's color palettes and gradients by words, color codes or a palette's seed. The answer is Markdown with each palette's title, colors and address."
    },
    { name: "agent:endpoint", content: "https://grabient.com/.well-known/search?q={query}" },
    { name: "agent:method", content: "GET" },
    { name: "agent:documentation", content: "https://grabient.com/llms.txt" }
  ]);
});

test("a QUERY of the search is the GET that asks the same, its words a plain-text body or JSON's q", async () => {
  const query = (body: string, type: string) =>
    queryAsGet(
      new Request(`https://grabient.test${AGENT_SEARCH_PATH}?limit=5`, {
        method: "QUERY",
        body,
        headers: { "Content-Type": type, Accept: "text/markdown" }
      })
    );
  const plain = await query("warm sunset", "text/plain; charset=utf-8");
  expect(plain?.method).toBe("GET");
  expect(plain?.url).toBe("https://grabient.test/.well-known/search?limit=5&q=warm+sunset");
  expect(plain?.headers.get("Accept")).toBe("text/markdown");
  expect(plain?.headers.has("Content-Type")).toBe(false);
  const words = async (body: string, type: string) =>
    new URL((await query(body, type))?.url ?? "https://x.invalid").searchParams.get("q");
  expect(await words(JSON.stringify({ q: "ocean 🌊" }), "application/json")).toBe("ocean 🌊");
  // JSON that is none, or holds no words, asks with none, which the answer meets with how to ask
  expect(await words("{nope", "application/json")).toBe("");
  expect(await words(JSON.stringify({ q: 7 }), "application/json")).toBe("");
  // a body larger than any search's is refused, read no further than that
  expect(await query("a".repeat(2049), "text/plain")).toBeNull();
  expect(await query("a".repeat(2048), "text/plain")).not.toBeNull();
});
