-- SCR-P01-01 «Văn bản mới phát hiện»: texts collected from the Công báo feed wait for Pháp chế to accept or reject them.
ALTER TABLE "law_change"
    ADD COLUMN "source" TEXT NOT NULL DEFAULT 'MANUAL',
    ADD COLUMN "external_id" TEXT,
    ADD COLUMN "doc_type" TEXT,
    ADD COLUMN "detected" TEXT NOT NULL DEFAULT 'NEW',
    ADD COLUMN "affects" TEXT NOT NULL DEFAULT '',
    ADD COLUMN "detail_url" TEXT NOT NULL DEFAULT '',
    ADD COLUMN "pdf_url" TEXT NOT NULL DEFAULT '',
    ADD COLUMN "docx_url" TEXT NOT NULL DEFAULT '',
    ADD COLUMN "fetched_at" TIMESTAMP(3),
    ADD COLUMN "review" TEXT NOT NULL DEFAULT 'ACCEPTED',
    ADD COLUMN "review_note" TEXT NOT NULL DEFAULT '',
    ADD COLUMN "reviewed_by_id" UUID,
    ADD COLUMN "reviewed_at" TIMESTAMP(3),
    ADD COLUMN "law_id" UUID,
    ALTER COLUMN "created_by_id" DROP NOT NULL;
CREATE UNIQUE INDEX "law_change_external_id_key" ON "law_change"("external_id");
CREATE INDEX "law_change_review_idx" ON "law_change"("review");

-- SCR-P01-02 «Tra cứu pháp luật»: signer, the official source checked and the reliability of the text.
ALTER TABLE "law_document"
    ADD COLUMN "signer" TEXT NOT NULL DEFAULT '',
    ADD COLUMN "checked_source" TEXT NOT NULL DEFAULT '',
    ADD COLUMN "checked_on" DATE,
    ADD COLUMN "scope" TEXT NOT NULL DEFAULT '',
    ADD COLUMN "reliability" TEXT NOT NULL DEFAULT 'DIRECT';

-- SCR-P01-08 «Dự thảo văn bản»: drafts read from the comment portals.
ALTER TABLE "law_draft"
    ADD COLUMN "external_id" TEXT,
    ADD COLUMN "doc_kind" TEXT NOT NULL DEFAULT 'DRAFT',
    ADD COLUMN "files" JSONB NOT NULL DEFAULT '[]',
    ADD COLUMN "auto_status" BOOLEAN NOT NULL DEFAULT false,
    ALTER COLUMN "created_by_id" DROP NOT NULL;
CREATE UNIQUE INDEX "law_draft_source_external_id_key" ON "law_draft"("source", "external_id");

CREATE TABLE "law_scan" (
    "id" UUID NOT NULL,
    "kind" TEXT NOT NULL,
    "trigger" TEXT NOT NULL,
    "by_id" UUID,
    "started_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "finished_at" TIMESTAMP(3),
    "result" JSONB NOT NULL DEFAULT '{}',
    CONSTRAINT "law_scan_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "law_scan_kind_started_at_idx" ON "law_scan"("kind", "started_at");

-- SCR-P02-13 «Nhận diện & sổ số».
CREATE TABLE "entity_letterhead" (
    "entity_code" TEXT NOT NULL,
    "doc_code" TEXT NOT NULL,
    "full_name" TEXT NOT NULL,
    "address" TEXT NOT NULL DEFAULT '',
    "tax_code" TEXT NOT NULL DEFAULT '',
    "phone" TEXT NOT NULL DEFAULT '',
    "email" TEXT NOT NULL DEFAULT '',
    "slogan" TEXT NOT NULL DEFAULT '',
    "place" TEXT NOT NULL DEFAULT '',
    "updated_by_id" UUID NOT NULL,
    "updated_at" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "entity_letterhead_pkey" PRIMARY KEY ("entity_code")
);

-- SCR-P03-08 «Thẩm định hợp đồng tích hợp».
ALTER TABLE "legal_review"
    ADD COLUMN "texts" JSONB NOT NULL DEFAULT '[]',
    ADD COLUMN "findings" JSONB NOT NULL DEFAULT '[]',
    ADD COLUMN "obligations" JSONB NOT NULL DEFAULT '[]';
