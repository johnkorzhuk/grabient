import { t } from "@grabient/i18n";
import type { FrameLink } from "@grabient/ui/PageFrame.tsx";
import { getRouteApi } from "@tanstack/solid-router";
import { GITHUB_REPO, relTo } from "../lib/rel.ts";
import { marked } from "./connection.ts";

/* The links the frame offers on every page, in the reader's language and the address's: a frame's link is a plain
   link, which the app routes itself (navigation.ts), so it carries the page's language prefix like any other. */

/** What the server knows of the site itself and every page draws by, read before the first render (the root route's
    loader) and sent with the document, so both sides draw the same and no page asks for it. */
export interface SiteFacts {
  /** the stars the code has on GitHub, or null where none is kept */
  stars: number | null;
  /** whether readers see the newsletter: an admin turns it on (Site features), and admins see it before then */
  newsletter: boolean;
}
const root = getRouteApi("__root__");
/** The site's facts, for a component. */
export const siteFacts = (): (() => SiteFacts) => root.useLoaderData() as () => SiteFacts;

/** The code on GitHub: its name and its stars, in a new tab. */
export const codeLink = (stars: number | null): FrameLink => ({
  href: GITHUB_REPO,
  label: "GitHub",
  external: true,
  stars
});

/** A page of the frame's own navigation or footer. */
export type FramePage = "settings" | "bindings" | "mcp" | "newsletter" | "about" | "contact";
const NAV: readonly { page: FramePage; href: string; label: () => string; keyboard?: true }[] = [
  { page: "settings", href: "/settings", label: () => t("Settings") },
  { page: "bindings", href: "/bindings", label: () => t("Shortcuts"), keyboard: true },
  { page: "mcp", href: "/mcp-server", label: () => "MCP" },
  { page: "newsletter", href: "/newsletter", label: () => t("Newsletter") },
  { page: "about", href: "/about", label: () => t("About") },
  { page: "contact", href: "/contact", label: () => t("Contact") }
];

/** The brand pages' navigation, the page on screen marked, the code on GitHub last: the one link that leaves. The
    newsletter is there once it is shown (`newsletter`). */
export function navLinks(
  current: FramePage | null,
  stars: number | null,
  href: (to: string) => string,
  newsletter: boolean
): FrameLink[] {
  return marked([
    ...NAV.filter(link => newsletter || link.page !== "newsletter").map(link => ({
      href: href(link.href),
      rel: relTo(href(link.href)),
      label: link.label(),
      current: link.page === current,
      keyboard: link.keyboard
    })),
    codeLink(stars)
  ]);
}

/** The footer's links, the page on screen marked: the gradient generator, the privacy policy, how an AI app is
    connected, what Grabient is, then the code. The privacy policy stays on every page: Google's sign-in asks that the home page itself link it,
    and California's law that a site taking email addresses link it there in the word privacy. The Terms are linked
    where they are agreed to, on the sign-in page (LoginPage.tsx), and nowhere else. About stands here because the
    account's menu, its only other way from a list, is drawn when a reader opens it: the footer is a plain link on
    every page, which a search engine reads when it picks the links it shows under the site's result, and by which it
    knows what the generator's page is. */
export function footerLinks(
  current: "generator" | "privacy" | "mcp" | "about" | null,
  stars: number | null,
  href: (to: string) => string
): FrameLink[] {
  const own = (to: string, label: string, here = false): FrameLink => ({
    href: href(to),
    rel: relTo(href(to)),
    label,
    current: here
  });
  return marked([
    own("/gradient-generator", t("Gradient generator"), current === "generator"),
    own("/privacy", t("Privacy"), current === "privacy"),
    own("/mcp-server", "MCP", current === "mcp"),
    own("/about", t("About"), current === "about"),
    codeLink(stars)
  ]);
}
