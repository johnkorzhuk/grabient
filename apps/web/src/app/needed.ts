import { isServer } from "@solidjs/web";
import { type AnyRouter, redirect } from "@tanstack/solid-router";
import { otherBuild } from "./build-watch.ts";
import { offline } from "./connection.ts";

/* The code a page is drawn from comes in pieces, asked for as a reader moves to it. A piece may never come: a deploy
   takes the files of the build this tab runs away. */

/* how long the site has to say which build it is by now */
const ASK_MS = 5000;
let moved = false;
/** Follows the router from its start, which tells a move from the load of the page the document opens with. */
export function watchMoves(router: AnyRouter): void {
  router.subscribe("onBeforeLoad", ({ fromLocation }) => {
    moved ||= !!fromLocation;
  });
}

/** Brings code a page's loader cannot do without. Where it does not come and the site is another build's by now, the page
    at `href` loads whole, with that build, and the one the reader leaves stands until it does. Of the same build it is
    asked for once more: Safari's engine lets go of all that a page has asked for as its reader leaves it, and one on
    their way to another page is never led back here. With no connection the failure is the page's own to say, and so is
    one of the page the document opened with, which would load again for as long as it fails. */
export async function needed<T>(bring: () => Promise<T>, href: string): Promise<T> {
  try {
    return await bring();
  } catch (reason) {
    if (isServer || !moved || offline()) throw reason;
    const site = await fetch("/api/build", {
      cache: "no-store",
      credentials: "omit",
      signal: AbortSignal.timeout(ASK_MS)
    }).catch(() => null);
    if (!site) throw reason;
    if (otherBuild(site)) throw redirect({ href, reloadDocument: true });
    return bring();
  }
}
