type Ways = Partial<Pick<typeof AbortSignal, "timeout" | "any">>;

/** Gives a browser from before Safari 16 and Chrome 103 `AbortSignal.timeout`, and one from before Safari 17.4 and Chrome
    116 `AbortSignal.any`: every read of the app's is given up by one of them, so without them none was begun. An iPhone 7
    stays on iOS 15, where a list ended at its first page, and another order or a search found nothing. */
export function fillSignals(on: Ways = AbortSignal): void {
  on.timeout ??= ms => {
    const end = new AbortController();
    setTimeout(() => end.abort(new DOMException("signal timed out", "TimeoutError")), ms);
    return end.signal;
  };
  on.any ??= signals => {
    const end = new AbortController();
    for (const signal of signals) {
      if (signal.aborted) {
        end.abort(signal.reason);
        break;
      }
      signal.addEventListener("abort", () => end.abort(signal.reason), {
        once: true,
        signal: end.signal
      });
    }
    return end.signal;
  };
}
