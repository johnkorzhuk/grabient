import { failed } from "../../lib/query.ts";

/* The pages that joined a list on the page the server drew, read again as its own components take its place. */

/** The numbers of the `deep` pages beneath page `start`. */
export const pagesUnder = (start: number, deep = 0): number[] =>
  Array.from({ length: deep }, (_, i) => start + 1 + i);
/** What a page read, with the pages beneath it: unread where one of them could not be, since drawn without it the page
    would end above the reader's place in it. */
export const readWith = <T extends { unread?: string }>(read: T, under: readonly object[]): T => {
  const lost = under.find(failed);
  return lost ? { ...read, unread: lost.failed } : read;
};
