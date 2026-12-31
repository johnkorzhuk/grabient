import { afterEach, beforeEach, expect, test, vi } from "vitest";

/* Pieces of work behind the reader: each a task of its own, after the frame that answers what asked for it. */

let frames: (() => void)[] = [];
let inTurn: typeof import("../src/turns.ts").inTurn;
const frame = () => {
  for (const run of frames.splice(0)) run();
};
/* the frame that shows what was done, and the one after it */
const draw = () => {
  frame();
  frame();
};
beforeEach(async () => {
  vi.useFakeTimers();
  frames = [];
  vi.stubGlobal("document", { hidden: false });
  vi.stubGlobal("requestAnimationFrame", (run: () => void) => frames.push(run));
  vi.stubGlobal("scheduler", undefined);
  vi.resetModules();
  ({ inTurn } = await import("../src/turns.ts"));
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

test("nothing runs before the frame that shows it is drawn, then one piece a task, what the reader waits for first", () => {
  const done: string[] = [];
  const far = () => void done.push("far");
  const near = () => void done.push("near");
  inTurn(far);
  inTurn(near, true);
  inTurn(near, true);
  vi.advanceTimersByTime(300);
  expect(done).toEqual([]);
  // the frame that shows it has begun, and is not drawn until the next one begins
  frame();
  vi.advanceTimersByTime(300);
  expect(done).toEqual([]);
  frame();
  expect(done).toEqual([]);
  vi.runOnlyPendingTimers();
  expect(done).toEqual(["near"]);
  vi.runAllTimers();
  expect(done).toEqual(["near", "far"]);
});

test("a press made while the queue is at work has its frame drawn before what it asked for", () => {
  const done: string[] = [];
  for (const piece of ["one", "two"]) inTurn(() => void done.push(piece));
  draw();
  vi.runOnlyPendingTimers();
  expect(done).toEqual(["one"]);
  inTurn(() => void done.push("asked by a press"), true);
  vi.advanceTimersByTime(300);
  expect(done).toEqual(["one"]);
  draw();
  vi.runAllTimers();
  expect(done).toEqual(["one", "asked by a press", "two"]);
});

test("a drag, which asks for the same piece at every frame, sees it done as it goes", () => {
  const done: number[] = [];
  let at = 0;
  const follow = () => void done.push(at);
  for (at = 1; at <= 6; at++) {
    inTurn(follow, true);
    frame();
    vi.advanceTimersByTime(16);
  }
  expect(done).toEqual([2, 4, 6]);
});

test("a tab out of sight, which draws no frames, does its pieces in tasks of their own", () => {
  vi.stubGlobal("document", { hidden: true });
  const act = vi.fn();
  inTurn(act, true);
  expect(act).not.toHaveBeenCalled();
  vi.runAllTimers();
  expect(act).toHaveBeenCalledTimes(1);
  expect(frames).toEqual([]);
});

test("a piece may ask for the next one, which waits for no frame", () => {
  const done: string[] = [];
  inTurn(() => {
    done.push("one");
    inTurn(() => void done.push("two"));
  });
  draw();
  vi.runAllTimers();
  expect(done).toEqual(["one", "two"]);
});

test("a tab that draws no frame does its pieces all the same", () => {
  const act = vi.fn();
  inTurn(act, true);
  vi.advanceTimersByTime(1100);
  expect(act).toHaveBeenCalledTimes(1);
  vi.advanceTimersByTime(5000);
  expect(act).toHaveBeenCalledTimes(1);
});

test("a piece called off never runs, and one that throws lets the next have its turn", () => {
  const done: string[] = [];
  const off = inTurn(() => void done.push("called off"));
  const late = inTurn(() => void done.push("called off between the frames"));
  inTurn(() => {
    throw new Error("broken");
  });
  inTurn(() => void done.push("next"));
  off();
  frame();
  late();
  frame();
  expect(() => vi.runAllTimers()).toThrow("broken");
  vi.runAllTimers();
  expect(done).toEqual(["next"]);
});
