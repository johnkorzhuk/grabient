import { createIsomorphicFn } from "@tanstack/solid-start";

/* The parts of a still page that load as a reader reaches them, or as a page has what they are for, a collection's strips
   of colors. The server draws none of them, so its build carries none. */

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
