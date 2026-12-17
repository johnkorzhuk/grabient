import { renderToString } from "@solidjs/web";
import { describe, expect, test } from "vitest";
import { adHref, ListAd } from "./ListAd.tsx";

/** The words of the markup, as a reader reads them. */
const text = (markup: string) =>
  markup
    .replace(/<!--.*?-->/g, "")
    .replace(/<[^>]*>/g, " ")
    .replace(/\s+/g, " ")
    .trim();

describe("the ad in a palette list's first cell", () => {
  test("leads to Pixeleye in a new tab, naming Grabient as the visit's source and its place as the content", () => {
    const html = renderToString(() => <ListAd place="palettes" />);
    const link = html.match(/<a [^>]*>/)![0];
    expect(link).toContain(`href="${adHref("palettes").replaceAll("&", "&amp;")}"`);
    expect(link).toContain('target="_blank"');
    // the referrer the site sends stays, where other links to other sites drop it, so Pixeleye sees grabient.com
    expect(link).toContain('rel="sponsored noopener"');
    const address = new URL(adHref("collection-search"));
    expect(address.origin + address.pathname).toBe("https://pixeleye.app/");
    expect(Object.fromEntries(address.searchParams)).toEqual({
      utm_source: "grabient",
      utm_content: "collection-search"
    });
  });

  test("says what the drawing says, in its language, then where it leads and that it is an ad", () => {
    const html = renderToString(() => <ListAd place="palettes" />);
    expect(html).toMatch(/<span[^>]*lang="en"[^>]*>\s*Pixel Eye: How good is your eye, really\?/);
    expect(text(html)).toMatch(/Play now\. pixeleye\.app Ad \(opens in a new tab\)$/);
    // the pictures are the drawing those words say: nothing more for a screen reader (a bare alt is an empty one)
    const pictures = [...html.matchAll(/<img [^>]*>/g)].map(img => img[0]);
    expect(pictures).toHaveLength(2);
    for (const picture of pictures) expect(picture).toMatch(/ alt(="")?[ >]/);
  });

  test("lays the moving picture in at once in a list and as it comes near in the editor, the still one only when shown", () => {
    const list = renderToString(() => <ListAd place="palettes" />);
    const similar = renderToString(() => <ListAd place="editor" />);
    expect(list.match(/loading="lazy"/g)).toHaveLength(1);
    expect(similar.match(/loading="lazy"/g)).toHaveLength(2);
    // the still picture is the lazy one of a list's two
    const [moving, still] = [...list.matchAll(/<img [^>]*>/g)].map(img => img[0]);
    expect(moving).not.toContain('loading="lazy"');
    expect(still).toContain('loading="lazy"');
  });
});
