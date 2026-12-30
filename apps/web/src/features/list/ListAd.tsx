import { t } from "@grabient/i18n";
import hidden from "@grabient/ui/hidden.module.css";
import { Label } from "@grabient/ui/Label.tsx";
import { Dynamic } from "@solidjs/web";
import { createSignal, onSettled, Show } from "solid-js";
import type { Eye } from "./AdScene.tsx";
import styles from "./ListAd.module.css";
import still from "./pixeleye/scene-still.svg?url";

/* The ad in a palette list's first cell and before the editor's similar palettes: Pixel Eye's, as its maker drew it
   (16 Dec 2026), on a palette card's footprint, its line saying where it leads and that it is an ad. The drawing lays
   itself out at any card's width: a pixel computer in a meadow, PLAY on its screen before a flashing cursor (its
   screen's eye left on 16 Dec 2026), with the logo, the headline and the press beside it. The page arrives with it held
   still. Once the card is near the screen and the page is at rest, the scene that moves is laid over it (AdScene.tsx):
   ten seconds in which the day turns to sunset and back, starting from the moment the still picture shows, and the
   logo's eye, whose iris glides toward the pointer while it is on the card. Where the reader asked for less motion the
   still picture stays, by the site's own setting as all else that moves (ui/motion.ts). The link names Grabient as the
   visit's source and the ad's place as its content, which Pixel Eye's analytics read, and keeps the referrer the site
   sends (grabient.com) where other links to other sites drop it. */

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

/* once the page has loaded and its thread has nothing to do; Safari has no requestIdleCallback, and a short timer
   stands in */
const atRest = (act: () => void) => {
  const idle = () => {
    if (typeof requestIdleCallback === "function") requestIdleCallback(act, { timeout: 4000 });
    else setTimeout(act, 600);
  };
  if (document.readyState === "complete") idle();
  else addEventListener("load", idle, { once: true });
};

/** A list's lead (PaletteFeed's, its placeholder's, a group's): the ad in its first cell, saying where it stands. */
export const adLead = (place: () => AdPlace) => () => <ListAd place={place()} />;

export function ListAd(props: { place: AdPlace }) {
  let art!: HTMLSpanElement;
  /* the scene that moves, and the eye that follows the pointer: asked for once the card is near the screen and the page
     is at rest, so neither the page's start nor its first presses wait on them */
  const [scene, setScene] = createSignal<typeof import("./AdScene.tsx").default | null>(null);
  let eye: Eye | null = null;
  onSettled(() => {
    let gone = false;
    const near = new IntersectionObserver(
      seen => {
        if (!seen.some(at => at.isIntersecting)) return;
        near.disconnect();
        atRest(() => {
          if (gone) return;
          void import("./AdScene.tsx").then(
            part => {
              if (!gone) setScene(() => part.default);
            },
            () => {
              /* the still picture stays */
            }
          );
        });
      },
      { rootMargin: "300px" }
    );
    near.observe(art);
    return () => {
      gone = true;
      near.disconnect();
    };
  });
  return (
    <a class={styles.ad} href={adHref(props.place)} target="_blank" rel="sponsored noopener">
      <span
        ref={art}
        class={styles.art}
        onPointerDown={e => eye?.follow(e)}
        onPointerMove={e => eye?.follow(e)}
        onPointerLeave={e => eye?.leave(e)}
      >
        <span class={styles.ground} aria-hidden="true">
          <img
            class={styles.still}
            src={still}
            alt=""
            decoding="async"
            loading={props.place === "editor" ? "lazy" : undefined}
          />
          <Show when={scene()}>
            {Scene => (
              <Dynamic
                component={Scene()}
                eye={(made: Eye) => {
                  eye = made;
                }}
              />
            )}
          </Show>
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
