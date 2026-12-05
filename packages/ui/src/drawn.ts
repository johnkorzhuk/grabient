/** Runs `then` once the browser has drawn what the reader just did: a timer set as the frame after the one that
    shows it begins, so work put here never holds back the answer to a press. One frame was not enough: a timer set
    as the first frame began still ran before the press was shown (the Appearance menu's press on a Pixel 7 at a
    quarter of its speed, 3 Dec 2026: 128 ms with one frame against 112 with two, which answered as fast as with the
    work put off half a second). A hidden tab draws no frames: there it runs in a task of its own. Returns its
    cancel. */
export function afterDrawn(then: () => void): () => void {
  let frame = 0;
  let timer: ReturnType<typeof setTimeout> | undefined;
  if (document.hidden) timer = setTimeout(then);
  else
    frame = requestAnimationFrame(() => {
      frame = requestAnimationFrame(() => {
        timer = setTimeout(then);
      });
    });
  return () => {
    cancelAnimationFrame(frame);
    clearTimeout(timer);
  };
}
