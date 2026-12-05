-- CTG One: Jessica's first reading per checklist component, and corrective actions with a re-check after «Không đạt».
ALTER TABLE "compliance_period" ADD COLUMN "ai_notes" JSONB NOT NULL DEFAULT '{}';
CREATE TABLE "compliance_correction" (
  "id" UUID NOT NULL, "period_id" UUID NOT NULL, "action" TEXT NOT NULL, "due_on" DATE NOT NULL, "owner_seat" TEXT NOT NULL,
  "status" TEXT NOT NULL DEFAULT 'OPEN', "report" TEXT NOT NULL DEFAULT '', "reported_at" TIMESTAMP(3), "reported_by_id" UUID,
  "recheck_note" TEXT NOT NULL DEFAULT '', "rechecked_at" TIMESTAMP(3), "rechecked_by_id" UUID,
  "created_by_id" UUID NOT NULL, "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "compliance_correction_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "compliance_correction_period_id_idx" ON "compliance_correction"("period_id");
ALTER TABLE "compliance_correction" ADD CONSTRAINT "compliance_correction_period_id_fkey" FOREIGN KEY ("period_id") REFERENCES "compliance_period"("id") ON DELETE CASCADE ON UPDATE CASCADE;
