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

/** For a plain element that waits for a finger's tap, as its ref. Safari on an iPhone sends a tap's click only to an
    element that listens for one itself, or stands in one that does with the page's body not counted, and Solid hears
    every element's clicks from the document: an element with no listener of its own never hears a finger there. This one
    does nothing. A button, a link and a field need none. */
export function tappable(el: HTMLElement): void {
  el.addEventListener("click", () => {});
}
