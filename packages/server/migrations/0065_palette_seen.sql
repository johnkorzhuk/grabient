-- Which palettes of a collection's page readers saw, and every count kept for good (apps/web/src/server/palette-use/seen.ts).
-- A page's own view (k_palette_use, action view) says the page was opened, never how far down it was read, so a palette
-- nobody scrolled to looked like one nobody wanted.

-- One row per day, collection and palette: the readers who had the palette on their screen for a second. Days older than
-- 90 go with the other days' uses.
CREATE TABLE IF NOT EXISTS k_palette_seen (
  day INTEGER NOT NULL,
  collection TEXT NOT NULL,
  seed TEXT NOT NULL,
  count INTEGER NOT NULL,
  PRIMARY KEY (day, collection, seed)
);

-- The counts summed for good, with no day: a palette by the collection it was used under ('' for none) and the kind of
-- page it was used on (`surface`, as k_palette_use has it), so what was taken on a collection's own page stays apart from
-- what was taken of it on the home page or in the editor. The row with no seed is the collection's page itself, whose
-- `seen` is its views. A collection's totals are its rows summed, and a palette's are its rows summed. `seen` of a palette
-- counts from this migration on while the rest counts from 17 Oct 2026, so a rate is read from the days both have
-- (record.ts collectionPalettes), never from here.
CREATE TABLE IF NOT EXISTS k_palette_totals (
  collection TEXT NOT NULL,
  seed TEXT NOT NULL,
  surface TEXT NOT NULL,
  seen INTEGER NOT NULL DEFAULT 0,
  opens INTEGER NOT NULL DEFAULT 0,
  copies INTEGER NOT NULL DEFAULT 0,
  downloads INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (collection, seed, surface)
);
CREATE INDEX IF NOT EXISTS k_palette_totals_seed_idx ON k_palette_totals(seed);

INSERT OR IGNORE INTO k_palette_totals (collection, seed, surface, seen, opens, copies, downloads)
SELECT collection, seed, surface, SUM(CASE action WHEN 'view' THEN count ELSE 0 END),
  SUM(CASE action WHEN 'open' THEN count ELSE 0 END), SUM(CASE action WHEN 'copy' THEN count ELSE 0 END),
  SUM(CASE action WHEN 'download' THEN count ELSE 0 END)
FROM k_palette_use GROUP BY collection, seed, surface;

-- The totals follow every count written, whoever writes it. A day deleted takes nothing from them.
CREATE TRIGGER IF NOT EXISTS k_palette_use_total_new AFTER INSERT ON k_palette_use BEGIN
  INSERT INTO k_palette_totals (collection, seed, surface, seen, opens, copies, downloads)
  VALUES (NEW.collection, NEW.seed, NEW.surface, (NEW.action = 'view') * NEW.count, (NEW.action = 'open') * NEW.count,
    (NEW.action = 'copy') * NEW.count, (NEW.action = 'download') * NEW.count)
  ON CONFLICT (collection, seed, surface) DO UPDATE SET seen = seen + excluded.seen, opens = opens + excluded.opens,
    copies = copies + excluded.copies, downloads = downloads + excluded.downloads;
END;
CREATE TRIGGER IF NOT EXISTS k_palette_use_total_more AFTER UPDATE OF count ON k_palette_use BEGIN
  UPDATE k_palette_totals SET seen = seen + (NEW.action = 'view') * (NEW.count - OLD.count),
    opens = opens + (NEW.action = 'open') * (NEW.count - OLD.count),
    copies = copies + (NEW.action = 'copy') * (NEW.count - OLD.count),
    downloads = downloads + (NEW.action = 'download') * (NEW.count - OLD.count)
  WHERE collection = NEW.collection AND seed = NEW.seed AND surface = NEW.surface;
END;
CREATE TRIGGER IF NOT EXISTS k_palette_seen_total_new AFTER INSERT ON k_palette_seen BEGIN
  INSERT INTO k_palette_totals (collection, seed, surface, seen)
  VALUES (NEW.collection, NEW.seed, 'collection', NEW.count)
  ON CONFLICT (collection, seed, surface) DO UPDATE SET seen = seen + excluded.seen;
END;
CREATE TRIGGER IF NOT EXISTS k_palette_seen_total_more AFTER UPDATE OF count ON k_palette_seen BEGIN
  UPDATE k_palette_totals SET seen = seen + NEW.count - OLD.count
  WHERE collection = NEW.collection AND seed = NEW.seed AND surface = 'collection';
END;
