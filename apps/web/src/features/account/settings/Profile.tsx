import { localHref, msg, t } from "@grabient/i18n";
import { Avatar } from "@grabient/ui/Avatar.tsx";
import { Button } from "@grabient/ui/Button.tsx";
import { Field } from "@grabient/ui/Field.tsx";
import { NavLink } from "@grabient/ui/NavLink.tsx";
import { Placeholder } from "@grabient/ui/Placeholder.tsx";
import { Status } from "@grabient/ui/Status.tsx";
import { Text } from "@grabient/ui/Text.tsx";
import { isServer } from "@solidjs/web";
import { useQueryClient } from "@tanstack/solid-query";
import { createSignal, isHydrating, onCleanup, Show } from "solid-js";
import { offline } from "../../../app/connection.ts";
import { shownError } from "../../../lib/query.ts";
import { inView } from "../../list/appearance.ts";
import { creditKey, writeCredit } from "../credit.ts";
import {
  account,
  api,
  engineNow,
  keptUserId,
  loginHref,
  refreshSession,
  sessionReady
} from "../session.ts";
import { readUsername, USERNAME_MAX } from "../username.ts";
import { CreditChoice } from "./Credit.tsx";
import styles from "./Settings.module.css";

/* The account's picture and display name, which readers see as its name: the code and the API call it the username. The
   name's rules are the Worker's own (username.ts), so the field says what the server would refuse, in the reader's
   language, under itself, where it is the field's description, and asks the server whether the name is free, and
   allowed, half a second after the last keystroke. A picture is cropped to a square and drawn at 256 by 256 as WebP in
   the browser, and sent with the name when Save is pressed. An empty field changes no name: the account keeps the one
   it has, or stays without one, so a picture saves on its own. A name set while it shows on no palette comes with an
   offer to show it on the palettes the account liked first, which stays off unless taken (the switch under the form);
   one set while it shows is checked again, and the line says if it went off. */

/** What a rename did to the account's name on palettes: still shown, or off until the new name is checked. A name
    the checks refuse is no name the server keeps. */
type RenamedCredit = "kept" | "unchecked";

const AVATAR_SIDE = 256;
const AVATAR_FILE_MAX = 5 * 1024 * 1024;
const CHECK_AFTER_MS = 500;

/** A chosen picture as the server keeps it: its middle square, 256 by 256, as WebP, or as JPEG from a browser that
    writes none. */
async function avatarBlob(file: File): Promise<Blob> {
  if (!["image/jpeg", "image/png", "image/webp"].includes(file.type)) {
    throw new Error(t("Choose a JPG, PNG or WebP image."));
  }
  if (file.size > AVATAR_FILE_MAX) throw new Error(t("Choose an image up to 5MB."));
  const url = URL.createObjectURL(file);
  try {
    const image = new Image();
    image.src = url;
    await image.decode();
    const canvas = document.createElement("canvas");
    canvas.width = canvas.height = AVATAR_SIDE;
    const context = canvas.getContext("2d");
    if (!context) throw new Error(t("Couldn't read this image."));
    const side = Math.min(image.naturalWidth, image.naturalHeight);
    context.drawImage(
      image,
      (image.naturalWidth - side) / 2,
      (image.naturalHeight - side) / 2,
      side,
      side,
      0,
      0,
      AVATAR_SIDE,
      AVATAR_SIDE
    );
    const written = (type: string) =>
      new Promise<Blob>((resolve, reject) =>
        canvas.toBlob(
          blob => (blob ? resolve(blob) : reject(new Error(t("Couldn't read this image.")))),
          type,
          0.9
        )
      );
    const webp = await written("image/webp");
    if (webp.type === "image/webp") return webp;
    /* Safari, and so every browser on an iPhone, writes no WebP and hands back a PNG. A JPEG is a tenth of it, and
       holds no clear pixels: what was clear is white */
    context.globalCompositeOperation = "destination-over";
    context.fillStyle = "#ffffff";
    context.fillRect(0, 0, AVATAR_SIDE, AVATAR_SIDE);
    return await written("image/jpeg");
  } finally {
    URL.revokeObjectURL(url);
  }
}

export function Profile(props: {
  /** the address Sign in leads back to: Settings, with a deletion's token when the page came with one */
  back: string;
  /** the name as the server holds it, which the field starts at once the session is known */
  name: () => string;
  onSaved: (name: string) => void;
  /** a failure from beyond the form that this line says: a sign-out the server refused */
  notice: () => string;
}) {
  const [typed, setTyped] = createSignal<string | null>(null);
  const [status, setStatus] = createSignal("");
  const [failed, setFailed] = createSignal(false);
  /* what the field itself says is wrong with the name typed, in its help line's place */
  const [nameError, setNameError] = createSignal("");
  const nameHelp = () => nameError() || t("Letters, numbers, underscores and hyphens.");
  const [checking, setChecking] = createSignal(false);
  const [available, setAvailable] = createSignal(true);
  const [saving, setSaving] = createSignal(false);
  const [staged, setStaged] = createSignal<{ blob: Blob; url: string } | null>(null);
  /* the offer of the name on palettes, after a username is set, and its own line */
  const queryClient = useQueryClient();
  const [offer, setOffer] = createSignal(false);
  const [offering, setOffering] = createSignal(false);
  const [offerFailure, setOfferFailure] = createSignal("");
  let fileInput!: HTMLInputElement;
  let checkTimer: ReturnType<typeof setTimeout> | undefined;
  let asked = 0;
  const current = () => account()?.username ?? "";
  const wanted = () => (typed() ?? props.name()).trim();
  const problem = (name: string) => {
    const read = readUsername(name);
    return read.problem === null ? "" : t(read.problem);
  };
  /* a name Save would send: an empty field sends none */
  const renaming = () => wanted() !== "" && wanted() !== current();
  /* a new name waits for its check and must pass it; with none, a chosen picture is enough */
  const canSave = () =>
    !saving() && (renaming() ? !checking() && available() && !problem(wanted()) : !!staged());
  const unstage = () => {
    const held = staged();
    if (held) URL.revokeObjectURL(held.url);
    setStaged(null);
  };
  onCleanup(() => {
    clearTimeout(checkTimer);
    const held = staged();
    if (held) URL.revokeObjectURL(held.url);
  });
  const say = (words: string, failure = false) => {
    setFailed(failure);
    setStatus(words);
  };

  const check = (value: string) => {
    setTyped(value);
    say("");
    setNameError("");
    setAvailable(true);
    setChecking(false);
    clearTimeout(checkTimer);
    const turn = ++asked;
    const name = value.trim();
    if (name === "" || name === current()) return;
    const broken = problem(name);
    if (broken) {
      setNameError(broken);
      return;
    }
    setChecking(true);
    checkTimer = setTimeout(async () => {
      try {
        const answer = await api<{ available: boolean; problem?: string }>(
          "/api/settings/username/check",
          { username: name }
        );
        if (turn !== asked) return;
        setAvailable(answer.available);
        setNameError(
          answer.problem
            ? t(answer.problem)
            : answer.available
              ? ""
              : t("That display name is taken.")
        );
      } catch {
        if (turn !== asked) return;
        setAvailable(false);
        setNameError(t("Couldn't check the display name. Try again."));
      } finally {
        if (turn === asked) setChecking(false);
      }
    }, CHECK_AFTER_MS);
  };

  const choose = async (file: File | undefined) => {
    if (!file) return;
    try {
      const blob = await avatarBlob(file);
      unstage();
      setStaged({ blob, url: URL.createObjectURL(blob) });
      say("");
    } catch (error) {
      // a picture the browser cannot decode fails in the browser's own words: the page says its own
      say(shownError(error, msg("Couldn't read this image.")), true);
    }
    fileInput.value = "";
  };

  const save = async (event: SubmitEvent) => {
    event.preventDefault();
    if (!canSave() || offline()) return;
    setSaving(true);
    say(t("Saving…"));
    try {
      const held = staged();
      if (held) {
        const response = await fetch("/api/settings/avatar", {
          method: "POST",
          credentials: "same-origin",
          headers: { "Content-Type": held.blob.type },
          body: held.blob
        });
        if (!response.ok) {
          const body = (await response.json().catch(() => ({}))) as { error?: unknown };
          throw new Error(
            t(typeof body.error === "string" ? body.error : msg("Couldn't upload the avatar."))
          );
        }
        unstage();
      }
      const renamed = renaming();
      const answer = renamed
        ? await api<{ credit?: RenamedCredit }>("/api/settings/username", { username: wanted() })
        : undefined;
      const user = await refreshSession(true);
      setTyped(null);
      props.onSaved(user?.username ?? "");
      /* a new username moved the account's private collections under it: the copy hears where before the form says
         so, so the next page leads to their new addresses */
      if (renamed) await engineNow()?.syncWithin(3000);
      const credit = answer?.credit;
      if (credit && user) queryClient.setQueryData(creditKey(user.id), credit === "kept");
      say(
        credit === "unchecked"
          ? t(
              "Saved. Your display name was taken off palettes until the new one is checked. Turn it on again below."
            )
          : t("Saved.")
      );
      setOfferFailure("");
      setOffer(renamed && !credit && !!user?.username);
    } catch (error) {
      say(shownError(error, msg("Couldn't save.")), true);
    } finally {
      setSaving(false);
    }
  };

  /* the offer taken: the server checks the name before it shows, and a refusal says why in the offer's line */
  const showName = async () => {
    setOffering(true);
    setOfferFailure("");
    try {
      const on = await writeCredit(true);
      const id = account()?.id;
      if (id) queryClient.setQueryData(creditKey(id), on);
      setOffer(false);
      say(t("Your display name now shows on the palettes you liked first."));
    } catch (error) {
      setOfferFailure(shownError(error, msg("Couldn't save.")));
    } finally {
      setOffering(false);
    }
  };

  const shownName = () => account()?.username || account()?.name || undefined;
  /* Who the section draws for: the account or a visitor once the session answers, and until then whoever this browser
     kept, so nothing moves when the answer is the likely one and no reader is shown the other's page first. The
     server's document cannot know: it holds both the form and the way in, unmarked, and its head's script shows one
     (Settings.module.css). */
  const fromDocument = isServer || isHydrating();
  const drawnFor = () => {
    if (sessionReady()) return account() ? "account" : "visitor";
    return fromDocument ? undefined : keptUserId() ? "account" : "visitor";
  };
  return (
    <section class={[styles.section, styles.profile]} id="profile" data-for={drawnFor()}>
      <div class={styles.head}>
        <div class={styles.heading}>
          <Text variant="h2">{t("Profile")}</Text>
          <Show when={!!account() || !sessionReady()}>
            <span class={styles.account}>
              <NavLink href={localHref(inView("/palettes/saved"))} small>
                {t("Saved palettes")}
              </NavLink>
            </span>
          </Show>
        </div>
        <div class={styles.account}>
          <Text variant="lede">{t("Update your display name and avatar.")}</Text>
        </div>
        <div class={styles.visitor}>
          <Text variant="lede">{t("Sign in to change your profile.")}</Text>
        </div>
      </div>
      <Show when={!account()}>
        <div class={styles.visitor}>
          <Button
            variant="primary"
            size="lg"
            href={localHref(loginHref(props.back))}
            disabled={offline()}
          >
            {t("Sign in")}
          </Button>
        </div>
      </Show>
      {/* drawn before the session answers too, for the account this browser kept, with nothing to change until it
          does: the form is where it lands, and nothing moves */}
      <Show when={!!account() || !sessionReady()}>
        <form class={[styles.form, styles.account]} onSubmit={e => void save(e)}>
          <div class={styles.avatarRow}>
            <Show
              when={account()}
              fallback={<Placeholder width="64px" height="64px" round="surface" />}
            >
              <Avatar
                size="lg"
                name={shownName()}
                src={staged()?.url || account()?.image || undefined}
              />
            </Show>
            <div class={styles.avatarText}>
              <input
                ref={fileInput}
                class={styles.hidden}
                type="file"
                accept="image/jpeg,image/png,image/webp"
                onChange={event => void choose(event.currentTarget.files?.[0])}
              />
              <Button
                size="lg"
                disabled={!account() || saving() || offline()}
                onClick={() => (staged() ? unstage() : fileInput.click())}
              >
                {staged() ? t("Keep current avatar") : t("Change avatar")}
              </Button>
              <Text variant="caption">{t("JPG, PNG or WebP, up to 5MB.")}</Text>
            </div>
          </div>
          {/* the value follows what was typed: Solid writes it again whenever another of the field's states
                changes (an error shown, the connection lost), which would put the saved name back */}
          <Field
            label={t("Display name")}
            name="username"
            value={typed() ?? props.name()}
            autocomplete="username"
            maxlength={USERNAME_MAX}
            invalid={!!nameError()}
            disabled={!account() || offline()}
            help={nameHelp()}
            onInput={check}
          />
          <div class={styles.actions}>
            {/* with no connection neither the name nor the picture can change, and the line says so */}
            <Status error={(failed() || !!props.notice()) && !offline()}>
              {offline()
                ? t("You're offline.")
                : props.notice() || (checking() ? t("Checking…") : status())}
            </Status>
            <Button variant="primary" size="lg" type="submit" disabled={!canSave() || offline()}>
              {saving() ? t("Saving…") : t("Save")}
            </Button>
          </div>
          <Show when={offer()}>
            <div class={styles.offer}>
              <div class={styles.choiceText}>
                <Text variant="body" strong id="credit-offer">
                  {t("Show your display name on the palettes you liked first?")}
                </Text>
                <div class={styles.lines}>
                  <div class={[styles.cell, { [styles.unseen]: !!offerFailure() }]}>
                    <Text variant="small" as="p">
                      {t("Anyone can see it there. You can change this below.")}
                    </Text>
                  </div>
                  <div class={styles.cell}>
                    <Status error={!!offerFailure()}>{offerFailure()}</Status>
                  </div>
                </div>
              </div>
              {/* biome-ignore lint/a11y/useSemanticElements: the offer's two answers, which a fieldset would box */}
              <div class={styles.offerPresses} role="group" aria-labelledby="credit-offer">
                <Button size="lg" disabled={offering()} onClick={() => setOffer(false)}>
                  {t("Not now")}
                </Button>
                <Button
                  variant="primary"
                  size="lg"
                  disabled={offering() || offline()}
                  onClick={() => void showName()}
                >
                  {offering() ? t("Checking…") : t("Show my display name")}
                </Button>
              </div>
            </div>
          </Show>
        </form>
        <div class={[styles.choices, styles.account]}>
          <CreditChoice />
        </div>
      </Show>
    </section>
  );
}
