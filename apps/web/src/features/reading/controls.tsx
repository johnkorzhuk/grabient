import { FormatStrip, SWATCH_CHIPS } from "@grabient/ui/FormatStrip.tsx";
import { createMemo, type Owner } from "solid-js";
import { Actions } from "../collections/Actions.tsx";
import { COLLECTION_FORMATS, collectionTakings } from "../collections/take.ts";
import { cardPlays, type ListView } from "../list/appearance.ts";
import { type Alive, alive, standIn } from "./alive.ts";
import { ownOf, picturesIn } from "./reading.ts";
import { keptEffect, shownIn } from "./still.ts";

/* A collection's own controls, drawn in the place of the ones the server drew: the presses at the end of its row and
   the strip of its files, as a reader signed out has them. An account's are the live page's. */

const none = () => {};

/** The controls a mark stands on, alive in their place. */
export function drawControls(o: {
  at: HTMLElement;
  host: HTMLElement;
  slug: string;
  view: () => ListView;
  say: (message: string) => void;
  owner: Owner;
}): Alive {
  const { at, host, slug, view, say, owner } = o;
  const { files } = at.dataset;
  if (files !== undefined) {
    const still = at.querySelector<HTMLElement>('[role="group"]')!;
    const take = collectionTakings(() => ({ slug, updatedAt: Number(files) }), say);
    const drawn = alive(owner, () => (
      <FormatStrip
        size="md"
        variant="paper"
        copy={COLLECTION_FORMATS.copy}
        download={COLLECTION_FORMATS.download}
        link={COLLECTION_FORMATS.link}
        swatches={SWATCH_CHIPS}
        onCopy={take.copy}
        onDownload={take.download}
        onLink={take.link}
      />
    ));
    return standIn(still, drawn);
  }
  /* the selection's press stands among them as it stood, whoever drew it */
  const press = '[data-selected="end"]';
  const place = document.createComment("");
  const selection = at.querySelector(press)!;
  selection.replaceWith(place);
  const drawn = alive(owner, () => {
    // what Add all takes: each palette in the look its card shows, as the page's own components hand it
    const palettes = createMemo(() =>
      picturesIn(host).flatMap(picture => {
        const own = ownOf(picture);
        return own
          ? { ...shownIn(own, view()), effect: cardPlays(view(), own.seed, keptEffect(own)) }
          : [];
      })
    );
    return (
      <Actions
        slug={slug}
        doc={{ slug, visibility: "public", items: palettes() }}
        palettes={palettes()}
        owned={false}
        canDelete={false}
        copy={null}
        provisional={false}
        selection={selection}
        say={say}
        onDoc={none}
        onCopy={none}
        onMoved={none}
        onDeleted={none}
        onTurning={none}
      />
    );
  });
  const { element, end } = standIn(at, drawn);
  return {
    element,
    end: () => {
      place.replaceWith(element.querySelector(press)!);
      end();
    }
  };
}
