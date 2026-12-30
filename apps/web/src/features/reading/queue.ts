import { inTurn } from "@grabient/ui/turns.ts";

/* Drawing that takes long, a share of a task at a time: each turn's steps until it is done, the ones the reader waits for
   first. */

/** A part of a turn's work: true once that is done. */
export type Step = () => boolean;
export interface Turn {
  step: Step;
  /** whether it is wanted still, as its turn comes */
  wanted: () => boolean;
  done?: () => void;
}

/** The milliseconds of a task the turns take, each step a few tenths of one to some ten. */
const SHARE_MS = 6;

const turns: Turn[] = [];
/* how many of them, the first in the queue, the reader waits for */
let ahead = 0;

const run = () => {
  const end = performance.now() + SHARE_MS;
  while (turns.length && performance.now() < end) {
    const turn = turns[0]!;
    if (turn.wanted() && !turn.step()) continue;
    // a step may have asked for another turn, which stands before its own now
    const at = turns.indexOf(turn);
    turns.splice(at, 1);
    if (at < ahead) ahead--;
    turn.done?.();
  }
  if (turns.length) inTurn(run, true);
};

/** Puts a turn at the queue's end, or after the last of those the reader waits for where it is one (`first`). */
export function queue(turn: Turn, first: boolean): void {
  if (first) turns.splice(ahead++, 0, turn);
  else turns.push(turn);
  inTurn(run, true);
}
