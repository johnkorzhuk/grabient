import { formatDate, localHref, msg, rich, t } from "@grabient/i18n";
import { announce } from "@grabient/ui/announce.ts";
import { Button } from "@grabient/ui/Button.tsx";
import { Coins, coinHost } from "@grabient/ui/Coins.tsx";
import { PaletteCount } from "@grabient/ui/CollectionGroup.tsx";
import { ColorCodes } from "@grabient/ui/ColorCodes.tsx";
import { Field } from "@grabient/ui/Field.tsx";
import { Icon } from "@grabient/ui/Icon.tsx";
import { Label } from "@grabient/ui/Label.tsx";
import { phrased } from "@grabient/ui/phrases.tsx";
import { Text } from "@grabient/ui/Text.tsx";
import { Textarea } from "@grabient/ui/Textarea.tsx";
import { tooltip } from "@grabient/ui/Tooltip.tsx";
import { createEffect, createSignal, flush, Show, untrack } from "solid-js";
import { offline } from "../../app/connection.ts";
import { codeFormat } from "../../lib/color-format.ts";
import { relativeAge } from "../gallery/drawing.ts";
import { collectionHref } from "./address.ts";
import { failedWrite } from "./collect.ts";
import styles from "./collections.module.css";
import { ownerLabel } from "./drawing.ts";
import { DESCRIPTION_MAX, TITLE_MAX } from "./schema.ts";
import type { CollectionDocument, CopyStanding } from "./types.ts";

/* A collection's heading: its title, with the description as the title's tooltip and in a paragraph for a screen reader
   (the title takes the keyboard's focus and a tap to show it, as the age does its date), then the byline: Private, who
   made it (or, on the owner's saved copy, where it was saved from, whose colors open under the pointer), its age and
   how many palettes it holds. The owner of an account's collection edits its words here: the title and the description
   take the heading's place, Enter saves and Escape lets them be. The keyboard goes into the title as they open and back
   to Edit as they close, to Edit on the page drawn at the collection's new address when a new title moved it. The
   title stays the page's heading for a reader who listens, who hears Saved once the words are written. */

export function Heading(props: {
  doc: CollectionDocument;
  /** who sees it, as the page shows it while a change is on its way */
  visibility: CollectionDocument["visibility"];
  /** the account's saved copy, on the copy's own page */
  savedFrom: CopyStanding | null;
  /** the clock its age is told against */
  now: number;
  admin: boolean;
  /** the one color the collection is of, by its address: its codes close the byline */
  color?: { hex: string } | null;
  /** the owner of an account's collection, who may edit its words */
  editable: boolean;
  /** writes new words; rejects with the reason to show. Answers true when they moved the collection to a new address,
      where the page is drawn anew */
  onWords: (words: { title: string; description: string }) => Promise<boolean>;
  /** drawn at the address its words just moved it to */
  landed?: boolean;
}) {
  const [editing, setEditing] = createSignal(false);
  const [busy, setBusy] = createSignal(false);
  const [error, setError] = createSignal("");
  let draft = { title: "", description: "" };
  let form: HTMLFormElement | undefined;
  let edit!: HTMLSpanElement;
  const toTitle = () => {
    flush();
    form?.querySelector("input")?.focus();
  };
  const start = () => {
    draft = { title: props.doc.title, description: props.doc.description };
    setError("");
    setEditing(true);
    toTitle();
  };
  /* a close with the focus in the form, or dropped by a press that went still while it saved, returns it to Edit */
  const stop = () => {
    const held = document.activeElement;
    const back = !held || held === document.body || !!form?.contains(held);
    setEditing(false);
    if (!back) return;
    flush();
    edit.querySelector("button")?.focus();
  };
  const save = async () => {
    if (busy()) return;
    const title = draft.title.trim();
    const description = draft.description.trim();
    if (title === props.doc.title && description === props.doc.description) return stop();
    setBusy(true);
    setError("");
    try {
      /* moved, the form stays as it is until the page leaves */
      if (await props.onWords({ title, description })) return;
      setBusy(false);
      stop();
      announce(t("Saved."));
    } catch (reason) {
      setError(failedWrite(reason));
      setBusy(false);
      toTitle();
    }
  };
  /* drawn at the collection's new address, the heading takes the keyboard the form left once Edit stands, unless the
     reader has taken it elsewhere */
  let landing = untrack(() => !!props.landed);
  createEffect(
    () => props.editable,
    editable => {
      if (!landing || !editable) return;
      landing = false;
      const held = document.activeElement;
      if (held && held !== document.body) return;
      edit.querySelector("button")?.focus();
      announce(t("Saved."));
    }
  );
  const updated = () =>
    t("Updated {date}", { date: formatDate(props.doc.updatedAt, { dateStyle: "long" }) });
  const titleTip = tooltip(() => props.doc.description || undefined);
  const ageTip = tooltip(updated);

  return (
    <>
      <div class={styles.heading} data-gone={editing() ? "" : undefined}>
        <Text variant="title" as="h1">
          <span
            dir="auto"
            data-tip={props.doc.description || undefined}
            ref={titleTip}
            tabindex={props.doc.description && !editing() ? 0 : undefined}
          >
            {phrased(props.doc.title)}
          </span>
        </Text>
        <Show when={props.editable}>
          <span ref={edit} class={styles.edit}>
            <Button
              icon
              variant="ghost"
              aria-label={t("Edit {name}", { name: props.doc.title })}
              tip={t("Edit")}
              disabled={offline()}
              onClick={start}
            >
              <Icon name="edit" size={14} />
            </Button>
          </span>
        </Show>
        <Show when={props.doc.description}>
          <p class={styles.hidden} dir="auto">
            {props.doc.description}
          </p>
        </Show>
        <span
          class={styles.facts}
          data-saved={props.savedFrom ? "" : undefined}
          data-color={props.color ? "" : undefined}
        >
          <Show when={props.visibility === "private"}>
            <Label>{t("Private")}</Label>
          </Show>
          <Show
            when={props.savedFrom}
            fallback={
              <>
                <span class={styles.owner}>
                  <Text variant="ui">
                    <span dir="auto">{ownerLabel(props.doc.owner, props.admin)}</span>
                  </Text>
                </span>
                <Text variant="ui">·</Text>
              </>
            }
          >
            {held => (
              <>
                <span class={styles.from}>
                  <Text variant="ui">
                    {rich(
                      "Saved from <source>{title}</source>",
                      {
                        /* the source needs the server: with no connection its title stands as words, and
                           shows no colors */
                        source: words => (
                          <Show when={!offline()} fallback={<span dir="auto">{words}</span>}>
                            <span class={coinHost}>
                              <a
                                class={styles.source}
                                href={localHref(collectionHref(held().source.slug))}
                                dir="auto"
                              >
                                {words}
                              </a>
                              <Coins colors={held().source.colors} />
                            </span>
                          </Show>
                        )
                      },
                      { title: held().source.title }
                    )}
                  </Text>
                </span>
                <span class={styles.wide}>
                  <Text variant="ui">·</Text>
                </span>
              </>
            )}
          </Show>
          <time
            datetime={new Date(props.doc.updatedAt).toISOString()}
            data-tip={updated()}
            ref={ageTip}
            tabindex={0}
          >
            <Text variant="ui">{relativeAge(props.doc.updatedAt, props.now)}</Text>
          </time>
          <Text variant="ui">·</Text>
          <PaletteCount count={props.doc.itemCount} />
          <Show when={props.color}>
            {color => (
              <>
                <span class={styles.wide}>
                  <Text variant="ui">·</Text>
                </span>
                <ColorCodes hex={color().hex} format={codeFormat()} />
              </>
            )}
          </Show>
        </span>
      </div>
      <Show when={editing()}>
        <form
          ref={form}
          class={styles.editor}
          data-form=""
          onSubmit={e => {
            e.preventDefault();
            void save();
          }}
          onKeyDown={e => {
            if (e.key === "Escape") stop();
          }}
        >
          <Field
            label={t("Title")}
            name="title"
            value={draft.title}
            maxlength={TITLE_MAX}
            required
            disabled={busy()}
            invalid={!!error()}
            help={error() || undefined}
            onInput={value => {
              draft.title = value;
            }}
          />
          <Textarea
            label={t("Description")}
            name="description"
            value={draft.description}
            rows={3}
            maxlength={DESCRIPTION_MAX}
            disabled={busy()}
            onInput={value => {
              draft.description = value;
            }}
          />
          <div class={styles.editActions}>
            <Button size="lg" disabled={busy()} onClick={stop}>
              {t("Cancel")}
            </Button>
            <Button size="lg" variant="primary" type="submit" disabled={busy() || offline()}>
              {t(busy() ? msg("Saving…") : msg("Save"))}
            </Button>
          </div>
        </form>
      </Show>
    </>
  );
}
