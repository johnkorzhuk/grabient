import type { ColorKin } from "@grabient/engine/kin.ts";
import { isServer } from "@solidjs/web";
import { createIsomorphicFn } from "@tanstack/solid-start";
import * as drawn from "./strips-draw.ts";

/* The code that writes the strips (strips-draw.ts). The server has it at hand. A browser needs it only where it draws
   a list itself, after a move inside the app or once what a list shows has changed, so it is no part of a page's start:
   it is asked for in the first idle moment after a collection's own code has run, which on a move is while the
   collection is still being read. */
export type Drawing = typeof drawn;
let made: Drawing | undefined;
/** The code, where it has come. */
export const drawing = createIsomorphicFn()
  .server((): Drawing | undefined => drawn)
  .client((): Drawing | undefined => made);
export const loadDrawing = createIsomorphicFn()
  .server((): Promise<Drawing> => Promise.resolve(drawn))
  .client(
    (): Promise<Drawing> =>
      import("./strips-draw.ts").then(module => {
        made = module;
        return module;
      })
  );
/** A color's shades and the colors that go with it, by the code the server works them out with
    (server/collections/color.ts), for a page no public read brought them to. */
export const loadKin = (hex: string): Promise<ColorKin[]> =>
  import("@grabient/engine/color-kin.ts").then(({ colorKin }) => colorKin(hex));
if (!isServer) {
  const idle = window.requestIdleCallback ?? ((run: () => void) => setTimeout(run, 300));
  /* one that does not come is asked for again where it is needed */
  idle(() => void loadDrawing().catch(() => {}));
}
