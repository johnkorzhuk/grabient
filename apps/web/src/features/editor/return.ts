import { inTurn } from "@grabient/ui/turns.ts";
import { isServer } from "@solidjs/web";
import { useElementScrollRestoration } from "@tanstack/solid-router";
import { createSignal, getOwner, onSettled, runWithOwner } from "solid-js";

/* A reader who comes back to a palette's page (Back, Forward, a reload) finds it at the depth they left it. The router
   scrolls there once, when the page's route has loaded, and a browser goes no further than a page's end: so a page left
   with its sheet in the window is told and drawn whole with its landing, where one opened anew takes its parts in their
   turns under a reader who stands at its top. It is there from the first frame that shows it, which the router's scroll
   can come after. What cannot be there at once (a reload's sheet, whose code is still to come, a list this browser has
   let go) comes later still: the page goes on toward that depth as it grows, until it is there or its reader moves. */

/** How long a page that came back short goes on toward its depth: past what a slow connection takes. */
const TOWARD_MS = 10_000;
const MOVES = ["wheel", "touchstart", "pointerdown", "keydown"] as const;

/** Made with the editor's page. */
export function createReturn() {
  const owner = getOwner();
  /* how far down the entry on screen was left, as the router keeps it: past half a window the sheet is near or in it */
  const left = () => {
    if (isServer) return 0;
    const at = runWithOwner(owner, () => useElementScrollRestoration({ getElement: () => window }));
    return at && at.scrollY > innerHeight / 2 ? at.scrollY : 0;
  };
  let toward = left();
  /* where the page stood after its last step there: anywhere else since, its reader has moved it */
  let stood: number | null = null;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const [returning, setReturning] = createSignal(toward > 0);
  const over = () => {
    if (!toward) return;
    toward = 0;
    stood = null;
    clearTimeout(timer);
    setReturning(false);
  };
  /* asked once the frame that shows the page there is drawn */
  const arrived = () => {
    if (scrollY >= toward - 1) over();
  };
  const scrolled = () => {
    if (toward) inTurn(arrived, true);
  };
  const begin = () => {
    timer = setTimeout(over, TOWARD_MS);
    scrolled();
  };
  const step = () => {
    if (!toward) return;
    scrollTo({ top: toward, behavior: "instant" });
    stood = scrollY;
  };
  onSettled(() => {
    if (toward) begin();
    addEventListener("scroll", scrolled, { passive: true });
    for (const type of MOVES) addEventListener(type, over, { capture: true, passive: true });
    return () => {
      clearTimeout(timer);
      removeEventListener("scroll", scrolled);
      for (const type of MOVES) removeEventListener(type, over, true);
    };
  });
  return {
    /** The page is on its way back to where its reader left it: nothing it tells or draws waits. */
    returning,
    /** Another address has landed in the page's place. */
    landed() {
      over();
      toward = left();
      if (!toward) return;
      setReturning(true);
      begin();
      // once what the landing changes is drawn
      queueMicrotask(step);
    },
    /** The page has another height: a step on, where it was too short. */
    grown() {
      if (!toward) return;
      if (stood !== null && Math.abs(scrollY - stood) > 1) over();
      else if (scrollY < toward - 1) step();
    }
  };
}
