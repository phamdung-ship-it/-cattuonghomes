CREATE TYPE "LegalAdviceStatus" AS ENUM ('NEW', 'IN_PROGRESS', 'NEEDS_INFO', 'AWAITING_APPROVAL', 'ANSWERED', 'CANCELLED');

CREATE TABLE "legal_advice" (
    "id" UUID NOT NULL,
    "code" TEXT NOT NULL,
    "question" TEXT NOT NULL,
    "entity_code" TEXT,
    "topic" TEXT NOT NULL,
    "occurred_on" DATE NOT NULL,
    "wanted_by" DATE,
    "priority" TEXT NOT NULL DEFAULT 'NORMAL',
    "facts" TEXT NOT NULL DEFAULT '',
    "status" "LegalAdviceStatus" NOT NULL DEFAULT 'NEW',
    "requested_by_id" UUID NOT NULL,
    "assignee_id" UUID,
    "assigned_at" TIMESTAMP(3),
    "info_note" TEXT NOT NULL DEFAULT '',
    "thread" JSONB NOT NULL DEFAULT '[]',
    "conclusion" TEXT NOT NULL DEFAULT '',
    "concluded_at" TIMESTAMP(3),
    "letter_title" TEXT NOT NULL DEFAULT '',
    "letter_summary" TEXT NOT NULL DEFAULT '',
    "letter_analysis" TEXT NOT NULL DEFAULT '',
    "letter_verdict" TEXT NOT NULL DEFAULT '',
    "letter_advice" TEXT NOT NULL DEFAULT '',
    "approval_id" UUID,
    "return_note" TEXT NOT NULL DEFAULT '',
    "answered_at" TIMESTAMP(3),
    "cancel_note" TEXT NOT NULL DEFAULT '',
    "search" TEXT NOT NULL DEFAULT '',
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "legal_advice_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "legal_advice_code_key" ON "legal_advice"("code");
CREATE INDEX "legal_advice_status_idx" ON "legal_advice"("status");
CREATE INDEX "legal_advice_requested_by_id_idx" ON "legal_advice"("requested_by_id");

-- The head of Pháp chế hands consultations out; specialists answer with legal.review.
UPDATE "position" SET "permissions" = array_append("permissions", 'legal.advice') WHERE "code" = 'HOME-ADM-01' AND NOT ('legal.advice' = ANY("permissions"));
