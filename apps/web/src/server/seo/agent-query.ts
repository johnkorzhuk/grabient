/* A QUERY (RFC 10008) of the search for agents (agent-search.ts) as the GET that asks the same, which the pipeline
   answers in its place. Loaded with the first QUERY alone. */

/** The most a QUERY's body may hold: a search reads 100 characters, which no plain or JSON body needs more for. */
const BODY_MAX = 2048;

/** A QUERY of the search as the GET that asks the same: its words, a plain-text body or the `q` of a JSON one, as the
    address's `q`. Null for a body larger than any search's. */
export async function queryAsGet(request: Request): Promise<Request | null> {
  const body = await bodyText(request);
  if (body === null) return null;
  let words = body;
  if (/^application\/json\b/i.test(request.headers.get("Content-Type") ?? "")) {
    try {
      const { q } = JSON.parse(body) as { q?: unknown };
      words = typeof q === "string" ? q : "";
    } catch {
      words = "";
    }
  }
  const url = new URL(request.url);
  url.searchParams.set("q", words);
  const headers = new Headers(request.headers);
  headers.delete("Content-Type");
  headers.delete("Content-Length");
  return new Request(url, { method: "GET", headers });
}

/** A body as text, read no further than BODY_MAX bytes: null past them. */
async function bodyText(request: Request): Promise<string | null> {
  if (!request.body) return "";
  const decoder = new TextDecoder();
  let text = "";
  let size = 0;
  for await (const chunk of request.body.values()) {
    size += chunk.byteLength;
    if (size > BODY_MAX) return null;
    text += decoder.decode(chunk, { stream: true });
  }
  return text + decoder.decode();
}
