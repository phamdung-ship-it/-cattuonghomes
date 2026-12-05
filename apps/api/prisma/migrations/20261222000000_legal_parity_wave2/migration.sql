-- SCR-P03-08 «So sánh 3 nguồn».
ALTER TABLE "legal_review"
    ADD COLUMN "basis_law_id" UUID,
    ADD COLUMN "three_way" JSONB NOT NULL DEFAULT '{}';

-- SCR-P06-03 «Báo cáo điều hành».
CREATE TABLE "legal_report" (
    "id" UUID NOT NULL,
    "code" TEXT NOT NULL,
    "version" INTEGER NOT NULL DEFAULT 1,
    "current" BOOLEAN NOT NULL DEFAULT true,
    "kind" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "period_from" DATE NOT NULL,
    "period_to" DATE NOT NULL,
    "summary" TEXT NOT NULL DEFAULT '',
    "content" JSONB NOT NULL DEFAULT '{}',
    "figures" JSONB NOT NULL DEFAULT '{}',
    "figures_at" TIMESTAMP(3),
    "status" TEXT NOT NULL DEFAULT 'DRAFT',
    "return_note" TEXT NOT NULL DEFAULT '',
    "approval_id" UUID,
    "approved_by_id" UUID,
    "approved_at" TIMESTAMP(3),
    "published_at" TIMESTAMP(3),
    "created_by_id" UUID NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "legal_report_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "legal_report_code_version_key" ON "legal_report"("code", "version");
CREATE INDEX "legal_report_current_period_to_idx" ON "legal_report"("current", "period_to");

-- The head of Pháp chế approves the executive report before it is published (Đặc tả 04 §VI).
INSERT INTO "approval_rule" ("code", "name", "percent_base", "active", "created_at", "updated_at")
VALUES ('LEGAL_REPORT', 'Báo cáo điều hành pháp chế', NULL, true, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP)
ON CONFLICT ("code") DO NOTHING;
INSERT INTO "approval_tier" ("id", "rule_code", "sort_order", "max_amount", "max_percent", "either_limit", "steps")
SELECT gen_random_uuid(), 'LEGAL_REPORT', 0, NULL, NULL, false, ARRAY['HOME-ADM-01']
WHERE NOT EXISTS (SELECT 1 FROM "approval_tier" WHERE "rule_code" = 'LEGAL_REPORT');
