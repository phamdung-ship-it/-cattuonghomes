-- CTG One SCR-P06-02: impact assessments of a changed law and the records they touch.
CREATE TABLE "legal_impact" (
  "id" UUID NOT NULL,
  "code" TEXT NOT NULL,
  "title" TEXT NOT NULL,
  "law_id" UUID,
  "source" TEXT NOT NULL,
  "change_summary" TEXT NOT NULL,
  "effective_on" DATE,
  "recommendations" TEXT NOT NULL DEFAULT '',
  "status" TEXT NOT NULL DEFAULT 'DRAFT',
  "return_note" TEXT NOT NULL DEFAULT '',
  "created_by_id" UUID NOT NULL,
  "confirmed_by_id" UUID,
  "confirmed_at" TIMESTAMP(3),
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "legal_impact_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "legal_impact_code_key" ON "legal_impact"("code");
CREATE INDEX "legal_impact_law_id_idx" ON "legal_impact"("law_id");

CREATE TABLE "legal_impact_item" (
  "id" UUID NOT NULL,
  "impact_id" UUID NOT NULL,
  "kind" TEXT NOT NULL,
  "ref_id" UUID NOT NULL,
  "label" TEXT NOT NULL,
  "reason" TEXT NOT NULL,
  "priority" TEXT NOT NULL DEFAULT 'MEDIUM',
  "action" TEXT NOT NULL DEFAULT '',
  "status" TEXT NOT NULL DEFAULT 'PROPOSED',
  "confirmed_by_id" UUID,
  CONSTRAINT "legal_impact_item_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "legal_impact_item_impact_id_kind_ref_id_key" ON "legal_impact_item"("impact_id", "kind", "ref_id");
ALTER TABLE "legal_impact_item" ADD CONSTRAINT "legal_impact_item_impact_id_fkey" FOREIGN KEY ("impact_id") REFERENCES "legal_impact"("id") ON DELETE CASCADE ON UPDATE CASCADE;
