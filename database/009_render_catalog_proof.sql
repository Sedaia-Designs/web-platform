-- The single production proof record from
-- New Render Format/images/creations/2026/sherese-camping-with-friends/metadata.csv.
INSERT INTO project_renders
    (slug, display_name, publish_date, base_path, original_image,
     description, tags, upload_timestamp, content_hash)
VALUES
    ('sherese-camping-with-friends',
     'Cherese Camping with Friends',
     DATE '2026-10-06',
     '/2026/sherese-camping-with-friends/',
     'sherese-camping-with-friends-watermarked.png',
     'A render featuring my Friend''s OC sitting their her friends around a campfire in the Taiga',
     '["minecraft","camping","taiga"]'::jsonb,
     TIMESTAMPTZ '2026-10-06T18:08-05:00',
     '09a308e64730024018a106e5625a3bf3ba9b872a798fcd8e9671226e1b4824d4');
