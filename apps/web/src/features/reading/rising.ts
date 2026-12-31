import { localHref } from "@grabient/i18n";
import { frameWords } from "@grabient/ui/frames.ts";
import { framePath, type RisingFrame } from "../../lib/orders.ts";

/** Popular's row leads to Rising in the frame it was read in last, and says it (ui/ListNav.tsx): where the site offers
    more frames than the week's, and this one among them. */
export function risingIn(host: HTMLElement, frame: RisingFrame): void {
  const said = host.querySelector<HTMLElement>("main nav a[href] [data-detail]");
  const link = said?.closest("a");
  const { short, name } = frameWords(frame);
  if (!link?.querySelector(`[data-form="${CSS.escape(short)}"]`)) return;
  const { search } = new URL(link.href);
  link.setAttribute("href", localHref(framePath("/palettes/rising", frame) + search));
  link.setAttribute("aria-label", `${said!.previousElementSibling!.textContent} ${short}, ${name}`);
  said!.textContent = short;
}
