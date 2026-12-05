ALTER TABLE "sale_ticket" ADD COLUMN "priority" TEXT NOT NULL DEFAULT 'NORMAL',
ADD COLUMN "received_at" TIMESTAMP(3);
UPDATE "sale_ticket" SET "priority" = 'URGENT' WHERE "urgent";
