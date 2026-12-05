-- CTG One SCR-P05-06/07 «Vụ việc»: the customer's kind, status, entity, agency, plan, possible loss with its basis and the
-- assessment sent for approval; events, evidence, parties, decisions and access of their own. The QT-PC-02 stage stays.
ALTER TABLE "legal_case"
  ADD COLUMN "matter_kind" TEXT NOT NULL DEFAULT 'DISPUTE',
  ADD COLUMN "matter_status" TEXT NOT NULL DEFAULT 'OPEN',
  ADD COLUMN "entity_code" TEXT,
  ADD COLUMN "agency" TEXT NOT NULL DEFAULT '',
  ADD COLUMN "handling_plan" TEXT NOT NULL DEFAULT '',
  ADD COLUMN "exposure_amount" DECIMAL(18,0),
  ADD COLUMN "exposure_basis" TEXT NOT NULL DEFAULT '',
  ADD COLUMN "assessment_status" TEXT NOT NULL DEFAULT 'DRAFT',
  ADD COLUMN "assessment_by_id" UUID,
  ADD COLUMN "assessment_at" TIMESTAMP(3);

UPDATE "legal_case" SET
  "matter_kind" = CASE WHEN kind = 'AUTHORITY' THEN 'COMPLAINT' ELSE 'DISPUTE' END,
  "matter_status" = CASE stage WHEN 'CLOSED' THEN 'CLOSED' WHEN 'RECEIVED' THEN 'OPEN' WHEN 'ASSESSED' THEN 'OPEN' ELSE 'IN_PROGRESS' END,
  "agency" = CASE WHEN kind = 'AUTHORITY' THEN counterparty ELSE '' END,
  "handling_plan" = plan_note,
  "exposure_amount" = value,
  "exposure_basis" = CASE WHEN value IS NOT NULL THEN 'Giá trị tranh chấp ghi khi tiếp nhận' ELSE '' END,
  "assessment_status" = CASE WHEN assessed_at IS NOT NULL THEN 'APPROVED' ELSE 'DRAFT' END,
  "assessment_at" = assessed_at;

CREATE TABLE "legal_case_event" (
  "id" UUID NOT NULL, "case_id" UUID NOT NULL, "kind" TEXT NOT NULL DEFAULT 'OTHER', "event_on" DATE NOT NULL, "description" TEXT NOT NULL,
  "deadline_on" DATE, "legal_deadline" BOOLEAN NOT NULL DEFAULT false, "done_at" TIMESTAMP(3), "created_by_id" UUID, "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "legal_case_event_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "legal_case_event_case_id_idx" ON "legal_case_event"("case_id");
CREATE INDEX "legal_case_event_deadline_on_idx" ON "legal_case_event"("deadline_on");
ALTER TABLE "legal_case_event" ADD CONSTRAINT "legal_case_event_case_id_fkey" FOREIGN KEY ("case_id") REFERENCES "legal_case"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- The journal and the procedural time limits become «Diễn biến & mốc»; the old rows stay where they were.
INSERT INTO "legal_case_event" ("id", "case_id", "event_on", "description", "created_by_id", "created_at")
SELECT gen_random_uuid(), c.id, (j->>'at')::timestamptz::date, j->>'text', NULLIF(j->>'by', '')::uuid, (j->>'at')::timestamptz
FROM "legal_case" c, jsonb_array_elements(c.journal) j;
INSERT INTO "legal_case_event" ("id", "case_id", "event_on", "description", "deadline_on", "legal_deadline", "done_at")
SELECT gen_random_uuid(), d.case_id, d.due_on, d.title || CASE WHEN d.note <> '' THEN ' — ' || d.note ELSE '' END, d.due_on, true, d.done_at
FROM "legal_case_deadline" d;

CREATE TABLE "legal_case_evidence" (
  "id" UUID NOT NULL, "case_id" UUID NOT NULL, "fact_supported" TEXT NOT NULL, "page_ref" TEXT NOT NULL DEFAULT '', "relevance" TEXT NOT NULL DEFAULT 'DIRECT',
  "deadline_on" DATE, "verified_by_id" UUID, "verified_at" TIMESTAMP(3), "created_by_id" UUID NOT NULL, "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "legal_case_evidence_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "legal_case_evidence_case_id_idx" ON "legal_case_evidence"("case_id");
ALTER TABLE "legal_case_evidence" ADD CONSTRAINT "legal_case_evidence_case_id_fkey" FOREIGN KEY ("case_id") REFERENCES "legal_case"("id") ON DELETE CASCADE ON UPDATE CASCADE;

CREATE TABLE "legal_case_party" (
  "id" UUID NOT NULL, "case_id" UUID NOT NULL, "role" TEXT NOT NULL, "name" TEXT NOT NULL, "entity_code" TEXT, "individual" BOOLEAN NOT NULL DEFAULT false,
  CONSTRAINT "legal_case_party_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "legal_case_party_case_id_idx" ON "legal_case_party"("case_id");
ALTER TABLE "legal_case_party" ADD CONSTRAINT "legal_case_party_case_id_fkey" FOREIGN KEY ("case_id") REFERENCES "legal_case"("id") ON DELETE CASCADE ON UPDATE CASCADE;
INSERT INTO "legal_case_party" ("id", "case_id", "role", "name", "individual")
SELECT gen_random_uuid(), id, CASE WHEN kind = 'AUTHORITY' THEN 'AGENCY' WHEN side = 'CLAIMANT' THEN 'RESPONDENT' ELSE 'CLAIMANT' END, counterparty, kind IN ('CUSTOMER', 'EMPLOYEE')
FROM "legal_case";

CREATE TABLE "legal_case_decision" (
  "id" UUID NOT NULL, "case_id" UUID NOT NULL, "decided_on" DATE NOT NULL, "decision" TEXT NOT NULL, "basis" TEXT NOT NULL DEFAULT '', "decided_by" TEXT NOT NULL DEFAULT '',
  "recorded_by_id" UUID NOT NULL, "recorded_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "legal_case_decision_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "legal_case_decision_case_id_idx" ON "legal_case_decision"("case_id");
ALTER TABLE "legal_case_decision" ADD CONSTRAINT "legal_case_decision_case_id_fkey" FOREIGN KEY ("case_id") REFERENCES "legal_case"("id") ON DELETE CASCADE ON UPDATE CASCADE;
-- Nothing in the log is ever changed or removed.
CREATE FUNCTION legal_case_decision_frozen() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'Nhật ký quyết định chỉ được thêm, không sửa hoặc xoá.'; END $$;
CREATE TRIGGER legal_case_decision_frozen BEFORE UPDATE OR DELETE ON "legal_case_decision" FOR EACH ROW WHEN (pg_trigger_depth() = 0) EXECUTE FUNCTION legal_case_decision_frozen();

CREATE TABLE "legal_case_access" (
  "id" UUID NOT NULL, "case_id" UUID NOT NULL, "user_id" UUID NOT NULL, "level" TEXT NOT NULL DEFAULT 'VIEW', "reason" TEXT NOT NULL, "valid_to" DATE,
  "granted_by_id" UUID NOT NULL, "granted_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "legal_case_access_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "legal_case_access_reason" CHECK (length(trim("reason")) >= 5)
);
CREATE UNIQUE INDEX "legal_case_access_case_id_user_id_key" ON "legal_case_access"("case_id", "user_id");
ALTER TABLE "legal_case_access" ADD CONSTRAINT "legal_case_access_case_id_fkey" FOREIGN KEY ("case_id") REFERENCES "legal_case"("id") ON DELETE CASCADE ON UPDATE CASCADE;
