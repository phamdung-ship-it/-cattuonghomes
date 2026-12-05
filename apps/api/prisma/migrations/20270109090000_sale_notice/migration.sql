CREATE TABLE "sale_notice" (
    "id" UUID NOT NULL,
    "code" TEXT NOT NULL,
    "project_code" TEXT NOT NULL,
    "deal" TEXT NOT NULL DEFAULT 'SALE',
    "title" TEXT NOT NULL,
    "doc_no" TEXT NOT NULL DEFAULT '',
    "notice_on" DATE,
    "open_on" DATE,
    "close_on" DATE,
    "channels" TEXT NOT NULL DEFAULT '',
    "unit_ids" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "launched_ids" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "withdrawn" JSONB NOT NULL DEFAULT '[]',
    "note" TEXT NOT NULL DEFAULT '',
    "status" TEXT NOT NULL DEFAULT 'DRAFT',
    "decided_by_id" UUID,
    "decided_at" TIMESTAMP(3),
    "decision_note" TEXT NOT NULL DEFAULT '',
    "cancel_reason" TEXT NOT NULL DEFAULT '',
    "created_by_id" UUID NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "sale_notice_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "sale_notice_code_key" ON "sale_notice"("code");
CREATE INDEX "sale_notice_project_code_status_idx" ON "sale_notice"("project_code", "status");
