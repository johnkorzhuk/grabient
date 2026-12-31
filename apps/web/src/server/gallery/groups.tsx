import { DEFAULT_LOCALE, isLocale, localHref, msg } from "@grabient/i18n";
import type { Env } from "@grabient/server/env.ts";
import { CollectionGroup } from "@grabient/ui/CollectionGroup.tsx";
import { Fit } from "@grabient/ui/Fit.tsx";
import { PaletteCard } from "@grabient/ui/PaletteCard.tsx";
import { StillContext } from "@grabient/ui/still.ts";
import { getRequestEvent, renderToString } from "@solidjs/web";
import { For, NoHydration, Show } from "solid-js";
import { collectionHref, type PaletteOrder } from "../../features/collections/address.ts";
import { ownerLabel } from "../../features/collections/drawing.ts";
import { groupsList } from "../../features/collections/params.ts";
import type { CollectionSummary } from "../../features/collections/types.ts";
import { homePage } from "../../features/gallery/address.ts";
import { minuteOf, nameOf, paletteHref, relativeAge } from "../../features/gallery/drawing.ts";
import { cardWords } from "../../features/gallery/words.ts";
import { drawnIn, inView, type ListView, readListView } from "../../features/list/appearance.ts";
import { FRESH, NO_STORE, PAGE } from "../../lib/cache.ts";
import { type Drawn, hexesOf, sayOwn } from "../../lib/palette.ts";
import { relTo, relToPalette } from "../../lib/rel.ts";
import { json } from "../../lib/responses.ts";
import { listWords } from "../../lib/words.ts";
import { readyLocale } from "../languages.ts";
import { askedLocale } from "../mcp/admin/translations.ts";
import { homeCollections, listedCollections } from "./home.ts";

/* A page's collections as their groups' markup, for the home and the collections' lists as a reader goes on down them:
   their own documents draw the first few and name the rest, and the browser, which draws no page, asks for the rest as
   it nears them. A group is drawn as its page draws it, with nothing in it to hydrate. */

function Card(props: {
  own: Drawn;
  view: ListView;
  words: { title?: string; description?: string };
  likes: number;
  age: string;
  collection: string;
  searched: boolean;
}) {
  const shown = drawnIn(props.own, props.view);
  const { title, called, description } = cardWords(shown, props.words);
  const href = paletteHref(shown, props.view.size);
  return (
    <PaletteCard
      seed={shown.seed}
      own={sayOwn(props.own)}
      name={props.words.title ?? nameOf(shown)}
      stops={hexesOf(shown)}
      style={shown.style}
      angle={shown.angle}
      href={href}
      rel={relToPalette()}
      age={props.age}
      title={title}
      called={called}
      description={description}
      likes={props.likes}
      fit={
        <Show when={props.searched}>
          <Fit collection={props.collection} />
        </Show>
      }
    />
  );
}

function Group(props: {
  group: CollectionSummary;
  view: ListView;
  now: number;
  searched: boolean;
  /** the order its collection opens in from here */
  order: PaletteOrder;
}) {
  const { group, view } = props;
  const href = localHref(inView(collectionHref(group.slug, props.order), view));
  return (
    <div data-group={group.slug}>
      <CollectionGroup
        title={group.title}
        href={href}
        rel={relTo(href)}
        description={group.description}
        owner={ownerLabel(group.owner)}
        age={relativeAge(group.updatedAt, props.now)}
        count={group.itemCount}
        palettes={group.preview}
        card={preview => (
          <Card
            own={preview()}
            view={view}
            words={{ title: preview().title, description: preview().description }}
            likes={preview().likes ?? 0}
            age={relativeAge(preview().createdAt ?? group.updatedAt, props.now)}
            collection={group.title}
            searched={props.searched}
          />
        )}
      />
    </div>
  );
}

/** A screen or two of groups on any screen: what one ask answers. */
const AT_ONCE = 6;
/** GET /api/groups: six of a page's collections (searched for `q`) from the `from`th of its `page` on, in the view and
    the language (`lang`) the page names: the home's, or a list's where `sort` names its order, with Rising's `frame` and
    the list's `limit`. Its first element says where the next six start, where there are more. */
export async function groupsResponse(request: Request, env: Env): Promise<Response> {
  const { searchParams } = new URL(request.url);
  const asked = searchParams.get("q") ?? "";
  const words = listWords(asked);
  if (asked.trim() && !words) return json({ error: msg("Invalid search query.") }, { status: 400 });
  const lang = searchParams.get("lang");
  if (isLocale(lang) && lang !== DEFAULT_LOCALE) {
    await readyLocale(env, lang);
    const event = getRequestEvent();
    if (event) event.locals.locale = lang;
  }
  const view = readListView(Object.fromEntries(searchParams));
  const from = Math.max(0, Number.parseInt(searchParams.get("from") ?? "0", 10) || 0);
  const language = askedLocale(new URL(request.url));
  const list = groupsList(searchParams);
  const page = list
    ? await listedCollections(env, request, list, language)
    : await homeCollections(env, request, words, homePage(searchParams), language);
  const now = minuteOf(page.fetchedAt);
  const next =
    from + AT_ONCE < page.items.length
      ? `${page.page} ${from + AT_ONCE}`
      : page.page < page.totalPages
        ? `${page.page + 1} 0`
        : "";
  const drawn = renderToString(() => (
    <NoHydration>
      <StillContext value={true}>
        <For each={page.items.slice(from, from + AT_ONCE)}>
          {group => (
            <Group
              group={group}
              view={view}
              now={now}
              searched={!!words}
              order={list?.sort === "rising" ? "rising" : "popular"}
            />
          )}
        </For>
      </StillContext>
    </NoHydration>
  ));
  return new Response(`<i data-next="${next}"></i>${drawn}`, {
    headers: {
      "Content-Type": "text/html; charset=utf-8",
      "X-Robots-Tag": "noindex",
      // kept as long as the page they go on is (routes/collections, gallery/load.ts)
      ...(page.unkept ? NO_STORE : list?.sort === "rising" ? FRESH : PAGE)
    }
  });
}
