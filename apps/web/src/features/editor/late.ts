import { createSignal, untrack } from "solid-js";
import { offline } from "../../app/connection.ts";

/* Code that comes after the page: the side and the sheet, an effect's layer and its player, the menu's pictures and
   fields, what makes a copy. One whose script fails, on a connection gone for a moment or as a deploy takes its file
   away, takes nothing with it: its place stays as it is, and it is asked for again once the site answers. Some browsers
   hold a script that failed once as failed for as long as the document lives and ask nobody again (Chrome 152 and, for
   what a script imports, Safari's engine; Chrome 156 and Firefox ask, Dec 2026): the page then loads again, at its own
   address, which holds every edit (Editor.tsx). */

/* how long between two asks whether the site answers, and the most it grows to for a file that does not come though the
   site does: one that something between the reader and the site keeps back may never */
const PROBE_MS = 2000;
const PROBE_MOST_MS = 60_000;

const [codeLost, setCodeLost] = createSignal(false);

/** A piece of code failed twice, the second time with the site answering: this document gets it no more. */
export { codeLost };

/** Whether code can be had now: from the site, or with no connection from the worker that keeps the build. A script
    asked for with neither may be one the document never gets. */
export const codeNear = (): boolean => !offline() || !!navigator.serviceWorker?.controller;

/* Done once the site answers, and with every script the page names: a browser has them at hand by then, and Safari's
   engine, which would take one that failed for this document as failed for the next one too, has let that go. */
async function answered(): Promise<void> {
  const named = document.querySelectorAll<HTMLLinkElement>('link[rel="modulepreload"]');
  let missing = [...named].map(link => link.href);
  const site = () =>
    fetch("/api/build", { cache: "no-store" }).then(
      () => true,
      () => false
    );
  for (let wait = PROBE_MS; ; ) {
    const answers = !untrack(offline) && (await site());
    if (answers) {
      const came = await Promise.allSettled(missing.map(address => fetch(address)));
      missing = missing.filter((_, i) => came[i]!.status === "rejected");
      if (!missing.length) return;
    }
    await new Promise(done => setTimeout(done, wait));
    if (answers) wait = Math.min(wait * 2, PROBE_MOST_MS);
  }
}

/** Code that is waited for, however long it takes to come: it never fails. */
export async function brought<T>(bring: () => Promise<T>): Promise<T> {
  for (const again of [false, true]) {
    if (again || !untrack(codeNear)) await answered();
    try {
      return await bring();
    } catch {
      /* asked for once more, then lost to this document */
    }
  }
  setCodeLost(true);
  return new Promise(() => {});
}
