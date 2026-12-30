import type { ColorKind } from "@grabient/engine/css.ts";
import { type ColorCodes as Codes, colorCodes } from "@grabient/engine/named-colors.ts";
import { isServer } from "@solidjs/web";
import { Show } from "solid-js";
import { announce } from "./announce.ts";
import styles from "./ColorCodes.module.css";
import chip from "./chip.module.css";
import { copyText } from "./copy.ts";
import { createDone } from "./done.ts";
import { t } from "./i18n.ts";

/* the code's other spellings as words a style can show, which the server alone writes: a browser that draws the code
   knows the reader's */
const spellings = ({ rgb, hsl, oklch }: Codes) => ({
  "--rgb": JSON.stringify(rgb),
  "--hsl": JSON.stringify(hsl),
  "--oklch": JSON.stringify(oklch)
});

/** The one color a page is about, at the end of its heading's line, where a collection gives its byline: its code
    in the spelling the reader chose (hex until they choose): a coin of the color, then the code, a press that copies it
    and says Copied over itself for a moment. The server writes it in hex, with its other spellings beside it, so a
    reader who chose one reads it from the first paint, in the room it keeps once the page is live. */
export function ColorCodes(props: {
  hex: string;
  /** the spelling to show, hex when none is given */
  format?: ColorKind;
  /** on a title's own line, where a phone has room for the title alone */
  alone?: boolean;
}) {
  const codes = () => colorCodes(props.hex);
  const kind = () => props.format ?? "hex";
  const [copied, mark] = createDone<string>(1100);
  const copy = async (text: string) => {
    if (await copyText(text)) {
      mark(text);
      announce(t("Copied"));
    } else announce(t("Couldn't copy. Select the text and copy it."));
  };
  /* Copied on the code a press just copied, and nothing on any other */
  const said = (text: string) => (copied() === text ? t("Copied") : undefined);
  return (
    <Show when={codes()}>
      {all => {
        const text = () => all()[kind()];
        return (
          <span class={styles.codes} data-alone={props.alone ? "" : undefined} data-as={kind()}>
            <button
              type="button"
              class={chip.chip}
              style={{
                "--c": props.hex,
                "--copied": JSON.stringify(t("Copied")),
                ...(isServer ? spellings(all()) : {})
              }}
              data-code=""
              data-said={said(text())}
              aria-label={t("Copy {hex}", { hex: text() })}
              onClick={() => void copy(text())}
            >
              <span class={styles.code}>{text()}</span>
            </button>
          </span>
        );
      }}
    </Show>
  );
}
