import { inTurn } from "@grabient/ui/turns.ts";
import { createEffect, untrack } from "solid-js";
import { brought, codeNear } from "./late.ts";

/* Code a press waits for, where the rest of what comes late is waited for by the page (late.ts). */

/** Code a press waits for: where it does not come the press hears so at once, and it is brought for the next one. */
export const pressed = async <T>(bring: () => Promise<T>): Promise<T> => {
  if (!untrack(codeNear)) throw new Error("offline");
  return bring().catch((reason: unknown) => {
    void brought(bring);
    throw reason;
  });
};

/* what makes a palette's copies and files: a press's alone, so neither the editor nor the examples start with it, and
   the server's build carries none of it */
type Formats = typeof import("./formats.ts");
let formats: Formats | undefined;
const bringFormats = async (): Promise<Formats> => {
  formats = await (import.meta.env.SSR ? (new Promise(() => {}) as never) : import("./formats.ts"));
  return formats;
};

/** The way a press has to that code: at once where it is here, since Safari's clipboard takes only what is given in the
    press itself, else once it has come. It is brought once the page stands `live`, so a press finds it. */
export function createFormats(live: () => boolean) {
  createEffect(
    () => live() && codeNear(),
    on => {
      if (on) return inTurn(() => void bringFormats().catch(() => {}));
    }
  );
  return <T>(does: (made: Formats) => Promise<T>): Promise<T> =>
    formats ? does(formats) : pressed(bringFormats).then(does);
}
