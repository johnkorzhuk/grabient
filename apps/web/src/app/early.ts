/* A click made on the page before the app answers any. Solid's script in the document's head keeps the clicks, and Solid
   makes them again on the parts it hydrates. A part the browser leaves as the server drew it is none of those: the last
   click is kept here, for what answers that part (features/reading/Still.tsx). */

let early: Event | null = null;
const note = (event: Event) => {
  early = event;
};

/** Keeps the last click, from the ones made so far, before Solid takes them up, until it is taken. */
export function keepEarly(): void {
  const { _$HY } = globalThis as { _$HY?: { events?: [Element, Event][] | null } };
  early = (_$HY?.events ?? []).map(([, event]) => event).findLast(e => e.type === "click") ?? null;
  document.addEventListener("click", note, true);
}

/** The click kept, for what answers every one from now on. */
export function takeEarly(): Event | null {
  const kept = early;
  early = null;
  document.removeEventListener("click", note, true);
  return kept;
}
