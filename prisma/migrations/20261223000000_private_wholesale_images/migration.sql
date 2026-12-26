-- Preserve file contents, reference order and shared public media. Run with
-- writers stopped after reviewing the inventory and backing up DB + volume.
BEGIN;
CREATE TEMP TABLE wholesale_legacy ON COMMIT DROP AS
WITH candidates(path) AS (
    SELECT unnest(attachment_urls) FROM quotation_requests
    UNION SELECT unnest(sample_images) FROM bids
), public_refs(path) AS (
    SELECT avatar_url FROM users
    UNION ALL SELECT cover_image_url FROM artisan_profiles
    UNION ALL SELECT unnest(gallery_images) FROM artisan_profiles
    UNION ALL SELECT certificate_image_url FROM artisan_certificates
    UNION ALL SELECT thumbnail_url FROM categories
    UNION ALL SELECT unnest(media_urls) FROM products
    UNION ALL SELECT unnest(media_urls) FROM reviews
    UNION ALL SELECT thumbnail_url FROM community_news
    UNION ALL SELECT (regexp_matches(content, '/uploads/[a-f0-9-]{36}\.webp', 'g'))[1] FROM community_news
)
SELECT path, substr(path, 10) AS filename
FROM candidates c
WHERE path ~ '^/uploads/[a-f0-9]{8}(-[a-f0-9]{4}){3}-[a-f0-9]{12}\.webp$'
  AND NOT EXISTS (
      SELECT FROM public_refs p
      WHERE substring(p.path FROM '(/uploads/[a-f0-9-]{36}\.webp)(?:[?#]|$)') = c.path
  )
  AND NOT EXISTS (SELECT FROM private_legacy_images i WHERE i.filename = substr(c.path, 10));

INSERT INTO private_legacy_images(filename) SELECT filename FROM wholesale_legacy;
UPDATE quotation_requests SET attachment_urls = ARRAY(
    SELECT COALESCE('/api/media/wholesale/legacy/' || w.filename, u.path)
    FROM unnest(attachment_urls) WITH ORDINALITY u(path, pos)
    LEFT JOIN wholesale_legacy w USING (path) ORDER BY pos
), revision = revision + 1
WHERE attachment_urls && ARRAY(SELECT path FROM wholesale_legacy);
UPDATE bids SET sample_images = ARRAY(
    SELECT COALESCE('/api/media/wholesale/legacy/' || w.filename, u.path)
    FROM unnest(sample_images) WITH ORDINALITY u(path, pos)
    LEFT JOIN wholesale_legacy w USING (path) ORDER BY pos
), revision = revision + 1
WHERE sample_images && ARRAY(SELECT path FROM wholesale_legacy);
COMMIT;
