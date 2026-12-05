-- CTG One parity, third wave: the inherited June–October history of imported duties, events on projects and sites that
-- open event periods, personal certificates as licence evidence, duty basis picked from the law library, a per-duty
-- escalation seat and reminder template, the register of issued compliance reports, and versions of impact assessments.
ALTER TABLE "compliance_task"
  ADD COLUMN "inherited" JSONB NOT NULL DEFAULT '{}',
  ADD COLUMN "object_kind" TEXT,
  ADD COLUMN "trigger_events" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
  ADD COLUMN "basis_refs" JSONB NOT NULL DEFAULT '[]',
  ADD COLUMN "escalation_seat" TEXT,
  ADD COLUMN "reminder_subject" TEXT NOT NULL DEFAULT '',
  ADD COLUMN "reminder_body" TEXT NOT NULL DEFAULT '';

ALTER TABLE "compliance_period"
  ADD COLUMN "object_id" UUID,
  ADD COLUMN "event_id" UUID,
  ADD COLUMN "inherited" BOOLEAN NOT NULL DEFAULT false;

CREATE TABLE "compliance_event" (
  "id" UUID NOT NULL, "code" TEXT NOT NULL, "kind" TEXT NOT NULL, "object_id" UUID, "entity_code" TEXT, "occurred_on" DATE NOT NULL,
  "description" TEXT NOT NULL, "periods" INTEGER NOT NULL DEFAULT 0, "created_by_id" UUID NOT NULL, "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "compliance_event_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "compliance_event_code_key" ON "compliance_event"("code");
CREATE INDEX "compliance_event_object_id_idx" ON "compliance_event"("object_id");

ALTER TABLE "legal_condition_evidence" ADD COLUMN "certificate_id" UUID;
ALTER TABLE "legal_condition_evidence" ADD CONSTRAINT "legal_condition_evidence_certificate_id_fkey" FOREIGN KEY ("certificate_id") REFERENCES "personal_certificate"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

CREATE TABLE "compliance_report" (
  "id" UUID NOT NULL, "code" TEXT NOT NULL, "period_from" DATE NOT NULL, "period_to" DATE NOT NULL, "summary" JSONB NOT NULL,
  "note" TEXT NOT NULL DEFAULT '', "issued_by_id" UUID NOT NULL, "issued_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "compliance_report_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "compliance_report_code_key" ON "compliance_report"("code");

ALTER TABLE "legal_impact"
  ADD COLUMN "version_no" INTEGER NOT NULL DEFAULT 1,
  ADD COLUMN "history" JSONB NOT NULL DEFAULT '[]';
