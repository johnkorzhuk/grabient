import { present, send } from "./use.ts";

/* The palettes of a collection's page a reader had on screen, loaded once the page draws its cards. A palette counts
   once half its card has stood in the window for a second. They are sent together, as the page is hidden or once
   SEEN_SENT wait, and only for a reader who is present. Each palette of a collection is sent once a visit. Browser
   only. */

const SEEN_AFTER_MS = 1000;
/** the most the Worker reads at once (server/palette-use/seen.ts SEEN_MAX) */
const SEEN_SENT = 50;
const looks = new WeakMap<Element, (shown: boolean) => void>();
const sent = new Set<string>();
const waiting = new Map<string, string[]>();
let watcher: IntersectionObserver | null = null;

function sendSeen() {
  if (!present) return;
  for (const [collection, seeds] of waiting)
    for (let i = 0; i < seeds.length; i += SEEN_SENT)
      send({ action: "seen", collection, seeds: seeds.slice(i, i + SEEN_SENT) });
  waiting.clear();
}
function watch(): IntersectionObserver {
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "hidden") sendSeen();
  });
  addEventListener("pagehide", sendSeen);
  return new IntersectionObserver(
    entries => {
      for (const entry of entries) looks.get(entry.target)?.(entry.isIntersecting);
    },
    { threshold: 0.5 }
  );
}

/** Watches a card. `where` is the public collection its page shows, or nothing for one whose palettes are not counted.
    A card taken off the page is told it is out of sight, and goes with its element. */
export function watchCard(el: Element, where: () => string | undefined, seed: () => string): void {
  if (typeof IntersectionObserver !== "function") return;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const seen = () => {
    const collection = where();
    if (!collection) return;
    watcher?.unobserve(el);
    const key = `${collection} ${seed()}`;
    if (sent.has(key)) return;
    sent.add(key);
    const seeds = waiting.get(collection) ?? [];
    seeds.push(seed());
    waiting.set(collection, seeds);
    if (seeds.length >= SEEN_SENT) sendSeen();
  };
  looks.set(el, shown => {
    clearTimeout(timer);
    if (shown) timer = setTimeout(seen, SEEN_AFTER_MS);
  });
  watcher ??= watch();
  watcher.observe(el);
}
