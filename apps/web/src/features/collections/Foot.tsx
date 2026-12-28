import { localHref, rich, t } from "@grabient/i18n";
import { FormatStrip, SWATCH_CHIPS } from "@grabient/ui/FormatStrip.tsx";
import { Rule } from "@grabient/ui/Rule.tsx";
import { Text } from "@grabient/ui/Text.tsx";
import { Show } from "solid-js";
import { collectionSheet, SHEET_PALETTES, SHEET_SIZE } from "../../lib/page-meta.ts";
import type { ListView } from "../list/appearance.ts";
import { Colors } from "./Colors.tsx";
import page from "./collections.module.css";
import styles from "./colors.module.css";
import { COLLECTION_FORMATS, collectionTakings } from "./take.ts";
import type { CollectionDocument, CollectionItem } from "./types.ts";

/* What stands under a public collection's cards, set apart by the rule: the collection to take away whole, and its colors
   to copy, code by code. The colors take the room, and the export stands beside them in a column that stays in view while
   they are read, as the export screen's does; on a page with no room for both it comes before them, since it is one
   screen and they are many. */

/** The collection as files: its sheet, the picture image searches show, the strip that copies, saves or links each
    file it is written as, and where an app that writes code or answers reads it. */
function Export(props: {
  doc: CollectionDocument;
  say: (message: string, error?: boolean) => void;
}) {
  const files = collectionTakings(
    () => ({ slug: props.doc.slug, updatedAt: props.doc.updatedAt }),
    (message, error) => props.say(message, error)
  );
  const link = (href: string) => (words: unknown) => (
    <a class={page.inline} href={href}>
      {words as string}
    </a>
  );
  return (
    <section class={styles.export} aria-labelledby="collection-export">
      <div class={styles.head}>
        <Text variant="h2" as="h2" id="collection-export">
          {t("Export")}
        </Text>
      </div>
      <figure class={styles.sheet}>
        <img
          src={collectionSheet(props.doc.slug, props.doc.updatedAt)}
          alt={t("{title}: a collection of color palettes", { title: props.doc.title })}
          width={SHEET_SIZE.width}
          height={SHEET_SIZE.height}
          loading="lazy"
          decoding="async"
        />
        {/* the picture has room for eight: which ones it holds of a larger collection, and why those */}
        <Show when={props.doc.items.length > SHEET_PALETTES}>
          <figcaption>
            <Text variant="small">
              {t(
                "{shown} of its {count, plural, one {# palette} other {# palettes}}, chosen to show all its colors.",
                { shown: SHEET_PALETTES, count: props.doc.items.length }
              )}
            </Text>
          </figcaption>
        </Show>
      </figure>
      <div class={styles.taking}>
        <FormatStrip
          size="md"
          variant="paper"
          copy={COLLECTION_FORMATS.copy}
          download={COLLECTION_FORMATS.download}
          link={COLLECTION_FORMATS.link}
          swatches={SWATCH_CHIPS}
          onCopy={files.copy}
          onDownload={files.download}
          onLink={files.link}
        />
        <Text variant="small">
          {rich(
            "For an AI app: <md>this page as Markdown</md>, the <guide>guide for agents</guide> and the <mcp>MCP server</mcp>.",
            {
              md: link(`/${props.doc.slug}.md`),
              guide: link("/llms.txt"),
              mcp: link(localHref("/mcp-server"))
            }
          )}
        </Text>
      </div>
    </section>
  );
}

export function Foot(props: {
  /** the collection as the page shows it */
  doc: CollectionDocument;
  /** its palettes in the page's order */
  items: readonly CollectionItem[];
  /** the collection as its public read brought it, with what the account's copy of it does not hold: the titles written
      for its palettes, and the one color it is of */
  read?: CollectionDocument | null;
  view: ListView;
  /** the page's line */
  say: (message: string, error?: boolean) => void;
}) {
  return (
    <div class={styles.apart}>
      <Rule />
      <div class={styles.foot}>
        <Export doc={props.doc} say={props.say} />
        <Colors slug={props.doc.slug} items={props.items} read={props.read} view={props.view} />
      </div>
    </div>
  );
}
