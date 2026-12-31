/* A list places its rows itself, and the browser's scroll anchoring would pull the reader up as a page joins its end, so
   anchoring is off while one stands. Counted, since a list can stand before the one it replaces is gone. */
let lists = 0;

/** Turns scroll anchoring off. Returns the way back. */
export function holdAnchoring(): () => void {
  if (++lists === 1) document.documentElement.style.setProperty("overflow-anchor", "none");
  return () => {
    if (--lists === 0) document.documentElement.style.removeProperty("overflow-anchor");
  };
}
