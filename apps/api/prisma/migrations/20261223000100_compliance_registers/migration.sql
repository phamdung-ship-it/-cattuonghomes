-- CTG One SCR-P05-01 tabs Rà soát pháp lý, Điều kiện kinh doanh, Dự án / cơ sở; versions of approved duties and verified
-- licences; the import key of rows brought in from the Excel library; SCR-P04-04 personal certificates.
ALTER TABLE "compliance_task"
  ADD COLUMN "version_no" INTEGER NOT NULL DEFAULT 1,
  ADD COLUMN "pending_version" JSONB,
  ADD COLUMN "history" JSONB NOT NULL DEFAULT '[]',
  ADD COLUMN "import_key" TEXT;
CREATE UNIQUE INDEX "compliance_task_import_key_key" ON "compliance_task"("import_key");

ALTER TABLE "legal_record"
  ADD COLUMN "version_no" INTEGER NOT NULL DEFAULT 1,
  ADD COLUMN "pending_version" JSONB,
  ADD COLUMN "history" JSONB NOT NULL DEFAULT '[]';

CREATE TABLE "legal_review_item" (
  "id" UUID NOT NULL, "code" TEXT NOT NULL, "group" TEXT NOT NULL DEFAULT '', "ord" INTEGER NOT NULL DEFAULT 0, "content" TEXT NOT NULL,
  "current_state" TEXT NOT NULL DEFAULT '', "pass_rate" TEXT NOT NULL DEFAULT '', "standard_rate" TEXT NOT NULL DEFAULT '', "evidence" TEXT NOT NULL DEFAULT '',
  "basis" TEXT NOT NULL DEFAULT '', "entity_code" TEXT, "rating" TEXT NOT NULL DEFAULT 'UNRATED', "proposal" TEXT NOT NULL DEFAULT '', "note" TEXT NOT NULL DEFAULT '',
  "status" TEXT NOT NULL DEFAULT 'PENDING', "approved_by_id" UUID, "approved_at" TIMESTAMP(3), "import_key" TEXT, "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "legal_review_item_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "legal_review_item_code_key" ON "legal_review_item"("code");
CREATE UNIQUE INDEX "legal_review_item_import_key_key" ON "legal_review_item"("import_key");

CREATE TABLE "business_condition" (
  "id" UUID NOT NULL, "code" TEXT NOT NULL, "block" TEXT NOT NULL DEFAULT '', "entity_code" TEXT, "company" TEXT NOT NULL DEFAULT '', "business_line" TEXT NOT NULL DEFAULT '',
  "licence_rule" TEXT NOT NULL DEFAULT '', "condition" TEXT NOT NULL DEFAULT '', "basis" TEXT NOT NULL DEFAULT '', "self_check" TEXT NOT NULL DEFAULT 'UNKNOWN', "note" TEXT NOT NULL DEFAULT '',
  "import_key" TEXT, "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "business_condition_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "business_condition_code_key" ON "business_condition"("code");
CREATE UNIQUE INDEX "business_condition_import_key_key" ON "business_condition"("import_key");

CREATE TABLE "compliance_object" (
  "id" UUID NOT NULL, "code" TEXT NOT NULL, "kind" TEXT NOT NULL, "name" TEXT NOT NULL, "entity_code" TEXT, "project_code" TEXT, "address" TEXT NOT NULL DEFAULT '',
  "attributes" JSONB NOT NULL DEFAULT '{}', "active" BOOLEAN NOT NULL DEFAULT true, "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "compliance_object_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "compliance_object_code_key" ON "compliance_object"("code");

CREATE TABLE "personal_certificate" (
  "id" UUID NOT NULL, "code" TEXT NOT NULL, "holder_id" UUID, "holder_name" TEXT NOT NULL, "cert_type" TEXT NOT NULL, "cert_no" TEXT NOT NULL DEFAULT '',
  "grade_scope" TEXT NOT NULL DEFAULT '', "issuer" TEXT NOT NULL DEFAULT '', "issued_on" DATE, "valid_to" DATE, "note" TEXT NOT NULL DEFAULT '',
  "verified_at" TIMESTAMP(3), "verified_by_id" UUID, "created_by_id" UUID NOT NULL, "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "personal_certificate_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "personal_certificate_code_key" ON "personal_certificate"("code");
