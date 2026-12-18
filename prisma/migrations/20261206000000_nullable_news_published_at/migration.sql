-- Allow community_news.published_at to be NULL for unpublished drafts while keeping DEFAULT CURRENT_TIMESTAMP when omitted.
ALTER TABLE "community_news" ALTER COLUMN "published_at" DROP NOT NULL;
