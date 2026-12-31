import { inTurn } from "@grabient/ui/turns.ts";
import type { Owner } from "solid-js";

/* The list ad's moving scene, brought to the still picture the page arrives with (ListAd.tsx), whoever drew it: the
   browser's component, or the server's page as it stands (reading/Still.tsx). */

/** Lays the moving scene, and the eye that follows the pointer, over the ad's still picture once the card is near the
    screen and the page is at rest, so neither the page's start nor its first presses wait on them. `art` is the ad's
    box; `owner`, whose page it stands on. Returns the way to take the scene away. */
export function playAd(art: HTMLElement, owner: Owner | null): () => void {
  // the server draws the still picture alone, and its build carries no scene
  if (import.meta.env.SSR) return () => {};
  let gone = false;
  let end = () => {};
  const lay = () => {
    import("./AdScene.tsx").then(
      ({ layScene }) => {
        if (!gone) end = layScene(art, owner);
      },
      () => {
        /* the still picture stays */
      }
    );
  };
  const atRest = () => {
    if (!gone) end = inTurn(lay);
  };
  const near = new IntersectionObserver(
    seen => {
      if (!seen.some(at => at.isIntersecting)) return;
      near.disconnect();
      if (document.readyState === "complete") atRest();
      else addEventListener("load", atRest, { once: true });
    },
    { rootMargin: "300px" }
  );
  near.observe(art);
  return () => {
    gone = true;
    near.disconnect();
    end();
  };
}
