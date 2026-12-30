import { insert } from "@solidjs/web";
import { createRoot, type Element, flush, type Owner, runWithOwner } from "solid-js";

/* A component drawn apart, for the caller to stand in the place of what the server drew. It is marked, so the page's own
   listener leaves its presses to it. */

export interface Alive {
  element: HTMLElement;
  /** lets the component go; its element is the caller's to take out first */
  end: () => void;
}

/** Draws a component: in a box of its own, or with `at` on the page before that element, whose place it is to take, so
    what measures itself as it is made (an effect's still) finds the room it will stand in. */
export function alive(owner: Owner, draw: () => Element, at?: HTMLElement): Alive {
  const box = at?.parentElement ?? document.createElement("div");
  let end = () => {};
  runWithOwner(owner, () =>
    createRoot(dispose => {
      end = dispose;
      insert(box, draw, at);
    })
  );
  flush();
  const element = (at ? at.previousElementSibling : box.firstElementChild) as HTMLElement;
  element.dataset.alive = "";
  return { element, end };
}

/** Stands a component in the place of what the server drew, which takes it back as the component ends. */
export function standIn(still: HTMLElement, { element, end }: Alive): Alive {
  holdHeight();
  still.replaceWith(element);
  return {
    element,
    end: () => {
      element.replaceWith(still);
      end();
    }
  };
}

let holding = 0;
/** Keeps the page as tall as it is while a component takes a part's place. Safari's engine lays a page out once without
    what is new in it and then with it, and takes a reader near its end up by as much between: only the document itself
    holds the height there, not a box within a container the styles measure. */
export function holdHeight(): void {
  const { documentElement } = document;
  const { style } = documentElement;
  // measured once for the parts that are taken together
  if (!holding++) style.minHeight = `${documentElement.scrollHeight}px`;
  requestAnimationFrame(() =>
    requestAnimationFrame(() => {
      if (!--holding) style.removeProperty("min-height");
    })
  );
}
