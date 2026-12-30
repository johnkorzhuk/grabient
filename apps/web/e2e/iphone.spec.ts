import { expect, type Page, test } from "@playwright/test";

/* What a finger does in the engine every browser on an iPhone is made of. It sends a tap's click only to what listens for
   one itself (@grabient/ui/pointer.ts `tappable`), which no other engine asks: the tests that tap in Chromium pass
   either way, and for ten weeks a card's presses were out of an iPhone's reach with nothing to say so. */

const SEED = "kS7CQ31Do6asvY-";

/** Opens a page and waits until it is the app's. A palette's page plays the reader's own choice of effect where its
    address names no style; this reader chose the gradient. */
async function open(page: Page, address: string) {
  await page.addInitScript(() => localStorage.setItem("grabient-effect", '{"kind":null}'));
  await page.goto(address);
  await page.waitForFunction(() => !("$_TSR" in window));
}

for (const [where, address] of [
  ["a list", "/palettes"],
  ["the sheet under a palette", `/${SEED}`]
] as const)
  test(`a tap on a palette's picture in ${where} shows its presses, and they take one`, {
    tag: "@iphone"
  }, async ({ page }) => {
    await open(page, address);
    const card = page.locator("main article").nth(1);
    const picture = card.getByRole("img").first();
    const add = card.getByRole("button", { name: "Add to selection" });
    const shown = card.locator("[data-open]");
    // the sheet's palettes come for a reader who has touched the page, as they near them
    if (address !== "/palettes") await page.getByRole("img", { name: "The gradient" }).tap();
    await expect(async () => {
      await page.evaluate(() => scrollBy(0, innerHeight));
      await expect(picture).toBeVisible({ timeout: 500 });
    }).toPass();
    await picture.scrollIntoViewIfNeeded();
    await expect(shown).toHaveCount(0);
    await picture.tap();
    await expect(shown).toHaveCount(1);
    await add.tap();
    await expect(card.getByRole("button", { name: "Remove from selection" })).toBeVisible();
    // the card stays open under the finger, and a tap on its picture closes it
    await expect(shown).toHaveCount(1);
    await picture.tap();
    await expect(shown).toHaveCount(0);
    await picture.tap();
    const edit = card.getByRole("link", { name: /^Edit / });
    const to = new URL((await edit.getAttribute("href")) ?? "", page.url()).pathname;
    await edit.tap();
    await expect(page).toHaveURL(url => url.pathname === to);
    await expect(page.getByRole("button", { name: "Undo" })).toBeAttached();
  });

test("a tap on the editor's picture shows the presses over it, and another puts them away", {
  tag: "@iphone"
}, async ({ page }) => {
  await open(page, `/${SEED}`);
  const stage = page.locator("[data-picture-stage]");
  await expect(page.getByRole("button", { name: "Undo" })).toBeAttached();
  await expect(stage).not.toHaveAttribute("data-shown");
  await page.getByRole("img", { name: "The gradient" }).tap();
  await expect(stage).toHaveAttribute("data-shown");
  await page.getByRole("img", { name: "The gradient" }).tap();
  await expect(stage).not.toHaveAttribute("data-shown");
});
