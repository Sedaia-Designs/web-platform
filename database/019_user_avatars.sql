-- Profile pictures: each account may have one image on the asset CDN.

-- The R2 key of the account's avatar in the asset bucket, served on the asset CDN. Empty for an
-- account without one. Always `avatars/<the account's id>/<name>.<ext>`: the folder ties the file
-- to its account, and each upload takes a new name, so a replaced image never needs a cache purge.
ALTER TABLE admin.users
    ADD COLUMN avatar_key text,
    ADD CONSTRAINT users_avatar_key_format
        CHECK (avatar_key ~ ('^avatars/' || id::text || '/[a-z0-9_-]{1,64}\.(avif|png|jpg|webp)$'));
