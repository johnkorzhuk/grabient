import { Fit } from "@grabient/ui/Fit.tsx";
import { SaveToCollection } from "@grabient/ui/SaveToCollection.tsx";
import { createEffect, type Element, type Owner, runWithOwner, useContext } from "solid-js";
import { signInUnavailable } from "../../app/connection.ts";
import { ShellContext } from "../../app/shell.ts";
import type { Drawn, Own } from "../../lib/palette.ts";
import { COUNT_FRESH_MS } from "../account/likes.ts";
import { createChecklists } from "../collections/collect.ts";
import { ItemCard } from "../collections/ItemCard.tsx";
import type { ListView } from "../list/appearance.ts";
import { createSelectionScreen } from "../selection/SelectionScreen.tsx";
import { keptItem, selection } from "../selection/selection.ts";
import { type Alive, alive } from "./alive.ts";
import type { Place } from "./place.ts";

/* A card's own component, drawn in the place of the one the server drew, from what that one says, and the selection's
   screen over the page. It loads with the first card a reader reaches. */

const words = (card: HTMLElement, at: string) => card.querySelector(at)?.textContent?.trim();

/* the thumbs say what they are for; the page answers a press on them (Still.tsx) */
function fitOf(card: HTMLElement): Element {
  const said = card.querySelector<HTMLElement>("fieldset[data-for]")?.dataset;
  if (!said) return undefined;
  const { for: kind, of } = said;
  return <Fit {...(kind === "query" ? { query: of } : { collection: of })} />;
}

/** The card of a still card's palette, alive, drawn before the still one, which the caller takes away: an effect's still
    is on it from its first frame, by the name both give it, or drawn for the room it stands in. */
export function drawCard(o: {
  card: HTMLElement;
  own: Own;
  view: () => ListView & { limit?: number };
  place: () => Place;
  say: (message: string, error?: boolean) => void;
  owner: Owner;
}): Alive {
  const { card, own } = o;
  const title = words(card, "[data-title]");
  const description = card.querySelector<HTMLElement>("[data-title]")?.dataset.title;
  const { at } = o.place();
  const draw = () => {
    const checklists = createChecklists(o.say);
    return (
      <ItemCard
        own={own}
        look={own.look}
        words={{ ...(title ? { title } : {}), ...(description ? { description } : {}) }}
        view={o.view()}
        age={words(card, "[data-age]") ?? ""}
        likes={Number(words(card, "[aria-pressed] > span:last-child") ?? 0)}
        /* as old as a kept page can be, so a like this browser made since stands over it, and not yet due to be asked */
        readAt={Date.now() - COUNT_FRESH_MS + 1000}
        collection={at.collection}
        place={() => o.place().place}
        at={() => at}
        collect={checklists.card}
        note={o.say}
        fit={fitOf(card)}
      />
    );
  };
  return alive(o.owner, draw, card);
}

/** The selection on the page the server drew: its press in the room the page keeps for it, at the end of its row and
    floating on a phone, and the export screen in the page's place once the address asks for it, as every page of
    components has them (gallery/page.tsx). The page stays beneath, out of sight, so Close returns to it as it was. */
export function drawSelection(o: {
  host: HTMLElement;
  say: (message: string) => void;
  /** what the frame paints while the screen is not open */
  paint: () => readonly Drawn[];
  owner: Owner;
}): () => void {
  const { host, say, owner } = o;
  const main = host.querySelector("main")!;
  const chosen = runWithOwner(owner, () => {
    const saving = createChecklists(say).selection(() => selection().map(keptItem));
    const screen = createSelectionScreen({
      note: say,
      save: () => (
        <SaveToCollection
          own={saving.own}
          onOwn={saving.onOwn}
          onChanged={saving.onChanged}
          onToggle={saving.onToggle}
          onNew={saving.onNew}
          signIn={saving.signIn}
          disabled={signInUnavailable()}
        />
      )
    });
    /* after the selection's own, so this one stands: the selection while its screen is shown, else the page's palettes */
    useContext(ShellContext)?.paint(() => (screen.open() ? selection() : o.paint()));
    return screen;
  });
  const swapped = (
    [
      ["end", chosen.button],
      ["float", chosen.float]
    ] as const
  ).flatMap(([place, draw]) => {
    const still = host.querySelector<HTMLElement>(`[data-selected="${place}"]`);
    if (!still) return [];
    const { element, end } = alive(owner, draw);
    still.replaceWith(element);
    return [{ still, element, end }];
  });
  const screen = alive(owner, () => <div style={{ display: "contents" }}>{chosen.screen()}</div>);
  main.after(screen.element);
  const footer = host.querySelector("footer");
  const corner = host.querySelector("[data-top]");
  const cover = (open: boolean, raised: boolean) => {
    main.hidden = open;
    // the export screen has no footer under it
    if (open) footer?.remove();
    else if (footer) host.append(footer);
    // the way back up stands above the floating press
    corner?.toggleAttribute("data-raised", raised && !open);
  };
  runWithOwner(owner, () =>
    createEffect(
      () => [chosen.open(), selection().length > 0] as const,
      ([open, raised]) => cover(open, raised)
    )
  );
  return () => {
    cover(false, false);
    screen.element.remove();
    screen.end();
    for (const { still, element, end } of swapped) {
      element.replaceWith(still);
      end();
    }
  };
}
