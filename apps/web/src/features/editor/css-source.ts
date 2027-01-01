import { type ColorKind, colorKind, cssBlock, cssWide } from "@grabient/engine/css.ts";
import type { Stop } from "@grabient/engine/curve.ts";
import { isSwatchStyle, type View } from "@grabient/engine/view.ts";
import { t } from "@grabient/i18n";
import type { CodeSource } from "@grabient/ui/PaletteCode.tsx";
import { colorFormat } from "../../lib/color-format.ts";
import { drawn } from "../../lib/picture.ts";
import { GRAIN_SHOWN, grainDataUrl } from "./copy-finish.ts";

/* spellings are notation and stay as written */
const SPELLINGS = (["oklch", "hex", "rgb", "hsl"] as const).map(id => ({ id, label: id }));

/** A palette's CSS for a code pane, in each spelling of its colors, opening in the one the reader chose in Settings or
    in `initial`, and the line under it that says what it is. The editor's sheet and the gradient generator show it. It
    draws a soft view's blurred stops at their places (engine/soft.ts), and the grain's tile over them, shown elided and
    copied whole. */
export function cssSource(
  stops: readonly Stop[],
  view: Pick<View, "style" | "angle"> & Partial<Pick<View, "soft" | "grain">>,
  o: { initial?: ColorKind; painted?: ReturnType<typeof drawn> } = {}
): CodeSource & { id: "css" } {
  const n = stops.length;
  const bands = isSwatchStyle(view.style);
  const painted = o.painted ?? drawn(stops, view);
  const shown = painted.stops;
  const text = (kind: ColorKind, grain?: string) =>
    cssBlock(shown, painted.style, view.angle, kind, {
      ...(painted.at ? { at: painted.at } : {}),
      ...(view.grain ? { grain: `url("${grain ?? GRAIN_SHOWN}")` } : {})
    });
  /* the second sentence where the CSS carries a Display-P3 line under its media query */
  const p3 = (note: string) => (cssWide(shown) ? `${note} ${t("Plus a Display P3 line.")}` : note);
  const cssNote = (kind: ColorKind) =>
    painted.at
      ? t(
          "{count, plural, one {# stop, blurred along the line} other {# stops, blurred along the line}}.",
          {
            count: shown.length
          }
        )
      : kind === "oklch"
        ? bands
          ? t("{count, plural, one {# hard band} other {# hard bands}} as oklch().", { count: n })
          : t(
              "{count, plural, one {# stop, blended in OKLCH} other {# stops, blended in OKLCH}} as oklch().",
              { count: n }
            )
        : kind === "hex"
          ? bands
            ? t("{count, plural, one {# sRGB hard band} other {# sRGB hard bands}} as hex.", {
                count: n
              })
            : t("{count, plural, one {# sRGB stop} other {# sRGB stops}} as hex.", { count: n })
          : bands
            ? t("{count, plural, one {# sRGB hard band} other {# sRGB hard bands}} as {fn}.", {
                count: n,
                fn: `${kind}()`
              })
            : t("{count, plural, one {# sRGB stop} other {# sRGB stops}} as {fn}.", {
                count: n,
                fn: `${kind}()`
              });
  return {
    id: "css",
    label: "CSS",
    spellings: SPELLINGS,
    initial: o.initial ?? colorFormat(),
    text: s => text(colorKind(s)),
    take: s => {
      const kind = colorKind(s);
      return view.grain
        ? grainDataUrl(view.grain).then(data => text(kind, data))
        : Promise.resolve(text(kind));
    },
    note: s => p3(cssNote(colorKind(s)))
  };
}
