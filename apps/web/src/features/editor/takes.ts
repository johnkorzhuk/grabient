import { t } from "@grabient/i18n";
import type { Format } from "@grabient/ui/FormatStrip.tsx";
import { toast } from "../../app/toast.ts";
import { createFormats } from "./pressed.ts";
import { NO_IMAGE_CLIPBOARD, type Taken } from "./taken.ts";

/** What a strip over a palette's picture does with each of its formats: the editor's stage and the gradient
    generator's. A take is of the palette as the press finds it, and one that fails says so on the page's line. */
export function createTakes(o: {
  /** the page answers a press: what makes the copies is brought from here on */
  live: () => boolean;
  taken: () => Taken;
  /** a take that happened, for the counts */
  used: (action: "copy" | "download", format: string) => void;
}) {
  const formats = createFormats(o.live);
  return {
    async copy(f: Format): Promise<boolean> {
      try {
        const take = o.taken();
        await formats(made => made.copyFormat(f, take));
        o.used("copy", f);
        return true;
      } catch (error) {
        toast(
          error instanceof Error && error.message === NO_IMAGE_CLIPBOARD
            ? t("Images can't be copied here.")
            : t("Couldn't copy the palette.")
        );
        return false;
      }
    },
    /** the address of the file the site serves for it */
    async link(f: Format): Promise<boolean> {
      try {
        const take = o.taken();
        await formats(made => made.copyLink(f, take));
        o.used("copy", `link:${f}`);
        return true;
      } catch {
        toast(t("Couldn't copy the palette."));
        return false;
      }
    },
    download(f: Format): Promise<void> {
      const take = o.taken();
      return formats(made => made.saveFormat(f, take)).then(
        () => o.used("download", f),
        () => toast(t("Couldn't download the file."))
      );
    }
  };
}
