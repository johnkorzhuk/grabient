-- What pages show that only the stored rows decide, worked out once each ten minutes by a schedule (apps/web/src/server/drawn/)
-- instead of on every page that draws it. Each row says what it was made from, so a page takes only one that is still
-- true and works out the rest itself: an empty table changes nothing a page shows, and dropping one loses nothing.
-- Additive.

-- A palette's name by its colors in a view (its style, with its steps where it draws bands), as text any language says
-- it from (packages/engine/src/naming.ts); '' for a seed that is no palette's. A look a save kept moves neither, so a
-- palette that plays an effect is named from here too, the effect's words said after it. `rule` is the naming rule's
-- number.
CREATE TABLE IF NOT EXISTS k_names (
  seed TEXT NOT NULL,
  view TEXT NOT NULL,
  rule INTEGER NOT NULL,
  name TEXT NOT NULL,
  PRIMARY KEY (seed, view)
);

-- Whether a palette's colors bear its written title (1) and its description (2) out, summed; `of` is the text's
-- updated_at.
CREATE TABLE IF NOT EXISTS k_title_checks (
  seed TEXT PRIMARY KEY,
  of INTEGER NOT NULL,
  rule INTEGER NOT NULL,
  holds INTEGER NOT NULL
);

-- A public collection as pages draw it: its first palettes in each order with their names and each look as its row keeps
-- it, the colors they share and the colors of its tags, as JSON. `of` is the collection's updated_at, which every write
-- to it moves, and `likes` its likes_sum, which every like of its palettes does; the scores and the search move the
-- rest, which the job reads again and writes where `mark`, its fingerprint, moved. `rule` is what it was made by
-- (STRIP_RULE).
CREATE TABLE IF NOT EXISTS k_collection_strips (
  collection_id TEXT PRIMARY KEY REFERENCES k_collections(id) ON DELETE CASCADE,
  of INTEGER NOT NULL,
  likes INTEGER NOT NULL,
  rule TEXT NOT NULL,
  mark TEXT NOT NULL,
  popular TEXT NOT NULL,
  rising TEXT NOT NULL,
  colors TEXT NOT NULL,
  tags TEXT NOT NULL
);
