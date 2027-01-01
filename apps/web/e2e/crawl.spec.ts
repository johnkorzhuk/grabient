import { expect, test } from "@playwright/test";

/* What a crawler reads in the server's HTML: a link to a page production keeps out of the index says nofollow, so a
   crawler spends no visit on it, and every other link of the site's is followed. They read whatever the local database
   holds. */

/** Each link of a document whose address matches: its tag, its address and its rel. */
function links(html: string, href: RegExp): { tag: string; href: string; rel?: string }[] {
  return [...html.matchAll(/<a\b[^>]*>/g)].flatMap(([tag]) => {
    const to = /\shref="([^"]*)"/.exec(tag)?.[1]?.replaceAll("&amp;", "&");
    return to && href.test(to) ? [{ tag, href: to, rel: /\srel="([^"]*)"/.exec(tag)?.[1] }] : [];
  });
}
const PALETTE = (language: string) => new RegExp(`^${language}/k[A-Za-z0-9_-]{8,49}(?:\\?|$)`);

test("a list's palettes and searches are followed in English and nofollow in another language, where their pages are out of the index", async ({
  request
}) => {
  const english = await (await request.get("/palettes")).text();
  const japanese = await (await request.get("/ja/palettes")).text();
  const cards = links(english, PALETTE(""));
  const chips = links(english, /^\/palettes\?q=/);
  expect(cards.length).toBeGreaterThan(0);
  expect(chips.length).toBeGreaterThan(0);
  for (const link of [...cards, ...chips])
    expect([link.href, link.rel]).toEqual([link.href, undefined]);
  const theirs = links(japanese, PALETTE("/ja"));
  const searched = links(japanese, /^\/ja\/palettes\?q=/);
  expect(theirs.length).toBe(cards.length);
  expect(searched.length).toBeGreaterThan(0);
  for (const link of [...theirs, ...searched])
    expect([link.href, link.rel]).toEqual([link.href, "nofollow"]);
});

test("a collection's tags search palettes, followed from its page and nofollow from Rising, and its Rising order is nofollow", async ({
  request
}) => {
  const listed = (await (await request.get("/api/collections?sort=popular&limit=24")).json()) as {
    items: { slug: string; tags: string[] }[];
  };
  const tagged = listed.items.find(c => c.tags.length > 0 && !c.slug.startsWith("@"));
  expect(tagged).toBeTruthy();
  const slug = tagged!.slug;
  const html = await (await request.get(`/${slug}`)).text();
  const chips = links(html, /^\/palettes\?q=/);
  expect(chips.length).toBe(tagged!.tags.length);
  for (const chip of chips) expect([chip.href, chip.rel]).toEqual([chip.href, undefined]);
  // Rising's searches repeat the popular ones, out of the index
  const rising = links(
    await (await request.get(`/${slug}/rising`)).text(),
    /^\/palettes\/rising\?q=/
  );
  expect(rising.length).toBe(tagged!.tags.length);
  for (const chip of rising) expect([chip.href, chip.rel]).toEqual([chip.href, "nofollow"]);
  expect(links(html, new RegExp(`^/${slug}/rising$`)).map(link => link.rel)).toEqual(["nofollow"]);
  expect(links(html, new RegExp(`^/${slug}$`)).map(link => link.rel)).toContain(undefined);
});

test("the footer's Privacy is followed in English and nofollow in another language, and the Terms stand on the sign-in page alone", async ({
  request
}) => {
  const english = await (await request.get("/about")).text();
  const japanese = await (await request.get("/ja/about")).text();
  expect(links(english, /^\/privacy$/).map(link => link.rel)).toEqual([undefined]);
  expect(links(japanese, /^\/ja\/privacy$/).map(link => link.rel)).toEqual(["nofollow"]);
  /* the Terms are linked where they are agreed to: a list, a brand page and the privacy policy carry no link to them */
  for (const path of ["/", "/about", "/privacy"]) {
    const html = await (await request.get(path)).text();
    expect([path, links(html, /^\/terms$/)]).toEqual([path, []]);
  }
  const signIn = await (await request.get("/login")).text();
  expect(links(signIn, /^\/terms$/).map(link => link.rel)).toEqual([undefined]);
});

test("every page's footer links the gradient generator and About in plain words, followed in every language, so a crawler finds them from a list", async ({
  request
}) => {
  /* the account's menu, a list's other way to About, is drawn when a reader opens it: no crawler reads its rows */
  const footer = (html: string) => /<footer\b[\s\S]*?<\/footer>/.exec(html)?.[0] ?? "";
  const words = (html: string, href: string) =>
    new RegExp(`<a\\b[^>]*\\shref="${href}"[^>]*>([^<]*)</a>`).exec(html)?.[1];
  for (const path of ["/", "/palettes", "/collections", "/privacy"]) {
    const foot = footer(await (await request.get(path)).text());
    expect([path, links(foot, /^\/about$/).map(link => link.rel)]).toEqual([path, [undefined]]);
    expect([path, words(foot, "/about")]).toEqual([path, "About"]);
    expect([path, links(foot, /^\/gradient-generator$/).map(link => link.rel)]).toEqual([
      path,
      [undefined]
    ]);
    expect([path, words(foot, "/gradient-generator")]).toEqual([path, "Gradient generator"]);
  }
  const japanese = footer(await (await request.get("/ja")).text());
  expect(links(japanese, /^\/ja\/about$/).map(link => link.rel)).toEqual([undefined]);
  expect(words(japanese, "/ja/about")).toBe("概要");
  expect(words(japanese, "/ja/gradient-generator")).toBe("グラデーションジェネレーター");
});

test("every palette link of a list has words, the ones its label says", async ({ request }) => {
  const html = await (await request.get("/palettes")).text();
  const plain = (s: string) =>
    s
      .replace(/<[^>]+>/g, "")
      .replaceAll("&#x27;", "'")
      .replaceAll("&#39;", "'")
      .replaceAll("&quot;", '"')
      .replaceAll("&amp;", "&")
      .trim();
  const cards = [
    ...html.matchAll(/<a\b([^>]*\shref="\/k[A-Za-z0-9_-]{8,49}(?:\?[^"]*)?"[^>]*)>([\s\S]*?)<\/a>/g)
  ].map(([, tag, inner]) => ({
    label: plain(/\saria-label="([^"]*)"/.exec(tag)?.[1] ?? ""),
    words: plain(inner)
  }));
  expect(cards.length).toBe(24);
  for (const card of cards) expect(card.words).toMatch(/^Edit \S/);
  for (const card of cards) expect(card.words).toBe(card.label);
});

/* a search, a list that plays an effect with a soft and a grain, and a palette's page that plays one with settings of
   its own, each asked with its query in the order of its names */
for (const [asked, canonical] of [
  ["/palettes?page=2&q=blue", /\/palettes\?q=blue&page=2$/],
  ["/palettes?angle=30&grain=20&soft=40&speed=0&style=glass", /\/palettes$/],
  ["/kS7Q8Yy5S_SChv0?angle=30&grain=20&shape=7&soft=40&speed=0&style=glass", /\/kS7Q8Yy5S_SChv0$/]
] as const) {
  test(`a crawler that sorts a query and runs scripts keeps the page it was sent: ${asked}`, async ({
    browser
  }) => {
    const context = await browser.newContext({
      userAgent:
        "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36; compatible; OAI-SearchBot/1.4; +https://openai.com/searchbot"
    });
    const page = await context.newPage();
    const read: string[] = [];
    page.on("request", request => {
      const { pathname } = new URL(request.url());
      if (/^\/api\/(search\.json|palettes|hot|collections|palette-facts)/.test(pathname))
        read.push(pathname);
      // the page asked for once more by its own scripts
      if (asked.startsWith(`${pathname}?`) && !request.isNavigationRequest()) read.push(pathname);
    });
    const response = await page.goto(asked);
    expect([response?.status(), response?.request().redirectedFrom()]).toEqual([200, null]);
    await page.waitForLoadState("networkidle");
    await expect(page.locator('link[rel="canonical"]')).toHaveAttribute("href", canonical);
    expect(read).toEqual([]);
    await context.close();
  });
}

/* the router writes a comma and a space in a query its own way as it starts, and asks for the page's head again */
for (const asked of ["/a/b/c", "/a/b/c?utm_source=a%20b", "/a/b/c?x=1,2", "/nl/no?path=line,0:30"])
  test(`a missing page keeps the head it was sent once its scripts run: ${asked}`, async ({
    page
  }) => {
    const said = () =>
      page.evaluate(() => [
        document.title,
        document.querySelector<HTMLMetaElement>('meta[name="robots"]')?.content,
        document.querySelector<HTMLLinkElement>('link[rel="canonical"]')?.href
      ]);
    const response = await page.goto(asked);
    expect(response?.status()).toBe(404);
    const sent = await page.evaluate(async () => {
      const page = new DOMParser().parseFromString(
        await (await fetch(location.href)).text(),
        "text/html"
      );
      return [
        page.title,
        page.querySelector<HTMLMetaElement>('meta[name="robots"]')?.content,
        page.querySelector<HTMLLinkElement>('link[rel="canonical"]')?.href
      ];
    });
    expect(sent[0]).toMatch(/^Page not found/);
    expect(sent[1]).toMatch(/noindex/);
    await page.waitForFunction(() => !("$_TSR" in window));
    await page.waitForLoadState("networkidle");
    expect(await said()).toEqual(sent);
  });
