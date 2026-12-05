-- CTG One: the head approves an issue, then Pháp chế publishes it as a separate step.
ALTER TABLE "law_bulletin" ADD COLUMN "approved_at" TIMESTAMP(3), ADD COLUMN "published_by_id" UUID;
