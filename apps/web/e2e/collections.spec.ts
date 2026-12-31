import { expect, type Locator, type Page, type Route, test } from "@playwright/test";

/* The collections' pages as a reader meets them. The lists, collections and accounts a test moves through are answered
   here, so the tests stand whatever the local database holds. */

const SEED = "kS7CQ31Do6asvY-";
const SLUG = "e2e-gradients";
const hydrated = (page: Page) => page.waitForFunction(() => !("$_TSR" in window));

const summary = {
  slug: SLUG,
  title: "End to end gradients",
  description: "",
  tags: ["blue"],
  visibility: "public",
  owner: { kind: "agent", name: "grabient" },
  itemCount: 1,
  createdAt: 1_700_000_000_000,
  updatedAt: 1_700_000_000_000,
  saves: 0,
  preview: [
    {
      seed: SEED,
      style: "linearGradient",
      steps: 7,
      angle: 90,
      createdAt: 1_700_000_000_000,
      likes: 0,
      position: 0
    }
  ]
};
/** Rising's first page, holding the one collection. */
const risingWith = (collection: object) => (route: Route) =>
  route.fulfill({
    json: {
      query: "",
      sort: "rising",
      page: 1,
      limit: 24,
      total: 1,
      totalPages: 1,
      fetchedAt: Date.now(),
      items: [collection]
    }
  });
const rising = risingWith(summary);

/** A private collection of the account's own, as its copy holds it. */
const blues = {
  ...summary,
  id: "e2e-blues",
  slug: "@e2e-ada/my-blues",
  title: "My blues",
  visibility: "private",
  owner: { kind: "user", name: "e2e-ada", display: "ada" },
  url: "/@e2e-ada/my-blues",
  items: summary.preview.map(({ seed, ...p }) => ({ kseed: seed, ...p }))
};

/** Has a page's own document refused as the app reads it, so the app draws the page from the API's answers, which the
    tests stand in for: the page an account's reader is given, and anyone's whose document does not come. */
const fromApi = (page: Page, ...paths: string[]) =>
  page.route(
    url => paths.includes(url.pathname),
    route => (route.request().resourceType() === "fetch" ? route.abort() : route.fallback())
  );
/** An account signed in here: the session answers with it, and its copy hears from the server once and holds
    `collections`. Every other private read is refused. */
async function signIn(page: Page, name: string, admin: boolean, collections: object[] = []) {
  const account = {
    id: `e2e-${name}`,
    name,
    email: `${name}@grabient.test`,
    emailVerified: true,
    image: null,
    username: `e2e-${name}`,
    createdAt: Date.UTC(2026, 6, 15)
  };
  await page.route("**/api/me/**", route => route.fulfill({ status: 404, json: {} }));
  await page.route("**/api/auth/get-session*", route =>
    route.fulfill({ json: { session: { id: "e2e", userId: account.id }, user: account } })
  );
  await page.route("**/api/me/sync*", route =>
    route.fulfill({
      json: {
        cursor: 1,
        likes: [],
        unliked: [],
        collections,
        removed: [],
        lastMutation: 0,
        results: [],
        admin,
        account
      }
    })
  );
  return account;
}

test("signed out, the selection's Save leads to sign in and asks for no account's collections", async ({
  page
}) => {
  const asked: string[] = [];
  page.on("request", request => {
    const url = new URL(request.url());
    if (url.pathname.startsWith("/api/me/")) asked.push(url.pathname);
  });
  await page.goto("/palettes");
  await hydrated(page);
  await page
    .locator("main article")
    .first()
    .getByRole("button", { name: "Add to selection" })
    .focus();
  await page.keyboard.press("Enter");
  await page
    .getByRole("button", { name: /^Selection/ })
    .first()
    .click();
  await page.getByRole("radio", { name: "Save" }).click();
  await expect(page.getByText("Sign in to save collections.")).toBeVisible();
  await page.waitForLoadState("networkidle");
  expect(asked).toEqual([]);
});

test("a press on another order keeps the collections page: its field, its row and the focus on the choice", async ({
  page
}) => {
  await fromApi(page, "/collections/rising");
  await page.route(
    url => url.pathname === "/api/collections" && url.searchParams.get("sort") === "rising",
    rising
  );
  await page.goto("/collections");
  await hydrated(page);
  const order = (name: RegExp) =>
    page.getByRole("navigation", { name: "Order" }).getByRole("link", { name });
  await order(/^Rising/).focus();
  await page.keyboard.press("Enter");
  await expect(page).toHaveURL(/\/collections\/rising$/);
  await expect(page.locator(`main a[href="/${SLUG}/rising"]`)).toBeVisible();
  await expect(page.getByRole("searchbox")).toBeVisible();
  await expect(order(/^Rising/)).toBeFocused();
  await order(/^Popular/).focus();
  await page.keyboard.press("Enter");
  await expect(page).toHaveURL(/\/collections$/);
  await expect(page.getByRole("searchbox")).toBeVisible();
  await expect(order(/^Popular/)).toBeFocused();
});

test("the lists of collections each show their own as the reader goes back and forth between them", async ({
  page
}) => {
  await fromApi(page, "/collections", "/collections/rising");
  // as many in each, so that row stands over row where one answer is written over the other
  const titles = (sort: string) => [1, 2, 3].map(n => `The ${sort} ${n}`);
  await page.route(
    url => url.pathname === "/api/collections",
    route => {
      const sort = new URL(route.request().url()).searchParams.get("sort") ?? "";
      const items = titles(sort).map((title, i) => ({
        ...summary,
        slug: `e2e-${sort}-${i}`,
        title
      }));
      return route.fulfill({
        json: {
          ...{ query: "", sort, page: 1, limit: 24, total: 3, totalPages: 1 },
          fetchedAt: Date.now(),
          items
        }
      });
    }
  );
  await page.goto("/palettes");
  await hydrated(page);
  const shown = page.locator("main [data-group] h2");
  await page.locator('main nav a[href="/collections"]').click();
  await expect(shown).toHaveText(titles("popular"));
  await page.locator('main nav a[href="/collections/rising"]').click();
  await expect(shown).toHaveText(titles("rising"));
  await page.goBack();
  await expect(page).toHaveURL(/\/collections$/);
  await expect(shown).toHaveText(titles("popular"));
  await page.goForward();
  await expect(page).toHaveURL(/\/collections\/rising$/);
  await expect(shown).toHaveText(titles("rising"));
});

test("a list read again on purpose that fails keeps its groups beside the reason and Retry", async ({
  page
}) => {
  let failing = false;
  await fromApi(page, "/collections/rising");
  await page.route(
    url => url.pathname === "/api/collections" && url.searchParams.get("sort") === "rising",
    route => (failing ? route.abort() : rising(route))
  );
  await page.goto("/collections");
  await hydrated(page);
  const group = page.locator(`main a[href="/${SLUG}/rising"]`);
  await page.locator('main a[href="/collections/rising"]').click();
  await expect(group).toBeVisible();
  await page.locator('main a[href="/collections"]').click();
  await expect(page).toHaveURL(/\/collections$/);
  failing = true;
  await page.locator('main a[href="/collections/rising"]').click();
  await expect(page.getByRole("button", { name: "Retry" })).toBeVisible();
  await expect(page.locator("main")).toContainText("Couldn't load collections.");
  await expect(page.locator("main")).not.toContainText("Failed to fetch");
  await expect(group).toBeVisible();
});

test("a collection opened from a list keeps the list's summary when its own read fails", async ({
  page
}) => {
  await fromApi(page, "/collections/rising", `/${SLUG}`, `/${SLUG}/rising`);
  await page.route(
    url => url.pathname === "/api/collections" && url.searchParams.get("sort") === "rising",
    rising
  );
  await page.route(
    url => url.pathname === `/api/collections/${SLUG}`,
    route => route.abort()
  );
  await page.goto("/collections");
  await hydrated(page);
  await page.locator('main a[href="/collections/rising"]').click();
  await page.locator(`main a[href="/${SLUG}/rising"]`).click();
  await expect(page).toHaveURL(new RegExp(`/${SLUG}/rising$`));
  await expect(page.getByRole("button", { name: "Retry" })).toBeVisible();
  await expect(page.locator("main h1")).toHaveText(summary.title);
  await expect(page.locator("main article")).toHaveCount(1);
  await expect(page.locator("main")).toContainText("Couldn't load this collection.");
});

test("a press on a collection's other order leaves the focus on it, in the page it leads to", async ({
  page
}) => {
  await fromApi(page, "/collections/rising", `/${SLUG}`, `/${SLUG}/rising`);
  await page.route(
    url => url.pathname === "/api/collections" && url.searchParams.get("sort") === "rising",
    rising
  );
  const { preview, ...words } = summary;
  await page.route(
    url => url.pathname === `/api/collections/${SLUG}`,
    route =>
      route.fulfill({
        json: { ...words, items: preview.map(({ seed, ...p }) => ({ kseed: seed, ...p })) }
      })
  );
  await page.goto("/collections");
  await hydrated(page);
  await page.locator('main a[href="/collections/rising"]').click();
  await page.locator(`main a[href="/${SLUG}/rising"]`).click();
  await expect(page).toHaveURL(new RegExp(`/${SLUG}/rising$`));
  // the list stands until the collection has drawn
  await expect(page.locator("main h1")).toHaveText(summary.title);
  const order = page.locator("main").getByRole("navigation", { name: "Order" });
  const press = async (name: RegExp, at: RegExp) => {
    const choice = order.getByRole("link", { name });
    await choice.focus();
    await page.keyboard.press("Enter");
    await expect(page).toHaveURL(at);
    // the address moves before its page stands, which the page being left would answer for
    await expect(choice).toHaveAttribute("aria-current", "page");
    await expect(choice).toBeFocused();
  };
  await press(/^Popular/, new RegExp(`/${SLUG}$`));
  await press(/^Rising/, new RegExp(`/${SLUG}/rising$`));
});

test("each page's head holds one block of structured data, its own", async ({ page }) => {
  await fromApi(page, "/collections/rising", `/${SLUG}`, `/${SLUG}/rising`);
  await page.route(
    url => url.pathname === "/api/collections" && url.searchParams.get("sort") === "rising",
    rising
  );
  const { preview, ...words } = summary;
  await page.route(
    url => url.pathname === `/api/collections/${SLUG}`,
    route =>
      route.fulfill({
        json: { ...words, items: preview.map(({ seed, ...p }) => ({ kseed: seed, ...p })) }
      })
  );
  const blocks = page.locator('script[type="application/ld+json"]');
  const kinds = () =>
    blocks.evaluateAll(scripts =>
      scripts.flatMap(script =>
        (JSON.parse(script.textContent ?? "[]") as { "@type": string }[]).map(node => node["@type"])
      )
    );
  await page.goto("/collections");
  await hydrated(page);
  await expect(blocks).toHaveCount(1);
  await page.locator('main a[href="/collections/rising"]').click();
  await page.locator(`main a[href="/${SLUG}/rising"]`).click();
  await expect(page.locator("main h1")).toHaveText(summary.title);
  await expect(blocks).toHaveCount(1);
  expect(await kinds()).toContain("BreadcrumbList");
  await page.locator("main a", { hasText: "Collections" }).first().click();
  await expect(page).toHaveURL(/\/collections\/rising$/);
  // the address moves before its page stands, whose head the page being left would answer for
  await expect.poll(kinds).not.toContain("BreadcrumbList");
  await expect(blocks).toHaveCount(1);
});

test("an admin's own collection made private says so at its new address, and quick presses send one write", async ({
  page
}) => {
  // the account's copy hears it is an admin's and holds none of its collections, so the writes go to the server
  const admin = await signIn(page, "admin", true);
  const { preview, ...words } = summary;
  const shown = { ...words, owner: { kind: "user", name: admin.username, display: admin.name } };
  const doc = { ...shown, items: preview.map(({ seed, ...p }) => ({ kseed: seed, ...p })) };
  const hidden = { ...doc, slug: `@${admin.username}/${SLUG}`, visibility: "private" };
  const state = (collection: typeof doc) => ({
    owned: true,
    canCurate: false,
    canDelete: true,
    copy: null,
    votes: {},
    collection
  });
  await fromApi(page, "/collections/rising");
  await page.route(
    url => url.pathname === "/api/collections" && url.searchParams.get("sort") === "rising",
    route =>
      route.fulfill({
        json: {
          query: "",
          sort: "rising",
          page: 1,
          limit: 24,
          total: 1,
          totalPages: 1,
          fetchedAt: Date.now(),
          items: [{ ...shown, preview }]
        }
      })
  );
  const writes: string[] = [];
  await page.route(`**/api/collections/${SLUG}`, async route => {
    if (route.request().method() === "GET") return route.fulfill({ json: doc });
    writes.push(route.request().postData() ?? "");
    await new Promise(resolve => setTimeout(resolve, 600));
    await route.fulfill({ json: { collection: hidden } });
  });
  await page.route(`**/api/collections/${encodeURIComponent(hidden.slug)}*`, route =>
    route.fulfill({ status: 404, json: {} })
  );
  await page.route(`**/api/me/collections/${SLUG}/state*`, route =>
    route.fulfill({ json: state(doc) })
  );
  await page.route(`**/api/me/collections/${encodeURIComponent(hidden.slug)}/state*`, route =>
    route.fulfill({ json: state(hidden) })
  );
  await page.goto("/collections");
  await hydrated(page);
  await page.locator('main a[href="/collections/rising"]').click();
  await page.locator(`main a[href="/${SLUG}/rising"]`).click();
  const turn = page.locator("main button", { hasText: /^\s*(Make|Now) (public|private)$/ });
  await expect(turn).toHaveText("Make private");
  // private, public and private again while the first write is on its way: one write, ending on the last press
  await turn.click();
  await expect(turn).toHaveText("Now private");
  await turn.click();
  await expect(turn).toHaveText("Now public");
  await turn.click();
  await expect(page).toHaveURL(`/${hidden.slug}/rising`);
  await expect(turn).toHaveText("Now private");
  expect(writes).toEqual([JSON.stringify({ visibility: "private" })]);
});

test("a search of Saved whose server read fails answers from the account's copy", async ({
  page
}) => {
  await signIn(page, "ada", false, [blues]);
  await page.route(
    url => url.pathname === "/api/me/collections" && url.searchParams.has("q"),
    route => route.abort()
  );
  await page.goto("/collections/saved");
  await hydrated(page);
  const group = page.locator("main").getByRole("heading", { name: "My blues" });
  await expect(group).toBeVisible();
  await page.getByRole("searchbox").fill("blues");
  await page.keyboard.press("Enter");
  await expect(page).toHaveURL(/\/collections\/saved\?q=blues$/);
  await expect(group).toBeVisible();
  await expect(page.getByRole("button", { name: "Retry" })).toHaveCount(0);
  await expect(page.locator("main")).not.toContainText("Couldn't load your collections.");
});

test("a signed-in reader's one look at a public collection is counted once", async ({ page }) => {
  await signIn(page, "reader", false);
  await fromApi(page, "/collections/rising");
  await page.route(
    url => url.pathname === "/api/collections" && url.searchParams.get("sort") === "rising",
    rising
  );
  const { preview, ...words } = summary;
  await page.route(`**/api/collections/${SLUG}`, route =>
    route.fulfill({
      json: { ...words, items: preview.map(({ seed, ...p }) => ({ kseed: seed, ...p })) }
    })
  );
  const seen: string[] = [];
  page.on("request", request => {
    const body = request.postData() ?? "";
    if (new URL(request.url()).pathname === "/api/used" && body.includes('"view"')) seen.push(body);
  });
  await page.goto("/collections");
  await hydrated(page);
  await page.locator('main a[href="/collections/rising"]').click();
  await page.locator(`main a[href="/${SLUG}/rising"]`).click();
  await expect(page.locator("main h1")).toHaveText(summary.title);
  // what a page saw is sent once the reader is there: at the first input
  await page.mouse.move(200, 300);
  await page.keyboard.press("Shift");
  await page.waitForLoadState("networkidle");
  await page.mouse.move(300, 400);
  await expect.poll(() => seen.length).toBe(1);
  await page.waitForTimeout(1000);
  expect(seen).toHaveLength(1);
});

test("the palettes of a collection's page a reader had on screen are sent once, as the page is hidden", async ({
  page
}) => {
  const sent: { collection: string; seeds: string[] }[] = [];
  page.on("request", request => {
    const body = request.postData() ?? "";
    if (new URL(request.url()).pathname === "/api/used" && body.includes('"seen"'))
      sent.push(JSON.parse(body));
  });
  const counting = page.waitForResponse(answer => answer.url().includes("palette-use/seen"));
  await page.goto("/ocean-gradients");
  await hydrated(page);
  await counting;
  const cards = page.locator("main [data-item]");
  await expect(cards.first()).toBeVisible();
  const hide = () =>
    page.evaluate(() => {
      Object.defineProperty(document, "visibilityState", { value: "hidden", configurable: true });
      document.dispatchEvent(new Event("visibilitychange"));
    });
  // nothing is sent for a program that never touched the page, however long its cards stood
  await page.waitForTimeout(1500);
  await hide();
  expect(sent).toHaveLength(0);
  await page.keyboard.press("Shift");
  await hide();
  await expect.poll(() => sent.length).toBe(1);
  const first = sent[0]!;
  expect(first.collection).toBe("ocean-gradients");
  const shown = await cards.evaluateAll(list =>
    list
      .filter(card => {
        const box = card.getBoundingClientRect();
        return Math.min(box.bottom, innerHeight) - Math.max(box.top, 0) >= box.height / 2;
      })
      .map(card => card.getAttribute("data-item")!.split(" ")[0])
  );
  expect([...first.seeds].sort()).toEqual([...shown].sort());
  // what comes into view later is sent apart, and nothing twice
  await cards.last().scrollIntoViewIfNeeded();
  await page.waitForTimeout(1500);
  await hide();
  await hide();
  const all = sent.flatMap(batch => batch.seeds);
  expect(new Set(all).size).toBe(all.length);
  expect(sent.length).toBeLessThanOrEqual(2);
});

test("Save on someone else's collection says it saved, the keyboard on the Saved link that takes its place", async ({
  page
}) => {
  await signIn(page, "reader", false);
  await fromApi(page, "/collections/rising");
  await page.route(
    url => url.pathname === "/api/collections" && url.searchParams.get("sort") === "rising",
    rising
  );
  const { preview, ...words } = summary;
  const items = preview.map(({ seed, ...p }) => ({ kseed: seed, ...p }));
  await page.route(`**/api/collections/${SLUG}`, route =>
    route.fulfill({ json: { ...words, items } })
  );
  const copy = {
    ...words,
    slug: "@e2e-reader/e2e-gradients",
    visibility: "private",
    owner: { kind: "user", name: "e2e-reader" },
    items
  };
  await page.route(`**/api/collections/${SLUG}/copies`, route =>
    route.fulfill({
      json: {
        collection: copy,
        made: true,
        copy: {
          slug: copy.slug,
          source: { slug: SLUG, title: summary.title, colors: [] },
          behind: false,
          differs: false
        }
      }
    })
  );
  await page.goto("/collections");
  await hydrated(page);
  await page.locator('main a[href="/collections/rising"]').click();
  await page.locator(`main a[href="/${SLUG}/rising"]`).click();
  await expect(page.locator("main h1")).toHaveText(summary.title);
  await page.getByRole("button", { name: "Save", exact: true }).focus();
  await page.keyboard.press("Enter");
  await expect(page.getByRole("link", { name: "Saved", exact: true })).toBeFocused();
  await expect(page.locator("main").getByRole("status")).toHaveText("Saved.");
});

test("each undo and redo of a pick says what it did, and a new collection goes back through the copy offline", async ({
  page
}) => {
  await signIn(page, "ada", false, [blues]);
  // the checklist may ask before the copy has heard from the server
  await page.route(
    url => url.pathname === "/api/me/collections",
    route =>
      route.fulfill({
        json: {
          query: "",
          sort: "newest",
          page: 1,
          limit: 96,
          total: 1,
          totalPages: 1,
          fetchedAt: Date.now(),
          items: [{ ...blues, items: undefined }]
        }
      })
  );
  await page.goto("/palettes");
  await hydrated(page);
  // the account's copy has heard from the server, so the checklist names its collections
  await page.waitForLoadState("networkidle");
  const card = page.locator("main article").first();
  await card.getByRole("button", { name: "Add to selection" }).focus();
  await page.keyboard.press("Enter");
  await card.getByRole("button", { name: "Add to collection" }).click();
  const list = page.getByRole("dialog", { name: "Add to collection" });
  const said = page.locator("main p[aria-live]").first();
  await list.getByRole("button", { name: /My blues/ }).click();
  await expect(said).toHaveText("Added to My blues.");
  await page.keyboard.press("ControlOrMeta+z");
  await expect(said).toHaveText("Removed from My blues.");
  await page.keyboard.press("ControlOrMeta+Shift+z");
  await expect(said).toHaveText("Added to My blues.");
  await list.getByRole("button", { name: "New collection" }).click();
  const title = list.getByRole("textbox", { name: "Title" });
  await expect(title).toBeFocused();
  await title.fill("Review temp");
  await title.press("Enter");
  await expect(said).toHaveText("Added to Review temp.");
  await page.context().setOffline(true);
  await page.keyboard.press("ControlOrMeta+z");
  await expect(said).toHaveText("Review temp deleted.");
});

test("a pick leaves each of the account's collections where the checklist drew it, and opened again the latest changed lead", async ({
  page
}) => {
  const warm = {
    ...blues,
    id: "e2e-warm",
    slug: "@e2e-ada/warm-evenings",
    title: "Warm evenings",
    url: "/@e2e-ada/warm-evenings",
    updatedAt: blues.updatedAt + 60_000
  };
  await signIn(page, "ada", false, [blues, warm]);
  await page.goto("/palettes");
  await hydrated(page);
  // the account's copy has heard from the server, so the checklist names its collections
  await page.waitForLoadState("networkidle");
  const card = page.locator("main article").first();
  await card.getByRole("button", { name: "Add to selection" }).focus();
  await page.keyboard.press("Enter");
  await card.getByRole("button", { name: "Add to collection" }).click();
  const list = page.getByRole("dialog", { name: "Add to collection" });
  const rows = list.getByRole("button", { name: /^(My blues|Warm evenings)/ });
  await expect(rows).toHaveText([/^Warm evenings/, /^My blues/]);
  // the pick makes My blues the latest changed, and moves nothing under the pointer
  await rows.nth(1).click();
  await expect(page.locator("main p[aria-live]").first()).toHaveText(
    /^(Added to|Removed from) My blues\.$/
  );
  await page.waitForTimeout(500);
  await expect(rows).toHaveText([/^Warm evenings/, /^My blues/]);
  await page.keyboard.press("Escape");
  await expect(list).toBeHidden();
  await card.getByRole("button", { name: "Add to collection" }).click();
  await expect(rows).toHaveText([/^My blues/, /^Warm evenings/]);
});

test("Add to collection open over a card is one piece: square where its parts meet, round at its outer corners", async ({
  page
}) => {
  await signIn(page, "ada", false, [blues]);
  await page.goto("/palettes");
  await hydrated(page);
  // the account's copy has heard from the server, so the checklist names its collections
  await page.waitForLoadState("networkidle");
  const card = page.locator("main article").first();
  await card.getByRole("button", { name: "Add to selection" }).focus();
  await page.keyboard.press("Enter");
  await card.getByRole("button", { name: "Add to collection" }).click();
  const list = page.getByRole("dialog", { name: "Add to collection" });
  await expect(list.getByRole("button", { name: /My blues/ })).toBeVisible();
  /* each corner in the order start-start, start-end, end-end, end-start: round, or square */
  const corners = (part: Locator) =>
    part.evaluate(el => {
      const s = getComputedStyle(el);
      return [
        s.borderStartStartRadius,
        s.borderStartEndRadius,
        s.borderEndEndRadius,
        s.borderEndStartRadius
      ].map(radius => (radius === "0px" ? "square" : "round"));
    });
  // New collection meets the close press at its end and the list under it
  expect(await corners(list.getByRole("button", { name: "New collection" }))).toEqual([
    "round",
    "square",
    "square",
    "square"
  ]);
  // the close press meets New collection at its start and the list under it
  expect(await corners(list.getByRole("button", { name: "Close" }))).toEqual([
    "square",
    "round",
    "square",
    "square"
  ]);
});

test("a crawler's search of the collections whose words were read in part is kept by no cache", async ({
  request
}) => {
  const crawler = {
    "User-Agent": "Mozilla/5.0 (compatible; Googlebot/2.1; +http://www.google.com/bot.html)"
  };
  for (const path of [
    "/collections?q=quetzalcoatl+marsh+zz",
    "/collections/rising?q=quetzalcoatl+marsh+zz"
  ]) {
    const answer = await request.get(path, { headers: crawler, maxRedirects: 0 });
    // the part that was read finds no collection here, which is no page: 404, as every search that finds nothing
    expect(answer.status()).toBe(404);
    expect(answer.headers()["cdn-cache-control"]).toBe("no-store");
  }
});

test("a palette the admin likes is offered no curation", async ({ page }) => {
  await signIn(page, "admin", true);
  await fromApi(page, "/collections/rising");
  await page.route(
    url => url.pathname === "/api/collections" && url.searchParams.get("sort") === "rising",
    rising
  );
  const { preview, ...words } = summary;
  await page.route(`**/api/collections/${SLUG}`, route =>
    route.fulfill({
      json: { ...words, items: preview.map(({ seed, ...p }) => ({ kseed: seed, ...p })) }
    })
  );
  await page.route(`**/api/me/collections/${SLUG}/state*`, route =>
    route.fulfill({
      json: { owned: false, canCurate: true, canDelete: true, copy: null, votes: {}, notes: [] }
    })
  );
  // no person liked it, as the server knows: it leaves out the admin's own likes
  await page.route("**/api/me/palettes?*", route => route.fulfill({ json: { liked: [] } }));
  await page.goto("/collections");
  await hydrated(page);
  await page.locator('main a[href="/collections/rising"]').click();
  await page.locator(`main a[href="/${SLUG}/rising"]`).click();
  const card = page.locator("main article").first();
  const view = card.getByRole("button", { name: "Set view" });
  await expect(view).toBeEnabled();
  await card.getByRole("button", { name: /^Like/ }).click();
  await expect(view).toBeDisabled();
});

test("Saved shows a pick made on another page when the reader comes back", async ({ page }) => {
  const { preview, ...words } = summary;
  // a palette of its own, so the list's first card is one it does not hold
  const held = [{ ...preview[0]!, seed: "kS7Q8Yy5S_SChv0" }];
  await signIn(page, "ada", false, [
    {
      ...words,
      id: "e2e-blues",
      slug: "@e2e-ada/my-blues",
      title: "My blues",
      visibility: "private",
      owner: { kind: "user", name: "e2e-ada", display: "ada" },
      url: "/@e2e-ada/my-blues",
      preview: held,
      items: held.map(({ seed, ...p }) => ({ kseed: seed, ...p }))
    }
  ]);
  await page.goto("/collections/saved");
  await hydrated(page);
  const blues = page.getByRole("region", { name: "My blues" });
  await expect(blues).toContainText("1 palette");
  await page
    .getByRole("navigation", { name: "Order" })
    .getByRole("link", { name: /^Popular/ })
    .click();
  await expect(page).toHaveURL(/\/collections$/);
  await page.waitForLoadState("networkidle");
  const card = page.locator("main article").first();
  await card.hover();
  await card.getByRole("button", { name: "Add to selection" }).click();
  await card.getByRole("button", { name: "Add to collection" }).click();
  await page
    .getByRole("dialog", { name: "Add to collection" })
    .getByRole("button", { name: /My blues/ })
    .click();
  await expect(page.locator("main p[aria-live]").first()).toHaveText("Added to My blues.");
  await page.goBack();
  await expect(page).toHaveURL(/\/collections\/saved$/);
  await expect(blues).toContainText("2 palettes");
});

test("a fit vote made on a collection's page is there when the reader comes back", async ({
  page
}) => {
  await signIn(page, "reader", false);
  await fromApi(page, "/collections/rising");
  await page.route(
    url => url.pathname === "/api/collections" && url.searchParams.get("sort") === "rising",
    rising
  );
  const { preview, ...words } = summary;
  await page.route(`**/api/collections/${SLUG}`, route =>
    route.fulfill({
      json: { ...words, items: preview.map(({ seed, ...p }) => ({ kseed: seed, ...p })) }
    })
  );
  // the server keeps the reader's votes
  const votes: Record<string, string> = {};
  await page.route(`**/api/me/collections/${SLUG}/state*`, route =>
    route.fulfill({
      json: { owned: false, canCurate: false, canDelete: false, copy: null, votes }
    })
  );
  await page.route(`**/api/me/collections/${SLUG}/votes`, route => {
    const { seed, vote } = route.request().postDataJSON() as { seed: string; vote: string };
    votes[seed] = vote;
    return route.fulfill({ json: { seed, vote } });
  });
  await page.goto("/collections");
  await hydrated(page);
  await page.locator('main a[href="/collections/rising"]').click();
  await page.locator(`main a[href="/${SLUG}/rising"]`).click();
  const card = page.locator("main article").first();
  const good = card.getByRole("button", { name: /^Good fit/ });
  await expect(good).toHaveAttribute("aria-pressed", "false");
  // the thumbs take the pointer while their card is under it: the list's ad, not this card, stands where the last
  // press left the pointer
  await card.hover();
  await good.click();
  await expect(good).toHaveAttribute("aria-pressed", "true");
  await expect.poll(() => votes[SEED]).toBe("up");
  await page.locator("main a", { hasText: "Collections" }).first().click();
  await expect(page).toHaveURL(/\/collections\/rising$/);
  await page.goBack();
  await expect(page.locator("main h1")).toHaveText(summary.title);
  await expect(good).toHaveAttribute("aria-pressed", "true");
});

test("a reader's votes on a collection that could not be read are read again when the reader comes back", async ({
  page
}) => {
  await fromApi(page, "/collections/rising", `/${SLUG}`, `/${SLUG}/rising`);
  await signIn(page, "reader", false);
  await page.route(
    url => url.pathname === "/api/collections" && url.searchParams.get("sort") === "rising",
    rising
  );
  const { preview, ...words } = summary;
  await page.route(`**/api/collections/${SLUG}`, route =>
    route.fulfill({
      json: { ...words, items: preview.map(({ seed, ...p }) => ({ kseed: seed, ...p })) }
    })
  );
  // the first read of what the reader may do finds no connection; the server keeps a vote of theirs
  let reads = 0;
  await page.route(`**/api/me/collections/${SLUG}/state*`, route =>
    reads++ === 0
      ? route.abort("internetdisconnected")
      : route.fulfill({
          json: {
            owned: false,
            canCurate: false,
            canDelete: false,
            copy: null,
            votes: { [SEED]: "up" }
          }
        })
  );
  await page.goto("/collections");
  await hydrated(page);
  await page.locator('main a[href="/collections/rising"]').click();
  await page.locator(`main a[href="/${SLUG}/rising"]`).click();
  const good = page
    .locator("main article")
    .first()
    .getByRole("button", { name: /^Good fit/ });
  await expect.poll(() => reads).toBe(1);
  await expect(good).toHaveAttribute("aria-pressed", "false");
  await page.locator("main a", { hasText: "Collections" }).first().click();
  await expect(page).toHaveURL(/\/collections\/rising$/);
  // the list stands: the collection's page has gone
  await expect(page.locator("main h1")).not.toHaveText(summary.title);
  await page.goBack();
  await expect(page.locator("main h1")).toHaveText(summary.title);
  await expect(good).toHaveAttribute("aria-pressed", "true");
});

test("a palette removed with the keyboard leaves the focus on its Undo, which gives it back", async ({
  page
}) => {
  await signIn(page, "ada", false, [blues]);
  await page.goto("/@e2e-ada/my-blues");
  await hydrated(page);
  const card = page.locator("main article").first();
  const remove = card.getByRole("button", { name: "Remove from collection" });
  await remove.focus();
  await page.keyboard.press("Enter");
  await page.keyboard.press("Enter");
  await expect(card.getByRole("button", { name: "Undo" })).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(remove).toBeFocused();
});

test("a collection's read that failed and answers on Retry gives the tab the collection's title", async ({
  page
}) => {
  await fromApi(page, `/${SLUG}`, `/${SLUG}/rising`);
  let failing = true;
  const { preview, ...words } = summary;
  await page.route(
    url => url.pathname === `/api/collections/${SLUG}`,
    route =>
      failing
        ? route.abort()
        : route.fulfill({
            json: { ...words, items: preview.map(({ seed, ...p }) => ({ kseed: seed, ...p })) }
          })
  );
  // a page that holds no summary of it, so the collection's own read is all the route has
  await page.goto("/palettes");
  await hydrated(page);
  await page.evaluate(href => {
    const link = document.createElement("a");
    link.href = href;
    link.textContent = "into the collection";
    document.querySelector("main")!.append(link);
  }, `/${SLUG}`);
  await page.locator(`main a[href="/${SLUG}"]`).last().click();
  const retry = page.getByRole("button", { name: "Retry" });
  await expect(retry).toBeVisible();
  await expect(page).toHaveTitle(/^Palette collection/);
  failing = false;
  await retry.click();
  await expect(page.locator("main h1")).toHaveText(summary.title);
  await expect(page).toHaveTitle(new RegExp(`^${summary.title}`));
});

test("a private collection renamed on its page is the account's own at its new address", async ({
  page
}) => {
  const { preview, ...words } = summary;
  const blues = {
    ...words,
    id: "e2e-blues",
    slug: "@e2e-ada/my-blues",
    title: "My blues",
    visibility: "private",
    owner: { kind: "user", name: "e2e-ada", display: "ada" },
    url: "/@e2e-ada/my-blues",
    preview,
    items: preview.map(({ seed, ...p }) => ({ kseed: seed, ...p }))
  };
  await signIn(page, "ada", false, [blues]);
  const renamed = {
    ...blues,
    slug: "@e2e-ada/deep-blues",
    title: "Deep blues",
    url: "/@e2e-ada/deep-blues"
  };
  await page.route(
    url => url.pathname === `/api/collections/${encodeURIComponent(blues.slug)}`,
    route =>
      route.request().method() === "PATCH"
        ? route.fulfill({
            json: { collection: renamed, moved: { from: blues.slug, to: renamed.slug } }
          })
        : route.fallback()
  );
  // the server holds it at its new address, and says so to its owner
  await page.route(
    url => url.pathname === `/api/me/collections/${encodeURIComponent(renamed.slug)}/state`,
    route =>
      route.fulfill({
        json: {
          owned: true,
          canCurate: false,
          canDelete: true,
          copy: null,
          votes: {},
          collection: renamed
        }
      })
  );
  // the public read of an account's address, which can only refuse a private one
  const asked: string[] = [];
  page.on("request", request => {
    const { pathname } = new URL(request.url());
    if (request.method() === "GET" && pathname.startsWith("/api/collections/%40"))
      asked.push(pathname);
  });
  await page.goto(blues.url);
  await hydrated(page);
  await page.getByRole("button", { name: "Edit My blues", exact: true }).focus();
  await page.keyboard.press("Enter");
  const title = page.getByRole("textbox", { name: "Title" });
  await expect(title).toBeFocused();
  await title.fill("Deep blues");
  // the page at the new address reads its state once it stands, after anything its address read
  const stands = page.waitForResponse(answer =>
    answer.url().includes(`/api/me/collections/${encodeURIComponent(renamed.slug)}/state`)
  );
  await title.press("Enter");
  await stands;
  await expect(page).toHaveURL(/\/@e2e-ada\/deep-blues$/);
  await expect(page.locator("main h1")).toHaveText("Deep blues");
  expect(asked).toEqual([]);
  // the keyboard the form had is on Edit at the new address, and a reader who listens hears the words were saved
  await expect(page.getByRole("button", { name: "Edit Deep blues", exact: true })).toBeFocused();
  await expect(page.locator("[data-announce]")).toHaveText("Saved.");
});

test("a collection's words edited by keyboard take the focus into the title and back to Edit, under the page's heading", async ({
  page
}) => {
  await signIn(page, "ada", false, [blues]);
  await page.goto(blues.url);
  await hydrated(page);
  const edit = page.getByRole("button", { name: "Edit My blues", exact: true });
  const title = page.getByRole("textbox", { name: "Title" });
  await edit.focus();
  await page.keyboard.press("Enter");
  await expect(title).toBeFocused();
  await expect(page.getByRole("heading", { level: 1, name: "My blues" })).toHaveCount(1);
  await page.keyboard.press("Escape");
  await expect(edit).toBeFocused();
  // Cancel comes after the title and the description, and gives the keyboard back
  await page.keyboard.press("Enter");
  await page.keyboard.press("Tab");
  await page.keyboard.press("Tab");
  await expect(page.getByRole("button", { name: "Cancel" })).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(edit).toBeFocused();
  // words saved as they were close the form the same way
  await page.keyboard.press("Enter");
  await page.keyboard.press("Enter");
  await expect(title).toBeHidden();
  await expect(edit).toBeFocused();
});

test("a collection's title in a list, cut short at its line's end, shows its whole ring to the keyboard", async ({
  page
}) => {
  const long = {
    ...summary,
    title:
      "End to end gradients, a collection whose title keeps going well past the end of its line on any screen at all, so it is cut"
  };
  await fromApi(page, "/collections/rising");
  await page.route(
    url => url.pathname === "/api/collections" && url.searchParams.get("sort") === "rising",
    risingWith(long)
  );
  await page.goto("/collections");
  await hydrated(page);
  await page.locator('main a[href="/collections/rising"]').click();
  const title = page.locator(`main a[href="/${SLUG}/rising"]`);
  await title.focus();
  await page.keyboard.press("Shift+Tab");
  await page.keyboard.press("Tab");
  await expect(title).toBeFocused();
  await expect(title).toHaveCSS("outline-width", "1px");
  // the title is cut short, inside the link: the first box its words run past is the link's own, so its ring stands
  // around the words that show
  expect(
    await title.evaluate(link => {
      const text = document.createTreeWalker(link, NodeFilter.SHOW_TEXT).nextNode()!;
      const words = document.createRange();
      words.selectNodeContents(text);
      const end = words.getBoundingClientRect().right;
      for (let box = text.parentElement; box; box = box.parentElement)
        if (
          getComputedStyle(box).overflowX !== "visible" &&
          end > box.getBoundingClientRect().right + 1
        )
          return link.contains(box);
      return false;
    })
  ).toBe(true);
  // the ring stands past the link by its offset and width; no box around it may cut it
  const cut = await title.evaluate(link => {
    const own = getComputedStyle(link);
    const out = Number.parseFloat(own.outlineOffset) + Number.parseFloat(own.outlineWidth);
    const r = link.getBoundingClientRect();
    const cuts: string[] = [];
    for (let box = link.parentElement; box; box = box.parentElement) {
      const s = getComputedStyle(box);
      if (s.overflowX === "visible" && s.overflowY === "visible") continue;
      const b = box.getBoundingClientRect();
      if (
        r.left - out < b.left ||
        r.top - out < b.top ||
        r.right + out > b.right ||
        r.bottom + out > b.bottom
      )
        cuts.push(box.tagName);
    }
    return cuts;
  });
  expect(cut).toEqual([]);
});

test("a title entered on Saved at once opens the account's collection", async ({ page }) => {
  await signIn(page, "ada", false, [blues]);
  await page.goto("/collections/saved");
  await hydrated(page);
  await expect(page.locator("main").getByRole("heading", { name: "My blues" })).toBeVisible();
  await page.getByRole("searchbox").fill("my blues");
  await page.keyboard.press("Enter");
  await expect(page).toHaveURL(/\/@e2e-ada\/my-blues$/);
});

/* With no connection, on the build a deploy serves: the service worker answers every document, and the account's copy
   its collections. */
for (const viewport of [
  { width: 1600, height: 1000 },
  { width: 390, height: 844 }
])
  test(`with no connection the account's collections open from its copy, loaded whole and from another page, ${viewport.width} wide`, {
    tag: "@served"
  }, async ({ page }) => {
    await page.setViewportSize(viewport);
    const group = page.locator("main").getByRole("heading", { name: "My blues" });
    const own = async () => {
      await expect(page.locator("main h1")).toHaveText("My blues");
      await expect(page.locator(`main article a[href^="/${SEED}"]`)).toBeVisible();
    };
    await signIn(page, "ada", false, [blues]);
    await page.goto("/collections/saved");
    await expect(group).toBeVisible();
    await page.waitForFunction(() => !!navigator.serviceWorker.controller);
    await page.unrouteAll({ behavior: "ignoreErrors" });
    await page.context().setOffline(true);
    await page.goto("/collections/saved");
    await expect(group).toBeVisible();
    await page.goto("/@e2e-ada/my-blues");
    await own();
    await page.goto("/palettes/saved");
    await page.locator("header").getByRole("button", { name: "Your account" }).click();
    await page.getByRole("menuitem", { name: "Your collections" }).click();
    await expect(page).toHaveURL(/\/collections\/saved$/);
    await expect(group).toBeVisible();
    await page.locator("main").getByRole("link", { name: "My blues" }).first().click();
    await expect(page).toHaveURL(/\/@e2e-ada\/my-blues$/);
    await own();
    // deleted here, it leaves for the list, which the copy draws without it
    await page.getByRole("button", { name: "Delete collection" }).click();
    await page.getByRole("button", { name: "Press again to delete" }).click();
    await expect(page).toHaveURL(/\/collections\/saved$/);
    await expect(page.locator("main")).toContainText("No collections yet.");
  });

test("with no connection Your collections' tags answer the account's own, and the popular ones are read once it returns", {
  tag: "@served"
}, async ({ page }) => {
  const group = page.locator("main").getByRole("heading", { name: "My blues" });
  const tags = page.getByRole("toolbar", { name: "Tags" });
  await signIn(page, "ada", false, [blues]);
  await page.goto("/collections/saved");
  await expect(group).toBeVisible();
  await page.waitForFunction(() => !!navigator.serviceWorker.controller);
  await page.unrouteAll({ behavior: "ignoreErrors" });
  await page.context().setOffline(true);
  await page.goto("/collections/saved");
  await expect(group).toBeVisible();
  await page.getByRole("searchbox").fill("blu");
  await expect(tags.getByRole("link", { name: "My blues" })).toBeVisible();
  await page.getByRole("searchbox").fill("");
  await signIn(page, "ada", false, [blues]);
  await page.route("**/api/collections/suggest?*", route =>
    route.fulfill({
      json: { items: [{ title: summary.title, slug: SLUG, href: `/${SLUG}`, colors: ["#3366cc"] }] }
    })
  );
  await page.context().setOffline(false);
  // the row in view, and the next page's
  await expect(tags.getByRole("link", { name: summary.title })).toBeVisible();
  await page
    .getByRole("navigation", { name: "Order" })
    .getByRole("link", { name: /^Popular/ })
    .click();
  await expect(page).toHaveURL(/\/collections$/);
  await expect(tags.getByRole("link", { name: summary.title })).toBeVisible();
});

test("a collection's tags on a page in another language search palettes for the words they show", async ({
  page
}) => {
  await fromApi(page, "/de/collections/rising", `/de/${SLUG}`, `/de/${SLUG}/rising`);
  await page.route(
    url => url.pathname === "/api/collections" && url.searchParams.get("sort") === "rising",
    rising
  );
  const { preview, ...words } = summary;
  await page.route(
    url => url.pathname === `/api/collections/${SLUG}`,
    route =>
      route.fulfill({
        json: {
          ...words,
          // Grabient's tags as a German page reads them
          tags: ["blaue Stunde", "Ozean"],
          items: preview.map(({ seed, ...p }) => ({ kseed: seed, ...p }))
        }
      })
  );
  await page.goto("/de/collections");
  await hydrated(page);
  await page.locator('main a[href="/de/collections/rising"]').click();
  await page.locator(`main a[href="/de/${SLUG}/rising"]`).click();
  const tag = page.getByRole("toolbar").getByRole("link", { name: "blaue Stunde" });
  await expect(tag).toHaveAttribute("href", "/de/palettes/rising?q=blaue+stunde");
  await tag.click();
  await expect(page).toHaveURL(/\/de\/palettes\/rising\?q=blaue\+stunde$/);
  await expect(page.getByRole("searchbox")).toHaveValue("blaue stunde");
});

/** The coins beside a link: its host's, which open under the link's pointer or keyboard focus. */
const coinsBy = (link: Locator) => link.locator("xpath=..").locator("[data-coins] > span");
/** Every coin at one opacity once its motion ends. */
const coinsAt = async (coins: Locator, opacity: string) => {
  for (const coin of await coins.all()) await expect(coin).toHaveCSS("opacity", opacity);
};

test("a collection's tags show their colors under the pointer and keyboard focus, and nothing moves", async ({
  page
}) => {
  await fromApi(page, "/collections/rising", `/${SLUG}`, `/${SLUG}/rising`);
  await page.route(
    url => url.pathname === "/api/collections" && url.searchParams.get("sort") === "rising",
    rising
  );
  const { preview, ...words } = summary;
  await page.route(
    url => url.pathname === `/api/collections/${SLUG}`,
    route =>
      route.fulfill({
        json: {
          ...words,
          tags: ["blue", "zzqx"],
          // the colors each tag's words show in the palettes' search row: none for words it does not read
          tagColors: [["#1d3b8a", "#4a90d9", "#a7d3f2"], []],
          items: preview.map(({ seed, ...p }) => ({ kseed: seed, ...p }))
        }
      })
  );
  await page.goto("/collections");
  await hydrated(page);
  await page.locator('main a[href="/collections/rising"]').click();
  await page.locator(`main a[href="/${SLUG}/rising"]`).click();
  const row = page.getByRole("toolbar", { name: "Tags" });
  const blue = row.getByRole("link", { name: "blue" });
  const coins = coinsBy(blue);
  await expect(coins).toHaveCount(3);
  await expect(coinsBy(row.getByRole("link", { name: "zzqx" }))).toHaveCount(0);
  await coinsAt(coins, "0");
  const before = [await blue.boundingBox(), await row.boundingBox()];
  await blue.hover();
  await coinsAt(coins, "1");
  expect(await coins.evaluateAll(all => all.map(c => getComputedStyle(c).backgroundColor))).toEqual(
    ["rgb(29, 59, 138)", "rgb(74, 144, 217)", "rgb(167, 211, 242)"]
  );
  expect([await blue.boundingBox(), await row.boundingBox()]).toEqual(before);
  await page.mouse.move(0, 0);
  await coinsAt(coins, "0");
  // the row is one stop for the keyboard, after the way back
  await page.locator("main").getByRole("link", { name: "Collections" }).focus();
  await page.keyboard.press("Tab");
  await expect(blue).toBeFocused();
  await coinsAt(coins, "1");
});

test("the collection a saved one came from shows its colors under the pointer and keyboard focus", async ({
  page
}) => {
  const sunny = {
    ...blues,
    id: "e2e-sunny",
    slug: "@e2e-ada/sunny",
    title: "Sunny",
    url: "/@e2e-ada/sunny"
  };
  await signIn(page, "ada", false, [sunny]);
  await page.route(
    url => url.pathname === `/api/me/collections/${encodeURIComponent(sunny.slug)}/state`,
    route =>
      route.fulfill({
        json: {
          owned: true,
          canCurate: false,
          canDelete: true,
          votes: {},
          copy: {
            slug: sunny.slug,
            source: { slug: SLUG, title: summary.title, colors: ["#ff8800", "#3366cc"] },
            behind: false,
            differs: false
          }
        }
      })
  );
  await page.goto(sunny.url);
  await hydrated(page);
  const source = page.locator("main").getByRole("link", { name: summary.title });
  await expect(source).toHaveAttribute("href", `/${SLUG}`);
  const coins = coinsBy(source);
  await expect(coins).toHaveCount(2);
  await coinsAt(coins, "0");
  const line = source.locator("xpath=ancestor::span[@data-saved]");
  const before = [await source.boundingBox(), await line.boundingBox()];
  await source.hover();
  await coinsAt(coins, "1");
  expect([await source.boundingBox(), await line.boundingBox()]).toEqual(before);
  await page.mouse.move(0, 0);
  await coinsAt(coins, "0");
  await source.focus();
  await page.keyboard.press("Shift+Tab");
  await page.keyboard.press("Tab");
  await expect(source).toBeFocused();
  await coinsAt(coins, "1");
});

test("a palette's title stands in its age's place under the pointer and the keyboard, its words in its tooltip, and nothing moves", async ({
  page
}) => {
  await fromApi(page, "/collections/rising", `/${SLUG}`, `/${SLUG}/rising`);
  await page.setViewportSize({ width: 1600, height: 1000 });
  await page.route(
    url => url.pathname === "/api/collections" && url.searchParams.get("sort") === "rising",
    rising
  );
  const { preview, ...words } = summary;
  await page.route(
    url => url.pathname === `/api/collections/${SLUG}`,
    route =>
      route.fulfill({
        json: {
          ...words,
          items: preview.map(({ seed, ...p }) => ({
            kseed: seed,
            ...p,
            title: "Violet hour",
            description: "Cobalt into a gold horizon."
          }))
        }
      })
  );
  await page.route(
    url => url.pathname === "/api/palette-credit",
    route => route.fulfill({ json: { credit: { by: "grabient" } } })
  );
  await page.goto("/collections");
  await hydrated(page);
  await page.locator('main a[href="/collections/rising"]').click();
  await page.locator(`main a[href="/${SLUG}/rising"]`).click();
  const card = page.getByRole("article", { name: "Violet hour palette" });
  const title = card.getByText("Violet hour", { exact: true });
  const age = title.locator("xpath=preceding-sibling::span[1]");
  await expect(title).toHaveCSS("opacity", "0");
  await expect(age).toHaveCSS("opacity", "1");
  const before = [await card.boundingBox(), await title.boundingBox()];
  await card.getByRole("img").hover();
  await expect(title).toHaveCSS("opacity", "1");
  await expect(age).toHaveCSS("opacity", "0");
  expect([await card.boundingBox(), await title.boundingBox()]).toEqual(before);
  // resting on the title says what is said of the palette, then, a step quieter, the age it stands over and who
  // brought it
  await title.hover();
  const tip = page.getByRole("tooltip");
  await expect(tip).toContainText("Cobalt into a gold horizon.");
  await expect(tip.locator("span")).toHaveText(`${(await age.textContent()) ?? ""} · Grabient`);
  await page.mouse.move(0, 0);
  await expect(title).toHaveCSS("opacity", "0");
  // the keyboard in the card opens it as the pointer does
  const edit = card.getByRole("link", { name: "Edit Violet hour" });
  await edit.focus();
  await page.keyboard.press("Shift+Tab");
  await page.keyboard.press("Tab");
  await expect(edit).toBeFocused();
  await expect(title).toHaveCSS("opacity", "1");
});

test("a card with no title says who brought its palette after its age while it is open, in room kept for it", async ({
  page
}) => {
  await fromApi(page, "/collections/rising", `/${SLUG}`, `/${SLUG}/rising`);
  await page.setViewportSize({ width: 1600, height: 1000 });
  await page.route(
    url => url.pathname === "/api/collections" && url.searchParams.get("sort") === "rising",
    rising
  );
  const { preview, ...words } = summary;
  await page.route(
    url => url.pathname === `/api/collections/${SLUG}`,
    route =>
      route.fulfill({
        json: { ...words, items: preview.map(({ seed, ...p }) => ({ kseed: seed, ...p })) }
      })
  );
  await page.route(
    url => url.pathname === "/api/palette-credit",
    route => route.fulfill({ json: { credit: { by: "person", name: "ada" } } })
  );
  await page.goto("/collections");
  await hydrated(page);
  await page.locator('main a[href="/collections/rising"]').click();
  await page.locator(`main a[href="/${SLUG}/rising"]`).click();
  // the list's own cards stand until the collection has drawn
  await expect(page.locator("main h1")).toHaveText(summary.title);
  const card = page.getByRole("article").first();
  await card.getByRole("img").hover();
  const by = card.getByText(" · ada", { exact: true });
  await expect(by).toHaveCSS("opacity", "1");
  /* the card's box and the name's, read in one step of the page: the pointer wakes a card by putting its live twin in
     its place, and a box asked of the one just taken away is none */
  const boxes = () =>
    card.evaluate((_, name) => {
      const card = document.querySelector("main article")!;
      const by = [...card.querySelectorAll("*")].findLast(el => el.textContent === name)!;
      return [card, by].map(el => {
        const { x, y, width, height } = el.getBoundingClientRect();
        return [x, y, width, height];
      });
    }, " · ada");
  const shown = await boxes();
  // away from the card the name is unseen in the room it keeps, and the line holds still
  await page.mouse.move(0, 0);
  await expect(by).toHaveCSS("opacity", "0");
  expect(await boxes()).toEqual(shown);
  await expect(page.getByRole("tooltip")).toBeHidden();
});

test("in another language a card wears its palette's written title as it was written, and its tooltip what the colors call it there", async ({
  page
}) => {
  await fromApi(page, "/de/collections/rising", `/de/${SLUG}`, `/de/${SLUG}/rising`);
  await page.setViewportSize({ width: 1600, height: 1000 });
  await page.route(
    url => url.pathname === "/api/collections" && url.searchParams.get("sort") === "rising",
    rising
  );
  const { preview, ...words } = summary;
  await page.route(
    url => url.pathname === `/api/collections/${SLUG}`,
    route =>
      route.fulfill({
        json: { ...words, items: preview.map(({ seed, ...p }) => ({ kseed: seed, ...p })) }
      })
  );
  const asked: (string | null)[] = [];
  await page.route(
    url => url.pathname === "/api/palette-facts",
    route => {
      asked.push(new URL(route.request().url()).searchParams.get("lang"));
      return route.fulfill({
        json: {
          written: {
            title: "Violet hour",
            view: { style: "linearGradient", steps: 7, angle: 90 }
          },
          heldBy: []
        }
      });
    }
  );
  await page.goto("/de/collections");
  await hydrated(page);
  await page.locator('main a[href="/de/collections/rising"]').click();
  await page.locator(`main a[href="/de/${SLUG}/rising"]`).click();
  const card = page.getByRole("article").first();
  await card.getByRole("img").hover();
  const title = card.getByText("Violet hour", { exact: true });
  await expect(title).toHaveCSS("opacity", "1");
  expect(asked).toContain("de");
  await title.hover();
  await expect(page.getByRole("tooltip")).toContainText(/, linearer Farbverlauf/);
});

test("the owner titles a palette on its card, an undo takes the title back, and the palette's page is called by it", async ({
  page
}) => {
  await signIn(page, "ada", false, [blues]);
  const sent: unknown[] = [];
  page.on("request", request => {
    if (request.method() === "POST" && new URL(request.url()).pathname === "/api/me/sync")
      for (const change of (request.postDataJSON() as { mutations?: { op: unknown }[] })
        .mutations ?? [])
        sent.push(change.op);
  });
  await page.goto(blues.url);
  await hydrated(page);
  const card = page.locator("main article").first();
  await card.getByRole("img").hover();
  await card.getByRole("button", { name: "Add a title" }).click();
  const field = card.getByRole("textbox", { name: "Palette title" });
  await expect(field).toBeFocused();
  await field.fill("Hallowe'en Night");
  await page.keyboard.press("Enter");
  const named = card.getByRole("button", { name: "Rename Hallowe'en Night" });
  await expect(named).toBeFocused();
  await expect
    .poll(() => sent)
    .toContainEqual(
      expect.objectContaining({
        op: "collection.name",
        slug: blues.slug,
        seed: SEED,
        view: { style: "linearGradient", steps: 7, angle: 90 },
        title: "Hallowe'en Night"
      })
    );
  await page.keyboard.press("ControlOrMeta+z");
  await expect(card.getByRole("button", { name: "Add a title" })).toBeVisible();
  await page.keyboard.press("ControlOrMeta+Shift+z");
  await expect(named).toBeVisible();
  // its page, opened from the collection, is called by the collection's title for it
  await card.getByRole("link", { name: "Edit Hallowe'en Night" }).focus();
  await page.keyboard.press("Enter");
  await expect(page).toHaveURL(new RegExp(`/${SEED}`));
  await expect(page.getByRole("region", { name: "Hallowe'en Night" })).toBeVisible();
});

for (const [width, words] of [
  [1600, true],
  [390, false]
] as const)
  test(`at ${width} pixels a saved copy behind its collection is brought up to it by a press that says so, ${
    words ? "in words at the row's start" : "its icon at the row's end"
  }`, async ({ page }) => {
    await page.setViewportSize({ width, height: 1000 });
    const copy = {
      ...blues,
      id: "e2e-copy",
      slug: "@e2e-ada/end-to-end-gradients",
      title: summary.title,
      url: "/@e2e-ada/end-to-end-gradients"
    };
    await signIn(page, "ada", false, [copy]);
    await fromApi(page, "/collections/rising");
    await page.route(
      url => url.pathname === "/api/collections" && url.searchParams.get("sort") === "rising",
      rising
    );
    const { preview, ...said } = summary;
    await page.route(`**/api/collections/${SLUG}`, route =>
      route.fulfill({
        json: { ...said, items: preview.map(({ seed, ...p }) => ({ kseed: seed, ...p })) }
      })
    );
    await page.route(
      url => url.pathname === `/api/me/collections/${SLUG}/state`,
      route =>
        route.fulfill({
          json: {
            owned: false,
            canCurate: false,
            canDelete: false,
            votes: {},
            copy: {
              slug: copy.slug,
              source: { slug: SLUG, title: summary.title, colors: [] },
              behind: true,
              differs: true
            }
          }
        })
    );
    await page.goto("/collections");
    await hydrated(page);
    await page.locator('main a[href="/collections/rising"]').click();
    await page.locator(`main a[href="/${SLUG}/rising"]`).click();
    const update = page.getByRole("button", { name: "Update your copy" });
    const saved = page.getByRole("link", { name: "Saved", exact: true });
    const addAll = page.getByRole("button", { name: "Add all to selection" });
    await expect(update).toHaveCount(1);
    await expect(update).toBeVisible();
    const [at, after, before] = await Promise.all(
      [update, saved, addAll].map(press => press.boundingBox())
    );
    if (words) {
      expect(await update.textContent()).toContain("Update your copy");
      expect(at!.x).toBeLessThan(before!.x);
      await update.hover();
      await expect(page.getByRole("tooltip")).toHaveText(
        "Brings in what changed here since you saved it. Your own changes stay."
      );
      await saved.hover();
      await expect(page.getByRole("tooltip")).toHaveText("Open your saved copy");
    } else {
      expect(at!.x).toBeGreaterThan(after!.x);
      expect(at!.y).toBe(after!.y);
    }
  });

test("a public collection lists every palette's colors under its cards: each by its name and a link where its card leads, a press copies a code and says so over it, and the arrows walk the codes from one Tab stop", async ({
  page,
  context
}) => {
  await fromApi(page, "/collections/rising", `/${SLUG}`, `/${SLUG}/rising`);
  await context.grantPermissions(["clipboard-read", "clipboard-write"]);
  await page.route(
    url => url.pathname === "/api/collections" && url.searchParams.get("sort") === "rising",
    rising
  );
  const { preview, ...words } = summary;
  const OTHER = "kS7Q8Yy5S_SChv0";
  await page.route(
    url => url.pathname === `/api/collections/${SLUG}`,
    route =>
      route.fulfill({
        json: {
          ...words,
          itemCount: 3,
          items: [
            // the collection's own title, the title written for the palette, and neither: its colors' name
            { kseed: SEED, ...preview[0], seed: undefined, title: "Violet hour" },
            {
              kseed: OTHER,
              style: "linearSwatches",
              steps: 5,
              angle: 90,
              likes: 0,
              createdAt: 1,
              position: 1,
              written: "Dusk over the mesa"
            },
            {
              kseed: "kQAAAAfwA_4",
              style: "radialSwatches",
              steps: 5,
              angle: 0,
              likes: 0,
              createdAt: 1,
              position: 2
            }
          ]
        }
      })
  );
  await page.goto("/collections");
  await hydrated(page);
  await page.locator('main a[href="/collections/rising"]').click();
  await page.locator(`main a[href="/${SLUG}/rising"]`).click();
  const codes = page.getByRole("region", { name: "Hex codes" });
  await expect(codes.getByRole("heading", { level: 2, name: "Hex codes" })).toBeVisible();
  const rows = codes.getByRole("listitem");
  await expect(rows).toHaveCount(3);
  await expect(rows.nth(0).getByRole("link")).toHaveText("Violet hour");
  await expect(rows.nth(1).getByRole("link")).toHaveText("Dusk over the mesa");
  // a palette no one titled goes by what its colors are called, as its card does
  await expect(rows.nth(2).getByRole("link")).toHaveText(/\S/);
  await expect(rows.nth(2).getByRole("link")).not.toHaveText(/Violet|Dusk/);
  // each name leads to the palette's page in the view the collection saved it in
  await expect(rows.nth(1).getByRole("link")).toHaveAttribute(
    "href",
    `/${OTHER}?style=linearSwatches&steps=5`
  );
  // the colors its card shows, each a code: a blend's own, and a band each of a palette drawn as bands
  const first = rows.nth(0).getByRole("button");
  const count = await first.count();
  expect(count).toBeGreaterThanOrEqual(2);
  for (const text of await first.allTextContents()) expect(text).toMatch(/^#[0-9a-f]{6}$/);
  await expect(rows.nth(1).getByRole("button")).toHaveCount(5);
  // a press copies the code, which says so over itself for a moment and stands where it stood
  const code = (await first.nth(0).textContent()) ?? "";
  await first.nth(0).scrollIntoViewIfNeeded();
  const stood = await first.nth(0).boundingBox();
  await first.nth(0).click();
  await expect.poll(() => page.evaluate(() => navigator.clipboard.readText())).toBe(code);
  await expect(first.nth(0)).toHaveAttribute("data-said", "Copied");
  expect(await first.nth(0).boundingBox()).toEqual(stood);
  await expect(first.nth(0)).not.toHaveAttribute("data-said", "Copied");
  // one Tab stop however many codes, on the code focused last: a press moves it, and so do the arrows, down a strip and
  // across to the one beside it, End to the last, Home to the first
  const stops = codes.getByRole("list").locator('button[tabindex="0"]');
  await expect(stops).toHaveCount(1);
  await expect(first.nth(0)).toHaveAttribute("tabindex", "0");
  await page.keyboard.press("ArrowDown");
  await expect(first.nth(1)).toBeFocused();
  await page.keyboard.press("ArrowRight");
  await expect(rows.nth(1).getByRole("button").nth(1)).toBeFocused();
  await expect(stops).toHaveCount(1);
  await rows.nth(2).getByRole("button").first().click();
  await page.keyboard.press("ArrowLeft");
  await expect(rows.nth(1).getByRole("button").first()).toBeFocused();
  await expect(stops).toHaveCount(1);
  await expect(rows.nth(1).getByRole("button").first()).toHaveAttribute("tabindex", "0");
  await page.keyboard.press("End");
  await expect(rows.nth(2).getByRole("button").last()).toBeFocused();
  // a key held with Alt is the browser's own
  await page.keyboard.press("Alt+ArrowLeft");
  await expect(rows.nth(2).getByRole("button").last()).toBeFocused();
  await page.keyboard.press("Home");
  await expect(first.nth(0)).toBeFocused();
  await expect(stops).toHaveCount(1);
});

/* an address that names one color, as the heading reads it */
const PINK = "pink-colors";
/** A public collection of one color, as its public read brings it: two palettes, the color, its shades and one set that
    goes with it. */
const pinks = () => {
  const { preview, ...words } = summary;
  const item = { ...preview[0], seed: undefined };
  return {
    ...words,
    slug: PINK,
    title: "End to end pinks",
    itemCount: 2,
    items: [
      { ...item, kseed: SEED, written: "Violet hour" },
      // four colors saved as six bands: its card shows six, four of which are none of its own
      { ...item, kseed: "kEf_W4H_cKYToMoxTMnwA", style: "linearSwatches", steps: 6, position: 1 }
    ],
    color: {
      name: "pink",
      hex: "#ffc0cb",
      related: [
        { kind: "shades", colors: ["#ffeaed", "#ffc0cb", "#471422"], seed: SEED },
        { kind: "complementary", colors: ["#ffc0cb", "#b5fff7"], seed: SEED }
      ]
    }
  };
};
/** Opens a collection the way a reader in the app does, from Rising, its public read answered with `doc`, which the page
    is drawn from. The same page as the server draws it is reading.spec.ts's. */
async function openIn(page: Page, doc: { slug: string; [key: string]: unknown }) {
  const { items: _items, color: _color, ...words } = doc as Record<string, unknown>;
  await fromApi(page, "/collections/rising", `/${doc.slug}`, `/${doc.slug}/rising`);
  await page.route(
    url => url.pathname === "/api/collections" && url.searchParams.get("sort") === "rising",
    risingWith({ ...words, preview: summary.preview })
  );
  await page.route(
    url => url.pathname === `/api/collections/${doc.slug}`,
    route => route.fulfill({ json: doc })
  );
  await page.goto("/collections");
  await hydrated(page);
  await page.locator('main a[href="/collections/rising"]').click();
  await page.locator(`main a[href="/${doc.slug}/rising"]`).click();
}

/** Where every name and every bar of a page's color lists stands on it. */
const places = (page: Page) =>
  page.evaluate(() =>
    [...document.querySelectorAll("section li a, section li button")].map(el => {
      const { x, y, width, height } = el.getBoundingClientRect();
      return [x, y + scrollY, width, height].map(Math.round).join();
    })
  );

test("the Color format over a collection's codes is the reader's own: every code is shown and copied in it, here and in the heading, and nothing moves", async ({
  page,
  context
}) => {
  await context.grantPermissions(["clipboard-read", "clipboard-write"]);
  await openIn(page, pinks());
  const kin = page.getByRole("region", { name: "Shades and matching colors" });
  const codes = page.getByRole("region", { name: /^(Hex|RGB|HSL|OKLCH) codes$/ });
  const format = page.getByRole("radiogroup", { name: "Color format" });
  // one control for both lists, at the head of the first
  await expect(format).toHaveCount(1);
  await expect(kin.getByRole("radiogroup")).toHaveCount(1);
  await expect(format.getByRole("radio", { name: "Hex" })).toBeChecked();
  const shade = kin.getByRole("listitem").first().getByRole("button").nth(1);
  const heading = page
    .locator("main h1")
    .locator("xpath=..")
    .getByRole("button", { name: /^Copy / });
  // the lists stand once their code has come
  await expect(shade).toHaveText("#ffc0cb");
  await expect(codes.getByRole("listitem")).toHaveCount(2);
  const drawn = await places(page);
  for (const [name, pink, bars] of [
    ["RGB", "rgb(255 192 203)", /^rgb\(\d+ \d+ \d+\)$/],
    ["HSL", "hsl(349.5 100% 87.6%)", /^hsl\([\d.]+ [\d.]+% [\d.]+%\)$/],
    ["OKLCH", "oklch(86.77% 0.0735 7.09)", /^oklch\([\d.]+% [\d.]+ ([\d.]+|none)\)$/],
    ["Hex", "#ffc0cb", /^#[0-9a-f]{6}$/]
  ] as const) {
    await format.getByRole("radio", { name }).click();
    await expect(shade).toHaveText(pink);
    await expect(shade).toHaveAccessibleName(`Copy ${pink}`);
    await expect(heading).toHaveText(pink);
    await expect(codes.getByRole("heading", { level: 2 })).toHaveText(`${name} codes`);
    // the strips on screen change with the press, and the ones past it a moment after
    await expect(codes.getByRole("button").last()).toHaveText(bars);
    for (const text of await codes.getByRole("button").allTextContents())
      expect(text).toMatch(bars);
    // every name and every bar stands where it stood
    expect(await places(page)).toEqual(drawn);
    await shade.click();
    await expect.poll(() => page.evaluate(() => navigator.clipboard.readText())).toBe(pink);
    await expect(shade).not.toHaveAttribute("data-said", "Copied");
  }
  // a palette drawn as bands lists the bands its card shows, not the colors it was made of
  await expect(codes.getByRole("listitem").nth(1).getByRole("button")).toHaveCount(6);
});

test("on a phone the heading's code finds its room in every Color format, and nothing under it moves", async ({
  page
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await openIn(page, pinks());
  const codes = page.getByRole("region", { name: /^(Hex|RGB|HSL|OKLCH) codes$/ });
  await expect(codes.getByRole("listitem")).toHaveCount(2);
  const facts = page.locator("main h1").locator("xpath=..").locator("> span").last();
  const heading = facts.getByRole("button", { name: /^Copy / });
  const drawn = await places(page);
  for (const [name, pink] of [
    ["RGB", "rgb(255 192 203)"],
    ["HSL", "hsl(349.5 100% 87.6%)"],
    ["OKLCH", "oklch(86.77% 0.0735 7.09)"],
    ["Hex", "#ffc0cb"]
  ] as const) {
    await page
      .getByRole("radiogroup", { name: "Color format" })
      .getByRole("radio", { name })
      .click();
    await expect(heading).toHaveText(pink);
    expect(await places(page)).toEqual(drawn);
    // whole: every word on one line of its own, and none past the page's edge
    const cut = await facts.evaluate(row =>
      [...row.children]
        .filter(el => {
          const { right, height } = el.getBoundingClientRect();
          return right > innerWidth - 16 || height > 24 || el.scrollWidth > el.clientWidth + 1;
        })
        .map(el => el.textContent)
    );
    expect(cut).toEqual([]);
  }
});

test("Settings says the Color format chosen over a collection's codes, and a choice there is the codes'", async ({
  page
}) => {
  await openIn(page, pinks());
  const format = page.getByRole("radiogroup", { name: "Color format" });
  const kept = () => page.evaluate(() => localStorage.getItem("grabient-colors"));
  // codes are hex until a reader chooses, and a press on the Hex they already show is a choice as any other
  expect(await kept()).toBeNull();
  await format.getByRole("radio", { name: "Hex" }).click();
  expect(await kept()).toBe("hex");
  await format.getByRole("radio", { name: "RGB" }).click();
  await expect(page.getByRole("region", { name: "RGB codes" })).toBeVisible();
  expect(await kept()).toBe("rgb");
  // as another tab's Settings writes it
  const settings = await page.context().newPage();
  await settings.goto("/settings");
  await hydrated(settings);
  const setting = settings.locator("#color-format").getByRole("button");
  await expect(setting).toHaveAccessibleName("Color format: RGB");
  await setting.click();
  await expect(setting).toHaveAccessibleName("Color format: HSL");
  await expect(format.getByRole("radio", { name: "HSL" })).toBeChecked();
  await expect(
    page.getByRole("region", { name: "HSL codes" }).getByRole("button").last()
  ).toHaveText(/^hsl\(/);
});

test("a collection's codes follow its cards: drawn as another style or in another order, the strips are drawn anew", async ({
  page
}) => {
  await openIn(page, pinks());
  const codes = page.getByRole("region", { name: "Hex codes" });
  const second = codes.getByRole("listitem").nth(1);
  await expect(second.getByRole("button")).toHaveCount(6);
  const link = second.getByRole("link");
  await expect(link).toHaveAttribute("href", /style=linearSwatches&steps=6/);
  // the selection opened over the page changes its address, and nothing the lists show: they stand as they are
  const drawn = await second.elementHandle();
  await page
    .locator("main article")
    .last()
    .getByRole("button", { name: "Add to selection" })
    .focus();
  await page.keyboard.press("Enter");
  await page
    .getByRole("button", { name: /^Selection/ })
    .first()
    .click();
  await expect(page).toHaveURL(/[?&]selection/);
  await page.getByRole("button", { name: "Close selection" }).click();
  await expect(page).not.toHaveURL(/[?&]selection/);
  expect(await drawn!.evaluate(li => li.isConnected)).toBe(true);
  await page.getByRole("button", { name: /^Appearance/ }).click();
  await page.getByRole("button", { name: "Linear", exact: true }).click();
  // blended, it shows no color of its own but the ones it runs between
  await expect(second.getByRole("button")).toHaveCount(4);
  await expect(link).toHaveAttribute("href", /^\/kEf_W4H_cKYToMoxTMnwA(\?steps=6)?$/);
});

test("an owner's page of their public collection of one color, drawn from the account's copy, holds its shades as every reader's does", async ({
  page
}) => {
  const teal = { ...summary, slug: "teal-gradients", title: "Teal gradients", owner: blues.owner };
  await signIn(page, "ada", false, [
    { ...blues, ...teal, id: "e2e-teal", visibility: "public", url: "/teal-gradients" }
  ]);
  await page.route(
    url => url.pathname === "/api/collections" && url.searchParams.get("sort") === "rising",
    risingWith(teal)
  );
  /* the copy holds it, so no public read brings the color */
  await page.route(
    url => url.pathname === "/api/collections/teal-gradients",
    route => route.abort()
  );
  await page.goto("/collections");
  await hydrated(page);
  await page.locator('main a[href="/collections/rising"]').click();
  await page.locator('main a[href="/teal-gradients/rising"]').click();
  await expect(page.locator("main h1")).toHaveText("Teal gradients");
  const kin = page.getByRole("region", { name: "Shades and matching colors" });
  await expect(kin.getByRole("listitem")).toHaveCount(5);
  await expect(kin.getByRole("button", { name: "Copy #008080" })).toHaveCount(5);
  await expect(page.getByRole("radiogroup", { name: "Color format" })).toHaveCount(1);
});

test("a reader who chose a format is never shown another: not in the heading and not in the codes, as the page's document is drawn and taken over", async ({
  page
}) => {
  const list = await page.request.get("/api/collections?limit=24");
  const slugs: string[] = (await list.json()).items.map((c: { slug: string }) => c.slug);
  const slug = slugs.find(slug => /^(pink|blue|red|green)-/.test(slug)) ?? slugs[0];
  test.skip(!slug, "the local database holds no collection");
  await page.addInitScript(() => {
    localStorage.setItem("grabient-colors", "rgb");
    /* what a reader can see of each code, frame by frame, from the document's first */
    const seen: string[] = [];
    Object.assign(window, { seen });
    const look = () => {
      for (const el of document.querySelectorAll(
        "main section li button span, main [data-as] > button > span"
      )) {
        const { top, bottom } = el.getBoundingClientRect();
        if (bottom < 0 || top > innerHeight) continue;
        const { visibility, fontSize } = getComputedStyle(el);
        const before = getComputedStyle(el, "::before").content;
        const text = before.startsWith('"')
          ? before.slice(1, -1)
          : fontSize === "0px"
            ? ""
            : el.textContent;
        const kind =
          visibility === "visible" && text ? text.replace(/[^a-z#].*/, "").slice(0, 3) : "";
        if (kind && !seen.includes(kind)) seen.push(kind);
      }
      /* deep in the page from the first frame that holds it, as a reload leaves a reader */
      document.querySelector("main section ol")?.scrollIntoView();
      requestAnimationFrame(look);
    };
    requestAnimationFrame(look);
  });
  await page.goto(`/${slug}`);
  await hydrated(page);
  await expect(
    page.getByRole("region", { name: "RGB codes" }).getByRole("button").first()
  ).toHaveText(/^rgb\(/);
  expect(await page.evaluate(() => (window as unknown as { seen: string[] }).seen)).toEqual([
    "rgb"
  ]);
  // and the document itself says the codes in hex, which is what a search reads
  const sent = await (await page.request.get(`/${slug}`)).text();
  expect(sent).toMatch(/<span>#[0-9a-f]{6}<\/span>/);
  expect(sent).not.toContain("<span>rgb(");
});

test("an admin's page of a public collection names its hex codes' palettes as every reader's does, once the read of the collection as an admin sees it lands", async ({
  page
}) => {
  await signIn(page, "admin", true);
  await fromApi(page, "/collections/rising");
  await page.route(
    url => url.pathname === "/api/collections" && url.searchParams.get("sort") === "rising",
    rising
  );
  const { preview, ...words } = summary;
  const item = { kseed: SEED, ...preview[0], seed: undefined };
  // the public read brings the title written for the palette; the admin's own read of the collection brings none
  await page.route(`**/api/collections/${SLUG}`, route =>
    route.fulfill({ json: { ...words, items: [{ ...item, written: "Dusk over the mesa" }] } })
  );
  let asked = 0;
  await page.route(`**/api/me/collections/${SLUG}/state*`, route => {
    asked++;
    return route.fulfill({
      json: {
        owned: false,
        canCurate: true,
        canDelete: true,
        copy: null,
        votes: {},
        notes: [],
        collection: { ...words, items: [item] }
      }
    });
  });
  await page.route("**/api/me/palettes?*", route => route.fulfill({ json: { liked: [] } }));
  await page.goto("/collections");
  await hydrated(page);
  await page.locator('main a[href="/collections/rising"]').click();
  await page.locator(`main a[href="/${SLUG}/rising"]`).click();
  const name = page
    .getByRole("region", { name: "Hex codes" })
    .getByRole("listitem")
    .getByRole("link");
  await expect(name).toHaveText("Dusk over the mesa");
  // the admin's read has landed: the card offers its curation, and the row is named as it was
  await expect(
    page.locator("main article").first().getByRole("button", { name: "Set view" })
  ).toBeEnabled();
  expect(asked).toBeGreaterThan(0);
  await expect(name).toHaveText("Dusk over the mesa");
});
