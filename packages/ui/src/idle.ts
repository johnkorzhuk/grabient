/* One idle-time queue for what a page mounts ahead of the press that shows it (every card's hover tools, the Appearance
   menu under a finger): one to an idle callback and four to a tick where there is no requestIdleCallback, so a long
   list never mounts its tools in one long task. */
const waiting = new Set<() => void>();
let draining = false;
function drain(deadline?: IdleDeadline) {
  draining = false;
  let left = deadline ? 1 : 4;
  for (const arm of waiting) {
    waiting.delete(arm);
    arm();
    if (--left <= 0) break;
  }
  if (waiting.size) schedule();
}
function schedule() {
  if (draining) return;
  draining = true;
  if (typeof requestIdleCallback === "function") requestIdleCallback(drain);
  else setTimeout(drain, 120);
}
/** Runs `arm` once the page has nothing to do, after whatever waits already. Returns the way to call it off. */
export function whenIdle(arm: () => void): () => void {
  waiting.add(arm);
  schedule();
  return () => waiting.delete(arm);
}
