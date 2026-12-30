-- A written title's check (0066) stands for the words it was made from, and knows them by their updated_at. Words changed
-- by hand with updated_at left as it was would keep the old check for good, and a title its palette's colors contradict
-- would show. Any change of the words takes their check away: a page works it out itself until the next run makes it anew.
CREATE TRIGGER IF NOT EXISTS k_palette_texts_words AFTER UPDATE OF title, embed ON k_palette_texts
WHEN NEW.title <> OLD.title OR NEW.embed <> OLD.embed BEGIN
  DELETE FROM k_title_checks WHERE seed = NEW.seed;
END;
