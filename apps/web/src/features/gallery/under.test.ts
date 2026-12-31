import { expect, test } from "vitest";
import { pagesUnder, readWith } from "./under.ts";

test("a list wakes with the pages that joined it, and not where one of them could not be read", () => {
  expect(pagesUnder(3, 2)).toEqual([4, 5]);
  expect(pagesUnder(1)).toEqual([]);
  const read: { edge: number; unread?: string } = { edge: 60 };
  expect(readWith(read, [{ items: [] }])).toBe(read);
  expect(readWith(read, [{ items: [] }, { failed: "No answer." }])).toEqual({
    edge: 60,
    unread: "No answer."
  });
});
