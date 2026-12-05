-- CTG One SCR-P04-04: licence code and type, validity start, conditions on the licence, verification, and the
-- maintenance conditions with their evidence.
ALTER TABLE "legal_record"
  ADD COLUMN "code" TEXT,
  ADD COLUMN "licence_type" TEXT,
  ADD COLUMN "valid_from" DATE,
  ADD COLUMN "conditions_text" TEXT NOT NULL DEFAULT '',
  ADD COLUMN "revoked_on" DATE,
  ADD COLUMN "verified_at" TIMESTAMP(3),
  ADD COLUMN "verified_by_id" UUID;
UPDATE "legal_record" t SET "code" = x.code FROM (
  SELECT id, 'GP-' || to_char(created_at, 'YYYY') || '-' || lpad(row_number() OVER (PARTITION BY to_char(created_at, 'YYYY') ORDER BY created_at, id)::text, 4, '0') AS code FROM "legal_record"
) x WHERE t.id = x.id;
CREATE UNIQUE INDEX "legal_record_code_key" ON "legal_record"("code");
UPDATE "legal_record" SET "licence_type" = CASE kind WHEN 'REGISTRATION' THEN 'ERC' WHEN 'CERTIFICATE' THEN 'CAPABILITY' WHEN 'LICENSE' THEN 'OTHER' ELSE NULL END;
-- What is on file was entered from the originals; a revoked one keeps no date, so the last change stands in.
UPDATE "legal_record" SET "verified_at" = "created_at", "revoked_on" = CASE WHEN revoked THEN updated_at::date END;

CREATE TABLE "legal_condition" (
  "id" UUID NOT NULL,
  "record_id" UUID NOT NULL,
  "title" TEXT NOT NULL,
  "kind" TEXT NOT NULL DEFAULT 'MANDATORY',
  "evidence_required" TEXT NOT NULL,
  "basis" TEXT NOT NULL DEFAULT '',
  "status" TEXT NOT NULL DEFAULT 'UNASSESSED',
  "next_review_on" DATE,
  "note" TEXT NOT NULL DEFAULT '',
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "legal_condition_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "legal_condition_record_id_idx" ON "legal_condition"("record_id");
ALTER TABLE "legal_condition" ADD CONSTRAINT "legal_condition_record_id_fkey" FOREIGN KEY ("record_id") REFERENCES "legal_record"("id") ON DELETE CASCADE ON UPDATE CASCADE;

CREATE TABLE "legal_condition_evidence" (
  "id" UUID NOT NULL,
  "condition_id" UUID NOT NULL,
  "description" TEXT NOT NULL,
  "valid_to" DATE,
  "result" TEXT NOT NULL DEFAULT 'UNCHECKED',
  "checked_by_id" UUID,
  "checked_at" TIMESTAMP(3),
  "created_by_id" UUID NOT NULL,
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "legal_condition_evidence_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "legal_condition_evidence_condition_id_idx" ON "legal_condition_evidence"("condition_id");
ALTER TABLE "legal_condition_evidence" ADD CONSTRAINT "legal_condition_evidence_condition_id_fkey" FOREIGN KEY ("condition_id") REFERENCES "legal_condition"("id") ON DELETE CASCADE ON UPDATE CASCADE;
