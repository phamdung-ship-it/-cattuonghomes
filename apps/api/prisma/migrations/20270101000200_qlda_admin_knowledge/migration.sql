-- AlterTable
ALTER TABLE "audit_log" ADD COLUMN     "entity" TEXT,
ADD COLUMN     "fields" TEXT[] DEFAULT ARRAY[]::TEXT[],
ADD COLUMN     "project" TEXT,
ADD COLUMN     "record_id" TEXT;

-- CreateTable
CREATE TABLE "form_template" (
    "id" UUID NOT NULL,
    "code" TEXT NOT NULL,
    "source" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "short_name" TEXT NOT NULL DEFAULT '',
    "form_number" TEXT NOT NULL DEFAULT '',
    "kind" TEXT NOT NULL DEFAULT 'KHAC',
    "issuing_code" TEXT NOT NULL DEFAULT '',
    "issuing_title" TEXT NOT NULL DEFAULT '',
    "valid_from" DATE,
    "valid_to" DATE,
    "usable" BOOLEAN NOT NULL DEFAULT true,
    "usage_note" TEXT NOT NULL DEFAULT '',
    "tasks" JSONB NOT NULL DEFAULT '[]',
    "fields" JSONB NOT NULL DEFAULT '[]',
    "number_pattern" TEXT NOT NULL DEFAULT '',
    "approval_flow" TEXT NOT NULL DEFAULT '',
    "pages" TEXT NOT NULL DEFAULT '',
    "reason" TEXT NOT NULL DEFAULT '',
    "status" "RecordStatus" NOT NULL DEFAULT 'APPROVED',
    "request_id" UUID,
    "created_by_id" UUID,
    "source_id" UUID,
    "search" TEXT NOT NULL DEFAULT '',
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "form_template_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "std_document" (
    "code" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "short_title" TEXT NOT NULL DEFAULT '',
    "version" TEXT NOT NULL DEFAULT '',
    "issued_on" DATE,
    "valid_from" DATE,
    "applies_to" TEXT NOT NULL DEFAULT '',
    "segment" TEXT NOT NULL DEFAULT '',
    "issuer" TEXT NOT NULL DEFAULT '',
    "page_count" INTEGER,
    "legend" JSONB NOT NULL DEFAULT '[]',

    CONSTRAINT "std_document_pkey" PRIMARY KEY ("code")
);

-- CreateTable
CREATE TABLE "std_section" (
    "id" UUID NOT NULL,
    "document_code" TEXT NOT NULL,
    "code" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "parent_id" UUID,
    "chapter" TEXT NOT NULL DEFAULT '',
    "sort_order" INTEGER NOT NULL,
    "heading" TEXT NOT NULL DEFAULT '',
    "title" TEXT NOT NULL,
    "page_from" INTEGER NOT NULL,
    "page_to" INTEGER NOT NULL,
    "body" TEXT NOT NULL DEFAULT '',

    CONSTRAINT "std_section_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "std_requirement" (
    "id" UUID NOT NULL,
    "section_id" UUID NOT NULL,
    "code" TEXT NOT NULL,
    "item_no" TEXT NOT NULL DEFAULT '',
    "item_name" TEXT NOT NULL DEFAULT '',
    "group" TEXT NOT NULL DEFAULT '',
    "subgroup" TEXT NOT NULL DEFAULT '',
    "line_no" INTEGER NOT NULL DEFAULT 0,
    "marker" TEXT NOT NULL DEFAULT '',
    "level" TEXT NOT NULL DEFAULT '',
    "content" TEXT NOT NULL,
    "note" TEXT NOT NULL DEFAULT '',
    "ref_codes" TEXT[],
    "page_from" INTEGER NOT NULL,
    "page_to" INTEGER NOT NULL,
    "search" TEXT NOT NULL DEFAULT '',

    CONSTRAINT "std_requirement_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "std_checklist_item" (
    "id" UUID NOT NULL,
    "section_id" UUID NOT NULL,
    "code" TEXT NOT NULL,
    "chapter" TEXT NOT NULL DEFAULT '',
    "item_no" INTEGER NOT NULL,
    "content" TEXT NOT NULL,
    "ref_codes" TEXT[],
    "page" INTEGER NOT NULL,

    CONSTRAINT "std_checklist_item_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "std_figure" (
    "id" UUID NOT NULL,
    "section_id" UUID NOT NULL,
    "sort_order" INTEGER NOT NULL,
    "figure_no" TEXT NOT NULL DEFAULT '',
    "caption" TEXT NOT NULL,
    "page" INTEGER NOT NULL,

    CONSTRAINT "std_figure_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "std_entry" (
    "id" UUID NOT NULL,
    "section_id" UUID NOT NULL,
    "kind" TEXT NOT NULL,
    "code" TEXT NOT NULL,
    "item_no" INTEGER NOT NULL DEFAULT 0,
    "name" TEXT NOT NULL,
    "detail" JSONB NOT NULL DEFAULT '{}',
    "page" INTEGER NOT NULL,
    "search" TEXT NOT NULL DEFAULT '',

    CONSTRAINT "std_entry_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "record_flow" (
    "code" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "module" TEXT NOT NULL DEFAULT '',
    "entity" TEXT NOT NULL DEFAULT '',
    "has_money" BOOLEAN NOT NULL DEFAULT false,
    "legal_effect" BOOLEAN NOT NULL DEFAULT false,
    "value_attribute" TEXT NOT NULL DEFAULT '',
    "entry_roles" TEXT[],
    "steps" JSONB NOT NULL DEFAULT '[]',
    "approver_role" TEXT,
    "deadline" INTEGER,
    "deadline_unit" TEXT,
    "escalation" TEXT NOT NULL DEFAULT '',
    "threshold_params" TEXT[],
    "required_link" TEXT NOT NULL DEFAULT '',
    "version" INTEGER NOT NULL DEFAULT 1,
    "valid_from" DATE,
    "in_use" BOOLEAN NOT NULL DEFAULT true,
    "rule_code" TEXT,
    "history" JSONB NOT NULL DEFAULT '[]',
    "proposal" JSONB,
    "request_id" UUID,
    "search" TEXT NOT NULL DEFAULT '',
    "source_id" UUID,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "record_flow_pkey" PRIMARY KEY ("code")
);

-- CreateTable
CREATE TABLE "md_catalog" (
    "code" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "owner" TEXT NOT NULL DEFAULT '',
    "schema_name" TEXT NOT NULL DEFAULT '',
    "main_tables" TEXT NOT NULL DEFAULT '',
    "sub_tables" TEXT NOT NULL DEFAULT '',
    "expected_main" INTEGER,
    "expected_sub" INTEGER,
    "section" TEXT NOT NULL DEFAULT '',
    "source" TEXT NOT NULL DEFAULT '',

    CONSTRAINT "md_catalog_pkey" PRIMARY KEY ("code")
);

-- CreateTable
CREATE TABLE "code_list" (
    "code" TEXT NOT NULL,
    "md_code" TEXT,
    "name" TEXT NOT NULL,
    "prefix" TEXT NOT NULL DEFAULT '',
    "kind" TEXT NOT NULL DEFAULT '',
    "section" TEXT NOT NULL DEFAULT '',
    "description" TEXT NOT NULL DEFAULT '',

    CONSTRAINT "code_list_pkey" PRIMARY KEY ("code")
);

-- CreateTable
CREATE TABLE "code_item" (
    "id" UUID NOT NULL,
    "list_code" TEXT NOT NULL,
    "code" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "short_name" TEXT NOT NULL DEFAULT '',
    "description" TEXT NOT NULL DEFAULT '',
    "valid_from" DATE,
    "valid_to" DATE,
    "source" TEXT NOT NULL DEFAULT '',
    "reliability" TEXT NOT NULL DEFAULT 'NHAP_TRUC_TIEP',
    "needs_confirmation" BOOLEAN NOT NULL DEFAULT false,
    "sort_order" INTEGER NOT NULL DEFAULT 0,
    "search" TEXT NOT NULL DEFAULT '',
    "source_id" UUID,

    CONSTRAINT "code_item_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "import_batch" (
    "id" UUID NOT NULL,
    "code" TEXT NOT NULL,
    "template" TEXT NOT NULL,
    "title" TEXT NOT NULL DEFAULT '',
    "project_code" TEXT,
    "file_name" TEXT NOT NULL DEFAULT '',
    "sha256" TEXT NOT NULL DEFAULT '',
    "file" BYTEA,
    "rows_read" INTEGER NOT NULL DEFAULT 0,
    "rows_valid" INTEGER NOT NULL DEFAULT 0,
    "rows_error" INTEGER NOT NULL DEFAULT 0,
    "rows_excluded" INTEGER NOT NULL DEFAULT 0,
    "created" INTEGER NOT NULL DEFAULT 0,
    "updated" INTEGER NOT NULL DEFAULT 0,
    "report" JSONB NOT NULL DEFAULT '[]',
    "skip_errors" BOOLEAN NOT NULL DEFAULT false,
    "status" "RecordStatus" NOT NULL DEFAULT 'PENDING',
    "request_id" UUID,
    "written_at" TIMESTAMP(3),
    "created_by_id" UUID,
    "source_id" UUID,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "import_batch_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "contract_sample_audit" (
    "id" UUID NOT NULL,
    "code" TEXT NOT NULL,
    "project_code" TEXT,
    "population" INTEGER NOT NULL,
    "required" INTEGER NOT NULL,
    "seed" INTEGER NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'OPEN',
    "closed_at" TIMESTAMP(3),
    "created_by_id" UUID,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "contract_sample_audit_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "contract_sample_audit_line" (
    "id" UUID NOT NULL,
    "audit_id" UUID NOT NULL,
    "contract_id" UUID NOT NULL,
    "mandatory" BOOLEAN NOT NULL DEFAULT false,
    "party_a" TEXT NOT NULL DEFAULT '',
    "tax_code" TEXT NOT NULL DEFAULT '',
    "signed_on" TEXT NOT NULL DEFAULT '',
    "signer" TEXT NOT NULL DEFAULT '',
    "recheck" BOOLEAN NOT NULL DEFAULT false,
    "original" TEXT NOT NULL DEFAULT '',
    "note" TEXT NOT NULL DEFAULT '',
    "checked_by_id" UUID,
    "checked_at" TIMESTAMP(3),

    CONSTRAINT "contract_sample_audit_line_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "form_template_code_key" ON "form_template"("code");

-- CreateIndex
CREATE UNIQUE INDEX "form_template_source_id_key" ON "form_template"("source_id");

-- CreateIndex
CREATE UNIQUE INDEX "std_section_document_code_code_key" ON "std_section"("document_code", "code");

-- CreateIndex
CREATE UNIQUE INDEX "std_requirement_code_key" ON "std_requirement"("code");

-- CreateIndex
CREATE INDEX "std_requirement_section_id_idx" ON "std_requirement"("section_id");

-- CreateIndex
CREATE UNIQUE INDEX "std_checklist_item_code_key" ON "std_checklist_item"("code");

-- CreateIndex
CREATE UNIQUE INDEX "std_entry_kind_code_key" ON "std_entry"("kind", "code");

-- CreateIndex
CREATE UNIQUE INDEX "record_flow_source_id_key" ON "record_flow"("source_id");

-- CreateIndex
CREATE UNIQUE INDEX "code_item_source_id_key" ON "code_item"("source_id");

-- CreateIndex
CREATE UNIQUE INDEX "code_item_list_code_code_key" ON "code_item"("list_code", "code");

-- CreateIndex
CREATE UNIQUE INDEX "import_batch_code_key" ON "import_batch"("code");

-- CreateIndex
CREATE UNIQUE INDEX "import_batch_source_id_key" ON "import_batch"("source_id");

-- CreateIndex
CREATE INDEX "import_batch_created_at_idx" ON "import_batch"("created_at");

-- CreateIndex
CREATE UNIQUE INDEX "contract_sample_audit_code_key" ON "contract_sample_audit"("code");

-- CreateIndex
CREATE UNIQUE INDEX "contract_sample_audit_line_audit_id_contract_id_key" ON "contract_sample_audit_line"("audit_id", "contract_id");

-- CreateIndex
CREATE INDEX "audit_log_entity_idx" ON "audit_log"("entity");

-- AddForeignKey
ALTER TABLE "std_section" ADD CONSTRAINT "std_section_document_code_fkey" FOREIGN KEY ("document_code") REFERENCES "std_document"("code") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "std_requirement" ADD CONSTRAINT "std_requirement_section_id_fkey" FOREIGN KEY ("section_id") REFERENCES "std_section"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "std_checklist_item" ADD CONSTRAINT "std_checklist_item_section_id_fkey" FOREIGN KEY ("section_id") REFERENCES "std_section"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "std_figure" ADD CONSTRAINT "std_figure_section_id_fkey" FOREIGN KEY ("section_id") REFERENCES "std_section"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "std_entry" ADD CONSTRAINT "std_entry_section_id_fkey" FOREIGN KEY ("section_id") REFERENCES "std_section"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "code_list" ADD CONSTRAINT "code_list_md_code_fkey" FOREIGN KEY ("md_code") REFERENCES "md_catalog"("code") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "code_item" ADD CONSTRAINT "code_item_list_code_fkey" FOREIGN KEY ("list_code") REFERENCES "code_list"("code") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "contract_sample_audit_line" ADD CONSTRAINT "contract_sample_audit_line_audit_id_fkey" FOREIGN KEY ("audit_id") REFERENCES "contract_sample_audit"("id") ON DELETE CASCADE ON UPDATE CASCADE;

