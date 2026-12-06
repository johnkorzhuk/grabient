import { expect, test } from "vitest";
import { agentSearchResponse as answer } from "./agents.ts";
import { fakeAi, galleryDb, refusing, searchEnv } from "./testing.ts";

const ask = (query: string, headers: Record<string, string> = {}) =>
  new Request(`https://grabient.test/.well-known/search${query}`, {
    headers: { "CF-Connecting-IP": "192.0.2.77", ...headers }
  });
/** A palette's row: its title linking to its page, how it is drawn, its colors, its likes, and its picture. */
const ROW =
  /^(\d+)\. \[[^\]]+\]\(https:\/\/grabient\.test\/(k[\w-]+)(\?[^)]*)?\): ([a-z ]+), ((?:`#[0-9a-f]{6}` ?)+)(, [\d,]+ likes?)?\. \[PNG\]\(https:\/\/grabient\.test\/(k[\w-]+)\.png(\?[^)]*)?\)$/;
const rows = (text: string) => text.split("\n").flatMap(line => ROW.exec(line) ?? []);

test("words of form alone are answered with the palettes people like most, and the answer says so", async () => {
  const liked = ["kSPTe3fwAsOk8vq", "kUa4PZZb3QfsDv-Ug7_g", "kSS2vGgABJkyrym"];
  const response = await answer(
    ask("?q=gradients&limit=3"),
    searchEnv({ DB: galleryDb(undefined, liked) })
  );
  expect(response.status).toBe(200);
  const text = await response.text();
  expect(
    text.startsWith(
      '# Palettes for "gradients"\n\nThese words name no color, mood or theme, so these are the 3 palettes on Grabient that people like most, of 3 found.'
    )
  ).toBe(true);
  expect(text.split("\n").filter(line => /^\d+\. /.test(line))).toHaveLength(3);
  expect(text).not.toContain("\nRead: ");
  const one = await answer(
    ask("?q=gradients&limit=1"),
    searchEnv({ DB: galleryDb(undefined, liked) })
  );
  expect(await one.text()).toContain(
    "\nThese words name no color, mood or theme, so this is the palette on Grabient that people like most, of 3 found."
  );
});

test("without words the search says how to ask, in Markdown any site may read, kept a day", async () => {
  const response = await answer(ask(""), searchEnv());
  expect(response.status).toBe(200);
  expect(Object.fromEntries(response.headers)).toMatchObject({
    "content-type": "text/markdown; charset=utf-8",
    "access-control-allow-origin": "*",
    "x-robots-tag": "noindex",
    "cdn-cache-control": "max-age=86400, stale-while-revalidate=86400"
  });
  const text = await response.text();
  expect(text.startsWith("# Search Grabient's palettes\n")).toBe(true);
  expect(text).toContain("curl 'https://grabient.test/.well-known/search?q=warm%20sunset'");
  expect(text).toContain('`{"q": "warm sunset"}`');
});

test("a search answers its palettes, the best first, each with its title, colors, page and picture", async () => {
  const response = await answer(ask("?q=ocean&limit=3"), searchEnv());
  expect(response.status).toBe(200);
  expect(response.headers.get("Cache-Control")).toBe("public, max-age=0, must-revalidate");
  expect(response.headers.get("CDN-Cache-Control")).toBe("max-age=300");
  expect(response.headers.get("Link")).toBe(
    '<https://grabient.test/palettes?q=ocean>; rel="alternate"; type="text/html"'
  );
  const text = await response.text();
  expect(
    text.startsWith('# Palettes for "ocean"\n\nThe 3 palettes on Grabient that best answer')
  ).toBe(true);
  const found = text.split("\n").filter(line => /^\d+\. /.test(line));
  expect(found).toHaveLength(3);
  for (const [i, line] of found.entries()) {
    const [, n, seed, view, drawn, colors, likes, pictured, pictureView] = ROW.exec(line) ?? [];
    expect(line, line).toMatch(ROW);
    expect([n, pictured, pictureView, drawn, likes]).toEqual([
      String(i + 1),
      seed,
      view,
      "linear gradient",
      undefined
    ]);
    expect(colors.trim().split(" ").length).toBeGreaterThanOrEqual(2);
  }
  expect(text).toContain("\nRead: ocean\n");
  expect(text).toContain(
    "- [More of this search](https://grabient.test/.well-known/search?q=ocean&limit=48)"
  );
  expect(text).toContain("- [This search for a person](https://grabient.test/palettes?q=ocean)");
});

test("a palette of bands lists a color a band, with its likes", async () => {
  const env = searchEnv({
    DB: galleryDb(() => ({ style: "linearSwatches", steps: 5, angle: 90, likes_count: 1234 }))
  });
  const text = await (await answer(ask("?q=ocean&limit=2"), env)).text();
  const found = rows(text);
  expect(found.length).toBeGreaterThan(0);
  for (const line of text.split("\n").filter(l => /^\d+\. /.test(l))) {
    const [, , , , drawn, colors, likes] = ROW.exec(line) ?? [];
    expect([drawn, colors.trim().split(" ").length, likes]).toEqual([
      "linear swatches",
      5,
      ", 1,234 likes"
    ]);
  }
});

test("words past what a search reads are searched as their first 100 characters, cut at a word, and said so", async () => {
  const long = `${"ocean ".repeat(18)}sunset glow`;
  const response = await answer(ask(`?q=${encodeURIComponent(long)}`), searchEnv());
  expect(response.status).toBe(200);
  const text = await response.text();
  expect(text).toContain(
    "The words were cut to their first 100 characters, as many as a search reads."
  );
  expect(text).not.toContain("glow");
});

test("words the search cannot read are refused, and kept nowhere", async () => {
  const response = await answer(ask(`?q=${encodeURIComponent("a\u0001b")}`), searchEnv());
  expect(response.status).toBe(400);
  expect(response.headers.get("Cache-Control")).toBe("no-store");
  expect(await response.text()).toContain("The search reads 1 to 100 characters");
});

test("a search for one color gives its codes", async () => {
  const text = await (await answer(ask("?q=%23ff0000"), searchEnv())).text();
  expect(text).toMatch(
    /\nColor: (.+, )?`#ff0000` `rgb\([^`]+\)` `hsl\([^`]+\)` `oklch\([^`]+\)`\n/
  );
});

test("a refused model read answers 429 with its wait, and a crawler's answer is kept for nobody", async () => {
  const busy = await answer(
    ask("?q=zxqvyk+wqrkk"),
    searchEnv({ AI: fakeAi(), RATE_LIMITER: refusing(["searchModelDaily"]) })
  );
  expect(busy.status).toBe(429);
  expect(busy.headers.get("Cache-Control")).toBe("no-store");
  expect(await busy.text()).toContain("\nToo many searches. Try again in a moment.\n");
  const crawler = await answer(
    ask("?q=zxqvyk+wqrkk", { "User-Agent": "Mozilla/5.0 (compatible; Googlebot/2.1)" }),
    searchEnv({ AI: fakeAi() })
  );
  expect(crawler.status).toBe(200);
  expect(crawler.headers.get("Cache-Control")).toBe("no-store");
  expect(await crawler.text()).toContain("\nThe search read none of these words.");
});
