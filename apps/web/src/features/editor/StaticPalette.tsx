import { cardBackground, cssLine } from "@grabient/engine/css.ts";
import { sampleStops } from "@grabient/engine/curve.ts";
import { isFixedSize, viewSearch } from "@grabient/engine/view.ts";
import { locale, localHref, t } from "@grabient/i18n";
import { For, Show } from "solid-js";
import { CARD_SIZE, heading, paletteFacts, paletteFile, relTo } from "../../lib/page-meta.ts";
import { BOOT_SCRIPT } from "./boot.ts";
import type { PaletteData } from "./page.ts";
import { metaPage } from "./static-page.ts";

/** The page a crawler reads, and a reader whose scripts never come. It says what the palette is, shows it and the CSS
    that draws it, and leads on: to the collections that hold it, the palettes like it, and the same palette as data. */
function Words(props: { data: PaletteData }) {
  const page = () => props.data.page;
  /* the server's words, or the palette named here for one the browser opened */
  const title = () => props.data.heading ?? heading(metaPage(props.data.page, props.data.facts));
  /* how it is drawn, as the editor says it under its name */
  const facts = () => paletteFacts(metaPage(props.data.page, props.data.facts));
  const stops = () => sampleStops(page().palette, page().view.steps);
  /* the same palette as data and as Markdown, drawn the same way; a picture at a fixed size keeps it */
  const view = () => viewSearch({ ...page().view, size: null });
  const size = () => (isFixedSize(page().view.size) ? page().view.size : null);
  const png = () => paletteFile(page().seed, page().view, "png");
  /* the picture's words, as its share card's say them */
  const alt = () => props.data.meta?.imageAlt ?? title();
  return (
    <div class="palette-static">
      <a href={localHref("/")}>{t("Grabient palettes")}</a>
      <h1 dir="auto">{title()}</h1>
      {/* the palette as a file, which an image search indexes, over its painted colors while it loads; lazy, so a
            browser that boots the editor, which hides this page, never asks for it */}
      <img
        data-picture=""
        src={png()}
        alt={alt()}
        width={size()?.width ?? CARD_SIZE.width}
        height={size()?.height ?? CARD_SIZE.height}
        loading="lazy"
        decoding="async"
        style={{
          background:
            cardBackground(page().seed, page().view.style, page().view.steps, page().view.angle) ??
            undefined,
          ...(size() ? { "aspect-ratio": `${size()?.width} / ${size()?.height}` } : {})
        }}
      />
      {/* the generator's page says what it is for, in the words its result in a search has */}
      <Show when={page().generator && props.data.meta}>{meta => <p>{meta().description}</p>}</Show>
      <p>{facts()}</p>
      <p>
        {t(
          "{keyframes, plural, one {# editable OKLCH keyframe} other {# editable OKLCH keyframes}}.",
          { keyframes: page().palette.anchors.length }
        )}
      </p>
      <ul data-stops="" dir="ltr">
        <For each={stops()}>
          {stop => (
            <li>
              <span style={{ background: stop.hex }} />
              {stop.hex}
            </li>
          )}
        </For>
      </ul>
      <h2>CSS</h2>
      <pre dir="ltr">
        <code>{cssLine(stops(), page().view.style, page().view.angle, "oklch")}</code>
      </pre>
      <Show when={props.data.facts?.heldBy.length}>
        <h2>{t("In these collections")}</h2>
        <p data-links="">
          <For each={props.data.facts?.heldBy}>
            {held => (
              /* a title in the page's language says the collection's page is indexed in it */
              <a
                href={localHref(`/${held.slug}`)}
                rel={relTo(localHref(`/${held.slug}`), held.english ? [locale()] : [])}
              >
                {held.title}
              </a>
            )}
          </For>
        </p>
      </Show>
      {/* the palettes like this one are a search the index never keeps: nofollow, so a crawler that reads every palette
          renders no search for each; the files are no pages, and a picture is drawn for each visit */}
      <p data-links="">
        <a href={localHref(`/palettes?q=${encodeURIComponent(page().seed)}`)} rel="nofollow">
          {t("Similar palettes")}
        </a>
        <a href={localHref("/collections")}>{t("Collections")}</a>
        <a href={png()} rel={relTo(png())}>
          {t("Download PNG")}
        </a>
        <a href={`/${page().seed}.json${view()}`} rel={relTo(`/${page().seed}.json`)}>
          {t("Palette JSON")}
        </a>
        <a href={`/${page().seed}.md${view()}`} rel={relTo(`/${page().seed}.md`)}>
          {t("Markdown")}
        </a>
        <Show when={!page().generator}>
          <a href={localHref("/gradient-generator")}>{t("Gradient generator")}</a>
        </Show>
        <a href={localHref("/about")}>{t("How it works")}</a>
      </p>
    </div>
  );
}

/** The same at the head of the editor's page as the server sends it. The boot's script stands before it, so a browser
    that runs scripts has the mark before it reads the page, and shows the editor's first screen, which follows. The
    server alone draws it: a script the browser draws is never run, so the browser's build carries none of it. */
export const StaticPart = (props: { data: PaletteData }) => (
  <>
    <script innerHTML={import.meta.env.SSR ? BOOT_SCRIPT : ""} />
    <Words data={props.data} />
  </>
);

/** The same alone, whole, where no editor can stand. */
export const StaticPalette = (props: { data: PaletteData }) => (
  <main id="main">
    <Words data={props.data} />
  </main>
);
