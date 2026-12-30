import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { afterDrawn } from "../src/drawn.ts";

/* a browser whose frames the test draws: `draw` begins the next frame, its callbacks run, then the turn after it */
let frames: (() => void)[] = [];
const draw = () => {
  for (const run of frames.splice(0)) run();
  vi.advanceTimersByTime(0);
};
const tab = (hidden: boolean) => vi.stubGlobal("document", { hidden });

beforeEach(() => {
  vi.useFakeTimers();
  frames = [];
  vi.stubGlobal("requestAnimationFrame", (run: () => void) => frames.push(run));
  vi.stubGlobal("cancelAnimationFrame", (id: number) => {
    frames[id - 1] = () => {};
  });
  tab(false);
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

test("work waits past the frame that shows the press and the frame after it", () => {
  const work = vi.fn();
  afterDrawn(work);
  vi.advanceTimersByTime(300);
  expect(work).not.toHaveBeenCalled();
  // the frame that shows the press
  draw();
  expect(work).not.toHaveBeenCalled();
  // the next, once that one is drawn
  draw();
  expect(work).toHaveBeenCalledOnce();
  draw();
  vi.advanceTimersByTime(5000);
  expect(work).toHaveBeenCalledOnce();
});

test("a hidden tab, which draws no frames, runs it in a task of its own", () => {
  tab(true);
  const work = vi.fn();
  afterDrawn(work);
  expect(work).not.toHaveBeenCalled();
  vi.advanceTimersByTime(0);
  expect(work).toHaveBeenCalledOnce();
  expect(frames).toEqual([]);
});

test("a page that draws no frame though its tab is not hidden runs it all the same, once", () => {
  const work = vi.fn();
  afterDrawn(work);
  vi.advanceTimersByTime(1000);
  expect(work).toHaveBeenCalledOnce();
  draw();
  draw();
  vi.advanceTimersByTime(5000);
  expect(work).toHaveBeenCalledOnce();
});

test("cancelled, it never runs, whichever step it waited at", () => {
  const before = vi.fn();
  afterDrawn(before)();
  draw();
  draw();
  const between = vi.fn();
  const stop = afterDrawn(between);
  draw();
  stop();
  draw();
  const last = vi.fn();
  const late = afterDrawn(last);
  draw();
  for (const run of frames.splice(0)) run();
  late();
  vi.advanceTimersByTime(5000);
  expect([before, between, last].map(f => f.mock.calls.length)).toEqual([0, 0, 0]);
});
