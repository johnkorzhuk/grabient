import { isServer } from "@solidjs/web";
import { type AnyRouter, redirect } from "@tanstack/solid-router";
import { offline } from "./connection.ts";

/* The code a page is drawn from comes in pieces, asked for as a reader moves to it. A piece may never come: a deploy
   takes the files of the build this tab runs away. */

let moved = false;
/** Follows the router from its start, which tells a move from the load of the page the document opens with. */
export function watchMoves(router: AnyRouter): void {
  router.subscribe("onBeforeLoad", ({ fromLocation }) => {
    moved ||= !!fromLocation;
  });
}

/** Code a page's loader cannot do without. Where it does not come the page at `href` loads whole, with the build that
    serves it now, and the one the reader leaves stands until it does. With no connection the failure is the page's own to
    say, and so is one of the page the document opened with, which would load again for as long as it fails. */
export const needed = <T>(code: Promise<T>, href: string): Promise<T> =>
  code.catch((reason: unknown) => {
    if (isServer || !moved || offline()) throw reason;
    throw redirect({ href, reloadDocument: true });
  });
