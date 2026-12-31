/* What a row of tags shows at its edges: how much of the row is out of sight past each. Read off the row as it stands,
   whether its component drew it (Tags.tsx) or the server alone. */

/** How wide an edge fades. */
export const FADE = 64;

export interface TagEdges {
  scrolls: boolean;
  before: boolean;
  after: boolean;
}

/** Draws the fades at a row's edges, left and right, and says which way the row goes on. `flip` is -1 for a row that
    reads right to left, whose scrollLeft runs down from 0. */
export function tagEdges(host: HTMLElement, flip: 1 | -1): TagEdges {
  const max = Math.max(0, host.scrollWidth - host.clientWidth);
  const along = Math.min(max, Math.max(0, host.scrollLeft * flip));
  const left = flip === 1 ? along : max - along;
  host.style.setProperty("--l", String(Math.min(1, left / FADE)));
  host.style.setProperty("--r", String(Math.min(1, (max - left) / FADE)));
  return { scrolls: max > 0, before: along > 4, after: max - along > 4 };
}
export const flipOf = (host: HTMLElement): 1 | -1 =>
  getComputedStyle(host).direction === "rtl" ? -1 : 1;

/** Keeps the edges of a row the server drew as its component would. Returns the way out. */
export function watchTagEdges(wrap: HTMLElement): () => void {
  const host = wrap.querySelector<HTMLElement>('[role="toolbar"]');
  const row = host?.firstElementChild;
  if (!host || !row) return () => {};
  const flip = flipOf(host);
  const arrow = (side: string) => wrap.querySelector(`[data-side="${side}"]`);
  const read = () => {
    const { scrolls, before, after } = tagEdges(host, flip);
    row.toggleAttribute("data-scrolls", scrolls);
    arrow("before")?.toggleAttribute("data-on", before);
    arrow("after")?.toggleAttribute("data-on", after);
  };
  const sizes = new ResizeObserver(read);
  sizes.observe(host);
  sizes.observe(row);
  host.addEventListener("scroll", read, { passive: true });
  return () => {
    sizes.disconnect();
    host.removeEventListener("scroll", read);
  };
}
