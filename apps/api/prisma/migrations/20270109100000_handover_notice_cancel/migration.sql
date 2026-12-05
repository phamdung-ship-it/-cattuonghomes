ALTER TABLE "sale_handover_notice" ADD COLUMN "cancelled_at" TIMESTAMP(3);
ALTER TABLE "sale_handover_notice" ADD COLUMN "cancel_reason" TEXT NOT NULL DEFAULT '';
