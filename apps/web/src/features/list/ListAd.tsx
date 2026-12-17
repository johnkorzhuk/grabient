import { t } from "@grabient/i18n";
import hidden from "@grabient/ui/hidden.module.css";
import { Label } from "@grabient/ui/Label.tsx";
import styles from "./ListAd.module.css";
import scene from "./pixeleye/scene.svg?url";
import still from "./pixeleye/scene-still.svg?url";

/* The ad in a palette list's first cell and before the editor's similar palettes: Pixel Eye's, as its maker drew it
   (16 Dec 2026), on a palette card's footprint, its line saying where it leads and that it is an ad. The drawing is
   one picture that lays itself out at any card's width and plays its own ten-second loop: a pixel computer in a
   meadow whose eye looks about and blinks while the day turns to sunset and back, with the logo, the headline and the
   press beside it. It moves by its own stylesheet alone, so the page runs nothing for it. A second picture is the
   same scene held still, shown in its place where the reader asked for less motion (ListAd.module.css); it loads only
   once it shows. The moving picture's own rule for the device's reduced motion is taken out, so the site's setting
   decides alone, as it does for all else that moves (ui/motion.ts). The link names Grabient as the visit's source and
   the ad's place as its content, which Pixel Eye's analytics read, and keeps the referrer the site sends
   (grabient.com) where other links to other sites drop it. */

/** Where the ad stands, which its link tells Pixeleye: the page, and whether it shows a search. */
export type AdPlace =
  | "home"
  | "home-search"
  | "palettes"
  | "palette-search"
  | "saved-palettes"
  | "collections"
  | "collection-search"
  | "saved-collections"
  | "collection"
  | "editor";

/** The ad's address from its place: Grabient as the visit's source, the place as its content. */
export const adHref = (place: AdPlace): string =>
  `https://pixeleye.app/?utm_source=grabient&utm_content=${place}`;

/** A list's lead (PaletteFeed's, its placeholder's, a group's): the ad in its first cell, saying where it stands. */
export const adLead = (place: () => AdPlace) => () => <ListAd place={place()} />;

export function ListAd(props: { place: AdPlace }) {
  return (
    <a class={styles.ad} href={adHref(props.place)} target="_blank" rel="sponsored noopener">
      <span class={styles.art}>
        <span class={styles.glow} aria-hidden="true" />
        <span class={styles.ground} aria-hidden="true">
          <img
            class={styles.moving}
            src={scene}
            alt=""
            decoding="async"
            loading={props.place === "editor" ? "lazy" : undefined}
          />
          <img class={styles.still} src={still} alt="" decoding="async" loading="lazy" />
        </span>
        {/* the drawing's words, in the drawing's language */}
        <span class={hidden.text} lang="en">
          Pixel Eye: How good is your eye, really? 5 daily design puzzles. Play now.
        </span>
      </span>
      <span class={styles.line}>
        <span class={styles.site}>pixeleye.app</span>
        <Label>{t("Ad")}</Label>
      </span>
      <span class={hidden.text}>{t("(opens in a new tab)")}</span>
    </a>
  );
}
