-- One of the site's own collections that only an admin sees, at a one-word address as every one of the site's.
INSERT INTO k_collections (id, slug, owner_kind, owner_id, title, description, tags, visibility, item_count, search_text, created_at, updated_at)
VALUES ('e2eunlistedgradients', 'unlisted-gradients', 'agent', 'grabient', 'Unlisted gradients', 'Three palettes no reader sees.', '["blue"]', 'private', 3, 'unlisted gradients', 1788900937256, 1788900937256)
ON CONFLICT DO NOTHING;
INSERT INTO k_collection_items (collection_id, position, seed, style, steps, angle)
VALUES
  ('e2eunlistedgradients', 0, 'kS7CQ31Do6asvY-', 'linearGradient', 7, 90),
  ('e2eunlistedgradients', 1, 'kSEiS3qzo6dQvY-', 'linearGradient', 7, 90),
  ('e2eunlistedgradients', 2, 'kWTATrcQ7MeMxv1MwbbLKq84', 'linearGradient', 7, 90)
ON CONFLICT DO NOTHING;
