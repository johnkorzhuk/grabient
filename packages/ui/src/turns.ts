/* The one queue for work the page does behind its reader, a piece at a time: what a press asks for once its answer is
   drawn, what a page mounts ahead of the press that shows it, and the parts that come after the first screen. Whoever
   asks has the next frame drawn first, and each piece is a task of its own, so a press waits on one piece at most and
   the browser draws between them. What a press or the reader's eye waits for comes first and keeps pace with a drag;
   the rest waits until the page has nothing else to do. */

type Piece = () => void;
const seen = new Set<Piece>();
const unseen = new Set<Piece>();

/** How long a tab that draws no frame waits for one: long past what a slow phone takes to draw two. */
const UNDRAWN_MS = 1000;
/** The longest a piece out of sight waits on a page that is never at rest. */
const BUSY_MS = 4000;

/* the turn to come: one asked for after it takes its place */
let turn = 0;
let working = false;

interface Scheduler {
  postTask?: (work: () => void, options: { priority: "user-visible" }) => Promise<void>;
}
/** The next piece in a task of its own. Safari cannot say how a task stands behind the others, nor when the page is at
    rest: there each piece only takes its turn among them. */
function soon() {
  if (!seen.size && !unseen.size) return;
  const mine = ++turn;
  const go = () => {
    if (mine === turn) next();
  };
  const { scheduler } = globalThis as { scheduler?: Scheduler };
  if (!seen.size && typeof requestIdleCallback === "function")
    requestIdleCallback(go, { timeout: BUSY_MS });
  else if (seen.size && scheduler?.postTask)
    void scheduler.postTask(go, { priority: "user-visible" });
  else setTimeout(go);
}
/** Lets the frame that shows what was just done be drawn before the next piece: a task asked for as the frame after it
    begins. One frame was not enough: a task asked for as the first frame began still ran before a press was shown (the
    Appearance menu's press on a Pixel 7 at a quarter of its speed, 3 Dec 2026: 128 ms with one frame against 112 with
    two, which answered as fast as with the work put off half a second). A tab out of sight draws none. */
function afterFrame() {
  if (document.hidden) return soon();
  const mine = ++turn;
  const go = () => {
    clearTimeout(undrawn);
    if (mine === turn) soon();
  };
  const undrawn = setTimeout(go, UNDRAWN_MS);
  requestAnimationFrame(() => requestAnimationFrame(go));
}
function next() {
  const from = seen.size ? seen : unseen;
  const [piece] = from;
  if (!piece) return;
  from.delete(piece);
  working = true;
  try {
    piece();
  } finally {
    working = false;
    soon();
  }
}

/** Does `piece` in its turn, once however often it is asked for before then: a piece kept in one function keeps its
    place. `inSight` for what a press or the reader waits for. Returns the way to call it off. */
export function inTurn(piece: Piece, inSight = false): () => void {
  const queue = inSight ? seen : unseen;
  const asked = queue.has(piece);
  queue.add(piece);
  /* a piece that asks for the next one changed nothing a frame has to show first, and one asked for again waits as it
     did: a drag asks for the same work at every frame, and would never see it done */
  if (!working && !asked) afterFrame();
  return () => {
    seen.delete(piece);
    unseen.delete(piece);
  };
}
