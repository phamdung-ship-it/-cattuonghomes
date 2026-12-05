-- Legal spec v3 §3 «Soạn hợp đồng từ mẫu».
CREATE TABLE "contract_draft" (
    "id" UUID NOT NULL,
    "code" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "template_id" UUID NOT NULL,
    "template_version" INTEGER NOT NULL,
    "values" JSONB NOT NULL DEFAULT '{}',
    "review_id" UUID,
    "created_by_id" UUID NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "contract_draft_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "contract_draft_code_key" ON "contract_draft"("code");
CREATE INDEX "contract_draft_created_by_id_idx" ON "contract_draft"("created_by_id");
