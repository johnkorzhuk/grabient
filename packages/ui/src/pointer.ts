import { isServer } from "@solidjs/web";
import { type Accessor, createSignal } from "solid-js";

/* Whether the screen's leading pointer is a finger, as the stylesheets' (pointer: coarse) reads it: what they never
   show a finger is not made for one. A mouse joined to a tablet, or a laptop's screen turned round, changes it. For what
   mounts once the page is live: the server says no, and a browser that hydrates its page answers for itself. */
let coarse: Accessor<boolean> | undefined;

/** Whether a finger leads. Reactive. */
export function fingers(): boolean {
  if (isServer) return false;
  if (!coarse) {
    const query = matchMedia("(pointer: coarse)");
    const [leads, setLeads] = createSignal(query.matches);
    query.addEventListener("change", () => setLeads(query.matches));
    coarse = leads;
  }
  return coarse();
}

/** Lets go of the field a finger typed in, once what it asked for is on its way: a phone's keyboard stands over half
    the page, the answer with it, for as long as a field has the focus. */
export function dropKeyboard(): void {
  if (fingers() && document.activeElement instanceof HTMLElement) document.activeElement.blur();
}
