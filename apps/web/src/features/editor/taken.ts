import type { ColorKind } from "@grabient/engine/css.ts";
import type { Stop } from "@grabient/engine/curve.ts";
import {
  type Effect,
  type EffectKind,
  effectFileAddress,
  hasEmbedScript,
  pastesToFigma
} from "@grabient/engine/effect.ts";
import { hasVideo } from "@grabient/engine/video-kinds.ts";
import {
  finishOf,
  type Size,
  type SizeChoice,
  type Style,
  sizeParam
} from "@grabient/engine/view.ts";
import type { Format } from "@grabient/ui/FormatStrip.tsx";
import { isAdmin } from "../account/session.ts";

/* What the editor's strips offer, and the palette as they take it. What makes the copies and the files (formats.ts) is
   code of its own, which comes once the first screen is live. */

/* A strip's formats over a picture: Copy hands over the address, the CSS and the pictures, Download saves the files the
   site serves (the Markdown in the address's place), and Copy link copies those files' addresses. A format keeps its
   place as the mode turns, so only the first chip changes. */
export const STRIP_COPY: readonly Format[] = ["url", "css", "svg", "png"];
export const STRIP_FILES: readonly Format[] = ["md", "css", "svg", "png"];
/** While an effect plays, Copy also hands over the two tags that play it behind a page (HTML) and the effect as
    Figma's own layers moving on Figma's timeline (engine/figma-{kind}.ts, figmaHtml), and Copy link the addresses of
    its files: the palette's Markdown naming it, the stylesheet of its first frame, its moving SVG, its first frame as
    PNG, and the script that plays it (server/files/effect-files.ts, embed.ts). */
export const STRIP_EFFECT_COPY: readonly Format[] = ["url", "css", "svg", "png", "html", "figma"];
export const STRIP_EFFECT_LINKS: readonly Format[] = ["md", "css", "svg", "png", "js"];
/** An effect's copies as it plays: Figma's layers where they move on its timeline (engine/effect.ts's pastesToFigma:
    an effect the pointer moves only while it roams); an effect whose paste could only stand still offers its SVG for
    Figma instead, which Figma takes as it is. */
export const effectCopyFormats = (effect: Pick<Effect, "kind" | "roam">): readonly Format[] =>
  pastesToFigma(effect) ? STRIP_EFFECT_COPY : STRIP_EFFECT_COPY.filter(f => f !== "figma");
/** An effect's links: its script where one plays it behind a page (engine/effect.ts's hasEmbedScript). */
export const effectLinkFormats = (kind: EffectKind): readonly Format[] =>
  hasEmbedScript(kind) ? STRIP_EFFECT_LINKS : STRIP_EFFECT_LINKS.filter(f => f !== "js");

/** Whether the server draws a new clip (/{seed}.mp4) for this reader, the clips being a preview: an admin's anywhere,
    and anyone's but on production (server/images/video-make.ts's makerOf), where premium accounts will join the
    admins. A production build is made for grabient.com alone (cloudflare.config.ts), and an admin who put the admin
    tools away sees the strip as any reader does. */
export const drawsClips = (): boolean => import.meta.env.MODE !== "production" || isAdmin();
/** While an effect a clip is drawn of plays (engine/video-kinds.ts), the stage's strip also downloads its MP4, drawn
    and coded in this browser (video-download.ts), and copies its address where the server would draw it for this
    reader (drawsClips). Copy hands over no clip, and a card's strip offers none. */
export const stageFileFormats = (kind: EffectKind): readonly Format[] =>
  hasVideo(kind) ? [...STRIP_FILES, "mp4"] : STRIP_FILES;
export function stageLinkFormats(kind: EffectKind): readonly Format[] {
  const links = effectLinkFormats(kind);
  if (!hasVideo(kind) || !drawsClips()) return links;
  /* the clip among the files, before the script that plays the effect */
  return [...links.filter(f => f !== "js"), "mp4", ...links.filter(f => f === "js")];
}
/** The reason a download of an MP4 fails where this browser cannot make one: no module worker, or no WebAssembly SIMD
    (video-download.ts). */
export const NO_VIDEO_HERE = "no video here";

/** The palette as it is taken: its view, its stops, and the pixels a picture of it is made at. */
export interface Taken {
  seed: string;
  style: Style;
  steps: number;
  angle: number;
  /** the soft and the grain over the gradient, 0 or none for none */
  soft?: number;
  grain?: number;
  size: SizeChoice | null;
  pixels: Size;
  /** the spelling its CSS is in where the page shows one of its own; the one chosen in Settings otherwise */
  colors?: ColorKind;
  stops: readonly Stop[];
  /** the effect the picture plays in place of the gradient, which a copy or a download takes: moving where it moves
      (an SVG), its first frame otherwise */
  effect?: Effect | null;
  /** the palette's name, which a copy for Figma names its frame */
  name?: string;
}

/** The reason a copy of a picture fails where the browser has no image clipboard. */
export const NO_IMAGE_CLIPBOARD = "no image clipboard";

/** An effect's file's address, at the pixels the stage shows once the reader set a size. */
export const effectFileUrl = (
  p: Taken,
  effect: Effect,
  f: "md" | "css" | "js" | "svg" | "png" | "mp4"
) =>
  effectFileAddress(
    location.origin,
    p.seed,
    effect,
    p.angle,
    f,
    sizeParam(p.size) ? p.pixels : undefined,
    finishOf(p)
  );
/** The address of the effect's clip, which Copy link copies and Download draws in this browser as the server draws it
    (video-download.ts): at the pixels the stage shows once the reader set a size, else at the clip's own. */
export const clipAddress = (p: Taken, effect: Effect) => effectFileUrl(p, effect, "mp4");
