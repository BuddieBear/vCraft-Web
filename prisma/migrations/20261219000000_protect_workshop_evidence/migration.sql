-- Legacy workshop logs stored their photos under /uploads, before all batches
-- used authenticated media. Block direct access even for old, unassigned lots.
INSERT INTO private_legacy_images (filename)
SELECT DISTINCT substring(image FROM '^/uploads/([a-f0-9-]{36}\.webp)$')
FROM batch_logs
CROSS JOIN LATERAL unnest(evidence_image_urls) AS urls(image)
WHERE image ~ '^/uploads/[a-f0-9-]{36}\.webp$'
ON CONFLICT (filename) DO NOTHING;
