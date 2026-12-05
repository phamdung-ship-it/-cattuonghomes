-- CreateEnum
CREATE TYPE "LegalReviewStatus" AS ENUM ('OPEN', 'IN_APPROVAL', 'RETURNED', 'CLEARED', 'REJECTED', 'CANCELLED');

-- CreateEnum
CREATE TYPE "LegalCaseStage" AS ENUM ('RECEIVED', 'ASSESSED', 'PLAN_APPROVAL', 'EXECUTING', 'CLOSING', 'CLOSED');

-- CreateEnum
CREATE TYPE "ControlCheckStatus" AS ENUM ('PLANNED', 'NOTIFIED', 'FIELDWORK', 'DRAFT_REPORT', 'CONCLUDED', 'CANCELLED');

-- CreateEnum
CREATE TYPE "AnomalyStatus" AS ENUM ('NEW', 'CHECKING', 'CLEARED', 'VIOLATION');

-- AlterTable
ALTER TABLE "audit_log" ADD COLUMN     "kind" TEXT NOT NULL DEFAULT 'WRITE';

-- AlterTable
ALTER TABLE "contract" ADD COLUMN     "body" TEXT NOT NULL DEFAULT '',
ADD COLUMN     "template_id" UUID;

-- AlterTable
ALTER TABLE "risk" ADD COLUMN     "category" TEXT NOT NULL DEFAULT 'PROJECT',
ADD COLUMN     "created_by_id" UUID,
ADD COLUMN     "department" TEXT,
ADD COLUMN     "due_on" DATE,
ADD COLUMN     "likelihood" INTEGER,
ADD COLUMN     "reported_at" TIMESTAMP(3),
ADD COLUMN     "reviewed_at" TIMESTAMP(3),
ADD COLUMN     "severity" INTEGER,
ALTER COLUMN "project_code" DROP NOT NULL;

-- LG-01: the sales templates become the Pháp chế library; their rows stay, as group A.
ALTER TABLE "sale_template" RENAME TO "contract_template";
ALTER TABLE "contract_template" RENAME CONSTRAINT "sale_template_pkey" TO "contract_template_pkey";
ALTER TABLE "contract_template" ADD COLUMN "code" TEXT,
ADD COLUMN "group" TEXT NOT NULL DEFAULT 'A',
ADD COLUMN "status" TEXT NOT NULL DEFAULT 'ACTIVE',
ADD COLUMN "seats" TEXT[] DEFAULT ARRAY[]::TEXT[],
ADD COLUMN "note" TEXT NOT NULL DEFAULT '',
ADD COLUMN "approval_id" UUID;
UPDATE "contract_template" SET "code" = "kind", "status" = CASE WHEN "active" THEN 'ACTIVE' ELSE 'RETIRED' END;
ALTER TABLE "contract_template" ALTER COLUMN "code" SET NOT NULL;

-- CreateTable
CREATE TABLE "legal_clause" (
    "id" UUID NOT NULL,
    "title" TEXT NOT NULL,
    "topic" TEXT NOT NULL DEFAULT '',
    "body" TEXT NOT NULL,
    "groups" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "active" BOOLEAN NOT NULL DEFAULT true,
    "updated_at" TIMESTAMP(3) NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "legal_clause_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "legal_review" (
    "id" UUID NOT NULL,
    "code" TEXT NOT NULL,
    "subject" TEXT NOT NULL,
    "kind" TEXT NOT NULL DEFAULT 'CONTRACT',
    "group" TEXT,
    "value" DECIMAL(18,0),
    "partner" TEXT NOT NULL DEFAULT '',
    "project_code" TEXT,
    "contract_id" UUID,
    "template_id" UUID,
    "context" TEXT NOT NULL DEFAULT '',
    "draft" TEXT NOT NULL DEFAULT '',
    "complex" BOOLEAN NOT NULL DEFAULT false,
    "material" BOOLEAN NOT NULL DEFAULT false,
    "round" INTEGER NOT NULL DEFAULT 1,
    "due_on" DATE NOT NULL,
    "status" "LegalReviewStatus" NOT NULL DEFAULT 'OPEN',
    "ai_report" TEXT,
    "ai_at" TIMESTAMP(3),
    "checklist" JSONB NOT NULL DEFAULT '[]',
    "opinion" TEXT NOT NULL DEFAULT '',
    "risk" TEXT,
    "result" TEXT,
    "concluded_by_id" UUID,
    "concluded_at" TIMESTAMP(3),
    "approval_id" UUID,
    "cleared_at" TIMESTAMP(3),
    "history" JSONB NOT NULL DEFAULT '[]',
    "requested_by_id" UUID NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "legal_review_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "legal_record" (
    "id" UUID NOT NULL,
    "kind" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "entity_code" TEXT,
    "number" TEXT NOT NULL DEFAULT '',
    "issuer" TEXT NOT NULL DEFAULT '',
    "issued_on" DATE,
    "expires_on" DATE,
    "owner_seat" TEXT NOT NULL DEFAULT 'HOME-ADM-02',
    "keeper" TEXT NOT NULL DEFAULT '',
    "revoked" BOOLEAN NOT NULL DEFAULT false,
    "note" TEXT NOT NULL DEFAULT '',
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "legal_record_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "compliance_task" (
    "id" UUID NOT NULL,
    "title" TEXT NOT NULL,
    "kind" TEXT NOT NULL DEFAULT 'REPORT',
    "authority" TEXT NOT NULL DEFAULT '',
    "basis" TEXT NOT NULL DEFAULT '',
    "recurrence" TEXT NOT NULL DEFAULT 'ONCE',
    "due_on" DATE NOT NULL,
    "owner_seat" TEXT NOT NULL DEFAULT 'HOME-ADM-02',
    "record_id" UUID,
    "done" JSONB NOT NULL DEFAULT '[]',
    "closed_at" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "compliance_task_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "law_change" (
    "id" UUID NOT NULL,
    "title" TEXT NOT NULL,
    "number" TEXT NOT NULL DEFAULT '',
    "issuer" TEXT NOT NULL DEFAULT '',
    "issued_on" DATE,
    "effective_on" DATE,
    "summary" TEXT NOT NULL DEFAULT '',
    "impact" TEXT NOT NULL DEFAULT '',
    "status" TEXT NOT NULL DEFAULT 'NEW',
    "created_by_id" UUID NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "law_change_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "law_change_task" (
    "id" UUID NOT NULL,
    "law_change_id" UUID NOT NULL,
    "owner_seat" TEXT NOT NULL,
    "content" TEXT NOT NULL,
    "due_on" DATE NOT NULL,
    "done_at" TIMESTAMP(3),
    "done_note" TEXT NOT NULL DEFAULT '',

    CONSTRAINT "law_change_task_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "legal_case" (
    "id" UUID NOT NULL,
    "code" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "side" TEXT NOT NULL DEFAULT 'RESPONDENT',
    "counterparty" TEXT NOT NULL,
    "parties" TEXT NOT NULL DEFAULT '',
    "value" DECIMAL(18,0),
    "project_code" TEXT,
    "contract_id" UUID,
    "sale_contract_id" UUID,
    "customer_id" UUID,
    "received_on" DATE NOT NULL,
    "assess_due" DATE NOT NULL,
    "plan_due" DATE NOT NULL,
    "stage" "LegalCaseStage" NOT NULL DEFAULT 'RECEIVED',
    "material" BOOLEAN NOT NULL DEFAULT false,
    "summary" TEXT NOT NULL DEFAULT '',
    "assessment" TEXT NOT NULL DEFAULT '',
    "assessed_at" TIMESTAMP(3),
    "plan" TEXT,
    "plan_note" TEXT NOT NULL DEFAULT '',
    "budget" DECIMAL(18,0),
    "lawyer" TEXT NOT NULL DEFAULT '',
    "approval_id" UUID,
    "outcome" TEXT NOT NULL DEFAULT '',
    "outcome_amount" DECIMAL(18,0),
    "closed_on" DATE,
    "lessons" TEXT NOT NULL DEFAULT '',
    "lessons_at" TIMESTAMP(3),
    "ai_summary" TEXT,
    "journal" JSONB NOT NULL DEFAULT '[]',
    "created_by_id" UUID NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "legal_case_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "legal_case_cost" (
    "id" UUID NOT NULL,
    "case_id" UUID NOT NULL,
    "on" DATE NOT NULL,
    "payee" TEXT NOT NULL,
    "amount" DECIMAL(18,0) NOT NULL,
    "note" TEXT NOT NULL DEFAULT '',

    CONSTRAINT "legal_case_cost_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "legal_case_deadline" (
    "id" UUID NOT NULL,
    "case_id" UUID NOT NULL,
    "title" TEXT NOT NULL,
    "due_on" DATE NOT NULL,
    "done_at" TIMESTAMP(3),
    "note" TEXT NOT NULL DEFAULT '',

    CONSTRAINT "legal_case_deadline_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "control_plan" (
    "year" INTEGER NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'DRAFT',
    "approved_ref" TEXT NOT NULL DEFAULT '',
    "approved_on" DATE,
    "note" TEXT NOT NULL DEFAULT '',
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "control_plan_pkey" PRIMARY KEY ("year")
);

-- CreateTable
CREATE TABLE "control_item" (
    "id" UUID NOT NULL,
    "year" INTEGER NOT NULL,
    "title" TEXT NOT NULL,
    "area" TEXT NOT NULL,
    "risk_id" UUID,
    "quarter" INTEGER NOT NULL,
    "scope" TEXT NOT NULL DEFAULT '',
    "sort_order" INTEGER NOT NULL DEFAULT 0,

    CONSTRAINT "control_item_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "checklist_template" (
    "id" UUID NOT NULL,
    "name" TEXT NOT NULL,
    "area" TEXT NOT NULL DEFAULT '',
    "items" JSONB NOT NULL DEFAULT '[]',
    "active" BOOLEAN NOT NULL DEFAULT true,
    "updated_at" TIMESTAMP(3) NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "checklist_template_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "control_check" (
    "id" UUID NOT NULL,
    "code" TEXT NOT NULL,
    "item_id" UUID,
    "ad_hoc" BOOLEAN NOT NULL DEFAULT false,
    "title" TEXT NOT NULL,
    "area" TEXT NOT NULL DEFAULT '',
    "scope" TEXT NOT NULL DEFAULT '',
    "unit_seat" TEXT,
    "project_code" TEXT,
    "notice_on" DATE,
    "start_on" DATE,
    "end_on" DATE,
    "checklist" JSONB NOT NULL DEFAULT '[]',
    "work_notes" TEXT NOT NULL DEFAULT '',
    "status" "ControlCheckStatus" NOT NULL DEFAULT 'PLANNED',
    "draft_report" TEXT NOT NULL DEFAULT '',
    "draft_sent_at" TIMESTAMP(3),
    "feedback_due" DATE,
    "feedback" TEXT NOT NULL DEFAULT '',
    "conclusion" TEXT NOT NULL DEFAULT '',
    "concluded_at" TIMESTAMP(3),
    "material" BOOLEAN NOT NULL DEFAULT false,
    "created_by_id" UUID NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "control_check_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "control_finding" (
    "id" UUID NOT NULL,
    "check_id" UUID NOT NULL,
    "title" TEXT NOT NULL,
    "detail" TEXT NOT NULL DEFAULT '',
    "severity" TEXT NOT NULL DEFAULT 'MEDIUM',
    "evidence" TEXT NOT NULL DEFAULT '',
    "anomaly_id" UUID,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "control_finding_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "control_action" (
    "id" UUID NOT NULL,
    "check_id" UUID NOT NULL,
    "finding_id" UUID,
    "content" TEXT NOT NULL,
    "owner_seat" TEXT NOT NULL,
    "due_on" DATE NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'OPEN',
    "updates" JSONB NOT NULL DEFAULT '[]',
    "done_at" TIMESTAMP(3),
    "verified_at" TIMESTAMP(3),
    "verified_by_id" UUID,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "control_action_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "control_anomaly" (
    "id" UUID NOT NULL,
    "rule" TEXT NOT NULL,
    "ref_key" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "detail" TEXT NOT NULL DEFAULT '',
    "amount" DECIMAL(18,0),
    "link" TEXT,
    "project_code" TEXT,
    "detected_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "last_seen_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "status" "AnomalyStatus" NOT NULL DEFAULT 'NEW',
    "conclusion" TEXT NOT NULL DEFAULT '',
    "concluded_by_id" UUID,
    "concluded_at" TIMESTAMP(3),

    CONSTRAINT "control_anomaly_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "access_change" (
    "id" UUID NOT NULL,
    "position_code" TEXT NOT NULL,
    "before" JSONB NOT NULL,
    "after" JSONB NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'PENDING',
    "approval_id" UUID,
    "requested_by_id" UUID NOT NULL,
    "applied_at" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "access_change_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "contract_template_code_version_idx" ON "contract_template"("code", "version");

-- CreateIndex
CREATE UNIQUE INDEX "legal_review_code_key" ON "legal_review"("code");

-- CreateIndex
CREATE INDEX "legal_review_status_idx" ON "legal_review"("status");

-- CreateIndex
CREATE INDEX "legal_review_contract_id_idx" ON "legal_review"("contract_id");

-- CreateIndex
CREATE INDEX "compliance_task_due_on_idx" ON "compliance_task"("due_on");

-- CreateIndex
CREATE INDEX "law_change_task_owner_seat_idx" ON "law_change_task"("owner_seat");

-- CreateIndex
CREATE UNIQUE INDEX "legal_case_code_key" ON "legal_case"("code");

-- CreateIndex
CREATE INDEX "legal_case_stage_idx" ON "legal_case"("stage");

-- CreateIndex
CREATE INDEX "legal_case_cost_case_id_idx" ON "legal_case_cost"("case_id");

-- CreateIndex
CREATE INDEX "legal_case_deadline_due_on_idx" ON "legal_case_deadline"("due_on");

-- CreateIndex
CREATE INDEX "control_item_year_idx" ON "control_item"("year");

-- CreateIndex
CREATE UNIQUE INDEX "control_check_code_key" ON "control_check"("code");

-- CreateIndex
CREATE INDEX "control_check_status_idx" ON "control_check"("status");

-- CreateIndex
CREATE INDEX "control_finding_check_id_idx" ON "control_finding"("check_id");

-- CreateIndex
CREATE INDEX "control_action_owner_seat_status_idx" ON "control_action"("owner_seat", "status");

-- CreateIndex
CREATE UNIQUE INDEX "control_anomaly_ref_key_key" ON "control_anomaly"("ref_key");

-- CreateIndex
CREATE INDEX "control_anomaly_status_detected_at_idx" ON "control_anomaly"("status", "detected_at");

-- CreateIndex
CREATE INDEX "access_change_status_idx" ON "access_change"("status");

-- AddForeignKey
ALTER TABLE "law_change_task" ADD CONSTRAINT "law_change_task_law_change_id_fkey" FOREIGN KEY ("law_change_id") REFERENCES "law_change"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "legal_case_cost" ADD CONSTRAINT "legal_case_cost_case_id_fkey" FOREIGN KEY ("case_id") REFERENCES "legal_case"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "legal_case_deadline" ADD CONSTRAINT "legal_case_deadline_case_id_fkey" FOREIGN KEY ("case_id") REFERENCES "legal_case"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "control_item" ADD CONSTRAINT "control_item_year_fkey" FOREIGN KEY ("year") REFERENCES "control_plan"("year") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "control_check" ADD CONSTRAINT "control_check_item_id_fkey" FOREIGN KEY ("item_id") REFERENCES "control_item"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "control_finding" ADD CONSTRAINT "control_finding_check_id_fkey" FOREIGN KEY ("check_id") REFERENCES "control_check"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "control_action" ADD CONSTRAINT "control_action_check_id_fkey" FOREIGN KEY ("check_id") REFERENCES "control_check"("id") ON DELETE CASCADE ON UPDATE CASCADE;


-- IC-04: the trail cannot be edited or deleted, even by the application's own database user.
CREATE FUNCTION audit_log_frozen() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'audit_log is append-only';
END $$;
CREATE TRIGGER audit_log_frozen BEFORE UPDATE OR DELETE ON "audit_log" FOR EACH ROW EXECUTE FUNCTION audit_log_frozen();

-- Rights per Phụ lục H §11 for seats that already exist; new databases get them from the seed.
UPDATE "position" SET permissions = array_append(permissions, 'legal.view') WHERE code IN ('HOME-ADM-01', 'HOME-ADM-02', 'HOME-PMO-02', 'HOME-BOD-01', 'HOME-IC-01') AND NOT ('legal.view' = ANY(permissions));
UPDATE "position" SET permissions = array_append(permissions, 'legal.templates') WHERE code IN ('HOME-ADM-01', 'HOME-ADM-02') AND NOT ('legal.templates' = ANY(permissions));
UPDATE "position" SET permissions = array_append(permissions, 'legal.review') WHERE code = 'HOME-ADM-02' AND NOT ('legal.review' = ANY(permissions));
UPDATE "position" SET permissions = array_append(permissions, 'legal.records') WHERE code IN ('HOME-ADM-01', 'HOME-ADM-02', 'HOME-PMO-02') AND NOT ('legal.records' = ANY(permissions));
UPDATE "position" SET permissions = array_append(permissions, 'legal.cases') WHERE code IN ('HOME-ADM-01', 'HOME-ADM-02') AND NOT ('legal.cases' = ANY(permissions));
UPDATE "position" SET permissions = array_append(permissions, 'ic.view') WHERE code IN ('HOME-BOD-01', 'HOME-IC-01') AND NOT ('ic.view' = ANY(permissions));
UPDATE "position" SET permissions = array_append(permissions, 'ic.risks') WHERE code IN ('HOME-IC-01', 'HOME-ADM-01', 'HOME-PMO-01', 'HOME-FIN-01', 'HOME-SAL-01') AND NOT ('ic.risks' = ANY(permissions));
UPDATE "position" SET permissions = array_append(permissions, 'ic.work') WHERE code = 'HOME-IC-01' AND NOT ('ic.work' = ANY(permissions));
