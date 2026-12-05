ALTER TABLE "project_account" ALTER COLUMN "project_code" DROP NOT NULL;
ALTER TABLE "project_account" ADD COLUMN "entity_code" TEXT;
-- Accounts loaded before this carry the owner as «CODE – name» from the template's pick list.
UPDATE "project_account" a SET "entity_code" = e."code" FROM "legal_entity" e WHERE a."entity_code" IS NULL AND split_part(a."owner", ' – ', 1) = e."code";
