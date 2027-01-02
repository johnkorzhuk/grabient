import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { fillSignals } from "./signals.ts";

/* What the app gives a browser that has neither way to give a read up: the same answers as a browser's own. */

const filled = () => {
  const ways: Partial<Pick<typeof AbortSignal, "timeout" | "any">> = {};
  fillSignals(ways);
  return ways as Required<typeof ways>;
};

test("leaves a browser's own where it has them", () => {
  const timeout = vi.fn();
  const any = vi.fn();
  const ways = { timeout, any };
  fillSignals(ways);
  expect([ways.timeout, ways.any]).toEqual([timeout, any]);
});

describe("a signal that ends after a while", () => {
  beforeEach(() => void vi.useFakeTimers());
  afterEach(() => void vi.useRealTimers());

  test("gives the read up then and not before, and says it took too long", () => {
    const signal = filled().timeout(8000);
    vi.advanceTimersByTime(7999);
    expect(signal.aborted).toBe(false);
    vi.advanceTimersByTime(1);
    expect([signal.aborted, signal.reason.name]).toEqual([true, "TimeoutError"]);
  });
});

describe("the first of several signals", () => {
  test("gives the read up as soon as one does, for that one's reason", () => {
    const [left, late] = [new AbortController(), new AbortController()];
    const signal = filled().any([left.signal, late.signal]);
    expect(signal.aborted).toBe(false);
    left.abort("the reader left");
    late.abort("too long");
    expect([signal.aborted, signal.reason]).toEqual([true, "the reader left"]);
  });

  test("is given up from the start where one already was", () => {
    const signal = filled().any([new AbortController().signal, AbortSignal.abort("before")]);
    expect([signal.aborted, signal.reason]).toEqual([true, "before"]);
  });

  test("stands for as long as none does, and with none at all", () => {
    expect(filled().any([new AbortController().signal]).aborted).toBe(false);
    expect(filled().any([]).aborted).toBe(false);
  });
});
