ALTER TABLE "department" ADD COLUMN "in_block" BOOLEAN NOT NULL DEFAULT true;
UPDATE "department" SET "in_block" = false WHERE "code" = 'BKD';
