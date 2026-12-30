import { beforeEach, expect, test, vi } from "vitest";
import { queue } from "./queue.ts";

/* The turns a still page's effects are drawn in (stills.ts). */

const asked = vi.hoisted(() => new Set<() => void>());
vi.mock("@grabient/ui/turns.ts", () => ({ inTurn: (run: () => void) => asked.add(run) }));
/** Runs what was asked for, again and again until nothing is, and how often it was. */
function runAll(most = 50): number {
  let times = 0;
  while (asked.size && times++ < most) {
    const [run] = asked;
    asked.delete(run!);
    run!();
  }
  return times;
}

const drawn: string[] = [];
const turn = (name: string, wanted = true) => ({
  step: () => drawn.push(name) > 0,
  wanted: () => wanted
});
beforeEach(() => {
  drawn.length = 0;
});

test("the turns a reader waits for come first, in the order they were asked for, and one no longer wanted is passed over", () => {
  queue(turn("far"), false);
  queue(turn("near"), true);
  queue(turn("gone", false), true);
  queue(turn("next"), true);
  queue(turn("farther"), false);
  runAll();
  expect(drawn).toEqual(["near", "next", "far", "farther"]);
});

test("a turn that asks for another as it is drawn is done all the same, and the other is drawn after it", () => {
  /* a glass still the GPU refuses asks for its SVG, before the others where the reader has it on screen by then */
  const done: string[] = [];
  const refused = (name: string, first: boolean) => ({
    step: () => {
      drawn.push(`${name} refused`);
      queue(turn(`${name} as SVG`), first);
      return true;
    },
    wanted: () => true,
    done: () => done.push(name)
  });
  queue(refused("a", true), true);
  queue(refused("b", true), false);
  queue(refused("c", false), false);
  queue(turn("d"), false);
  expect(runAll()).toBeLessThan(50);
  expect(drawn).toEqual([
    "a refused",
    "a as SVG",
    "b refused",
    "b as SVG",
    "c refused",
    "d",
    "c as SVG"
  ]);
  expect(done).toEqual(["a", "b", "c"]);
  // nothing the reader waits for is counted any more: what they ask for next goes first
  queue(turn("last"), false);
  queue(turn("first"), true);
  runAll();
  expect(drawn.slice(-2)).toEqual(["first", "last"]);
});

test("a turn of many steps gives the page back between its shares of a task, and goes on where it was", () => {
  const clock = vi.spyOn(performance, "now");
  let at = 0;
  clock.mockImplementation(() => at);
  let steps = 0;
  queue(
    {
      step: () => {
        at += 4;
        return ++steps === 5;
      },
      wanted: () => true
    },
    false
  );
  expect(runAll()).toBe(3);
  expect(steps).toBe(5);
  clock.mockRestore();
});
