import { gradientCss } from "@grabient/engine/css.ts";
import { isSwatchStyle } from "@grabient/engine/view.ts";
import type { Element } from "solid-js";
import button from "./Button.module.css";
import hidden from "./hidden.module.css";
import { msg, t } from "./i18n.ts";
import like from "./Like.module.css";
import styles from "./PaletteCard.module.css";
import type { PaletteCardProps } from "./PaletteCard.tsx";
import { attr, icon, markup, text } from "./still.ts";

/* marked pure, so a browser's bundle, which draws no still card, holds none of this */
const EDIT = /* @__PURE__ */ icon("edit", 13);
const PLUS = /* @__PURE__ */ icon("plus", 14);
const HEART = /* @__PURE__ */ icon("heart", 22);

/** A card at rest as the server's markup alone (still.ts): PaletteCard's own, to the byte, a soft gradient's stops and
    the grain over it included. Null for a card in any other state (removed, picked, named by its owner) and for one
    whose picture is an effect's (its list's, or its own as its save kept it), which the component draws. */
export function stillCard(props: PaletteCardProps): Element | null {
  if (props.removed || props.selectable || props.naming || props.selected || props.state)
    return null;
  if (props.picture || props.pictureLabel) return null;
  const { name, style, age, title, credit, description, likes, grain } = props;
  const named = { name };
  const edit = t("Edit {name}", named);
  const count = props.liked ? Math.max(likes, 1) : likes;
  const by = !title && credit ? `<span class="${styles.by}">${text(` · ${credit}`)}</span>` : "";
  const art = `class="${button.button}" data-variant="art" data-size="sm" data-icon=""`;
  const focus = !title && description ? ' tabindex="0"' : "";
  const own = props.own ? ` data-own="${attr(props.own)}"` : "";
  const said = props.own ? ` data-title="${attr(description ?? "")}"` : "";
  const titled = title
    ? `<span class="${styles.named}"${said} dir="auto" tabindex="0">${text(title)}</span>`
    : "";
  const speckled = grain
    ? `<span class="${styles.grain}" style="background-image:${attr(grain.image)};opacity:${grain.opacity}" aria-hidden="true"></span>`
    : "";
  return markup(
    [
      `<article class="${styles.card}" aria-label="${attr(t(msg("{name} palette"), named))}"><div class="${styles.art}"><div class="${styles.paint}" style="background:${attr(gradientCss(props.stops, style, props.angle, undefined, props.at))}"${own} role="img" aria-label="${attr(t(isSwatchStyle(style) ? msg("{name} swatches") : msg("{name} gradient"), named))}">${speckled}</div><span class="${styles.lead}"><a ${art} href="${attr(props.href)}"${props.rel ? ` rel="${attr(props.rel)}"` : ""} aria-label="${attr(edit)}">${EDIT}<span class="${hidden.text}">${text(edit)}</span></a>`,
      `</span><span class="${styles.pick}"><button ${art} type="button" aria-label="${attr(t(msg("Add to selection")))}">${PLUS}</button></span></div><div class="${styles.meta}"${title ? ' data-named=""' : ""}><span class="${styles.when}"><span class="${styles.age}"${props.own ? ' data-age=""' : ""}${focus}>${text(age)}${by}</span>${titled}</span><span class="${styles.judge}"><span class="${styles.fit}">`,
      `</span><button type="button" class="${like.like}" data-variant="plain"${props.liked ? ' data-liked=""' : ""}${props.likeDisabled ? " disabled" : ""} aria-pressed="${props.liked ? "true" : "false"}" aria-label="${attr(t("{count, plural, one {Like, #} other {Like, #}}", { count }))}"><span class="${like.heart}">${props.liked ? icon("heart", 22, true) : HEART}</span><span class="${like.count}">${count}</span></button></span></div></article>`
    ],
    props.lead,
    props.fit
  );
}
