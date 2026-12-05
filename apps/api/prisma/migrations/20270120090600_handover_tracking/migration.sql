ALTER TABLE "sale_handover" ADD COLUMN "ticks" TEXT[] DEFAULT ARRAY[]::TEXT[], ADD COLUMN "handed_by_id" UUID, ADD COLUMN "operator_id" UUID, ADD COLUMN "postpone_reason" TEXT NOT NULL DEFAULT '';
