import { createIsomorphicFn } from "@tanstack/solid-start";

/* The parts of a still page that load as a reader reaches them, or as a page has what they are for: an effect's stills, a
   collection's strips of colors. The server draws none of them, so its build carries none. */

const inBrowser = (): never => {
  throw new Error("A still page's parts are the browser's.");
};
export const loadCards = createIsomorphicFn()
  .server(inBrowser)
  .client(() => import("./cards.tsx"));
export const loadTakeOver = createIsomorphicFn()
  .server(inBrowser)
  .client(() => import("./takeover.ts"));
export const loadControls = createIsomorphicFn()
  .server(inBrowser)
  .client(() => import("./controls.tsx"));
export const loadTyped = createIsomorphicFn()
  .server(inBrowser)
  .client(() => import("./typed.tsx"));
export const loadRising = createIsomorphicFn()
  .server(inBrowser)
  .client(() => import("./rising.ts"));
export const loadNames = createIsomorphicFn()
  .server(inBrowser)
  .client(() => import("./names.ts"));
export const loadStrips = createIsomorphicFn()
  .server(inBrowser)
  .client(() => import("./strips.ts"));

/** The code a card's component draws an effect with. */
export const loadPictures = createIsomorphicFn()
  .server(inBrowser)
  .client(() => import("../list/card-effect.tsx").then(m => m.loadCardPicture()));

type Stills = typeof import("./stills.ts");
let stills: Stills | undefined;
/** The code that puts the effects' stills on a page, where it has come: read as a page takes its place, whose pictures
    are then on it from its first frame. */
export const stillsNow = (): Stills | undefined => stills;
export const loadStills = createIsomorphicFn()
  .server(inBrowser)
  .client(
    (): Promise<Stills> =>
      import("./stills.ts").then(module => {
        stills = module;
        return module;
      })
  );
