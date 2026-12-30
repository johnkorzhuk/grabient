import { localHref, t } from "@grabient/i18n";
import { type Tag, Tags } from "@grabient/ui/Tags.tsx";
import type { QueryClient } from "@tanstack/solid-query";
import { createSignal, type Owner, runWithOwner } from "solid-js";
import { marked } from "../../app/connection.ts";
import { relTo } from "../../lib/page-meta.ts";
import { paletteId } from "../../lib/words.ts";
import { tagsQuery } from "../collections/queries.ts";
import { type FieldRead, fitted, inTurn, readField, typedWords } from "../gallery/field.ts";
import { inView, type ListView } from "../list/appearance.ts";
import type { SearchPage } from "../search/bodies.ts";
import { countSearch } from "../search/count.ts";
import { suggestionsQuery } from "../search/queries.ts";
import { alive, standIn } from "./alive.ts";

export { arrivedWhole } from "../gallery/field.ts";

/* What a still page's search needs once a reader reaches it: what the field's text is, and the row of searches under it
   by its own component, which stands in the place of the server's row with the same tags until the field holds words,
   then with the searches that answer them. */

const PAUSE = 150;
const TYPED = 12;

/** What the field holds, read as Enter reads it, the search counted where Enter made it. */
export async function readTyped(text: string, page: SearchPage | null): Promise<FieldRead> {
  const read = await fitted(readField(text));
  if (page && "words" in read && !paletteId(read.words)) countSearch(read.words, page);
  return read;
}

/** The collection whose title was typed out, which a search of the lists opens. */
export async function titled(client: QueryClient, words: string): Promise<string | null> {
  if (paletteId(words)) return null;
  const hits = await client.fetchQuery(tagsQuery(words)).catch(() => null);
  return hits?.find(hit => hit.title.toLowerCase() === words.toLowerCase())?.slug ?? null;
}

export interface StillTags {
  element: HTMLElement;
  /** the words the field holds now: their searches take the row once typing pauses */
  answer: (text: string) => void;
  end: () => void;
}

/** The row under the field, alive, in the place of the one the server drew. */
export function drawTags(o: {
  row: HTMLElement;
  page: SearchPage;
  to: (words: string) => string;
  /** the address a collection opens at from this list */
  open: (slug: string) => string;
  view: () => ListView;
  client: QueryClient;
  owner: Owner;
}): StillTags {
  const lead = o.row.querySelector("[data-lead-word]")?.textContent ?? "";
  const still: Tag[] = [...o.row.querySelectorAll<HTMLElement>("[data-colors]")].map(tag => {
    const link = tag.querySelector("a")!;
    return {
      label: link.textContent,
      href: link.getAttribute("href")!,
      rel: link.getAttribute("rel") ?? undefined,
      colors: tag.dataset.colors ? tag.dataset.colors.split(" ") : undefined
    };
  });
  const scrolled = o.row.querySelector<HTMLElement>('[role="toolbar"]')?.scrollLeft ?? 0;
  const [shown, setShown] = runWithOwner(o.owner, () =>
    createSignal<{ tags: Tag[]; typed: boolean }>({ tags: still, typed: false })
  );
  let pause: ReturnType<typeof setTimeout> | undefined;
  let asked = "";
  const ask = async (words: string) => {
    asked = words;
    if (!words) return setShown({ tags: still, typed: false });
    const lists = o.page === "collections";
    const home = o.page === "home";
    const [searches, collections] = await Promise.all([
      lists
        ? []
        : o.client
            .fetchQuery(suggestionsQuery(words, { limit: home ? TYPED / 2 : TYPED }))
            .catch(() => null),
      lists || home ? o.client.fetchQuery(tagsQuery(words)).catch(() => null) : null
    ]);
    if (asked !== words || !(lists ? collections : searches)) return;
    const found = (searches ?? []).map(tag => ({
      label: tag.label,
      colors: tag.colors,
      href: tag.query ? o.to(tag.query) : localHref(inView(tag.href, o.view()))
    }));
    const titled = (collections ?? []).slice(0, home ? TYPED / 2 : TYPED).map(hit => ({
      label: hit.title,
      colors: hit.colors,
      href: localHref(inView(lists ? o.open(hit.slug) : hit.href, o.view()))
    }));
    setShown({
      tags: (home ? inTurn(found, titled) : [...found, ...titled]).map(tag => ({
        ...tag,
        rel: relTo(tag.href)
      })),
      typed: true
    });
  };
  const leading = () => (shown().typed || !lead ? undefined : t("Popular"));
  const { element, end } = standIn(
    o.row,
    alive(o.owner, () => <Tags lead={leading()} tags={marked(shown().tags)} />)
  );
  element.querySelector<HTMLElement>('[role="toolbar"]')!.scrollLeft = scrolled;
  return {
    element,
    answer: text => {
      clearTimeout(pause);
      pause = setTimeout(() => void ask(typedWords(text)), PAUSE);
    },
    end: () => {
      clearTimeout(pause);
      end();
    }
  };
}
