-- CreateEnum
CREATE TYPE "PriceBookStatus" AS ENUM ('DRAFT', 'PENDING', 'EFFECTIVE', 'EXPIRED');

-- CreateEnum
CREATE TYPE "EstimateApproval" AS ENUM ('DRAFT', 'PENDING', 'APPROVED', 'RETURNED', 'REPLACED');

-- AlterTable
ALTER TABLE "design_change" ADD COLUMN     "classified_at" TIMESTAMP(3),
ADD COLUMN     "classified_by_id" UUID,
ADD COLUMN     "closed_at" TIMESTAMP(3),
ADD COLUMN     "consultant" TEXT NOT NULL DEFAULT '',
ADD COLUMN     "current_state" TEXT NOT NULL DEFAULT '',
ADD COLUMN     "fix_due_on" DATE,
ADD COLUMN     "found_on" DATE,
ADD COLUMN     "halt_lift" TEXT,
ADD COLUMN     "halt_lifted_at" TIMESTAMP(3),
ADD COLUMN     "halted" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "halted_at" TIMESTAMP(3),
ADD COLUMN     "investor_notice_on" DATE,
ADD COLUMN     "kind" TEXT,
ADD COLUMN     "legal_answers" JSONB NOT NULL DEFAULT '[]',
ADD COLUMN     "location" TEXT NOT NULL DEFAULT '',
ADD COLUMN     "proposer" TEXT NOT NULL DEFAULT '',
ADD COLUMN     "rereview" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "rereview_doc" TEXT NOT NULL DEFAULT '',
ADD COLUMN     "rereview_on" DATE,
ADD COLUMN     "rereview_result" TEXT NOT NULL DEFAULT '',
ADD COLUMN     "scope_change" TEXT NOT NULL DEFAULT '';

-- AlterTable
ALTER TABLE "drawing" ADD COLUMN     "change_id" UUID,
ADD COLUMN     "change_note" TEXT NOT NULL DEFAULT '',
ADD COLUMN     "completeness" TEXT NOT NULL DEFAULT '',
ADD COLUMN     "dossier_id" UUID,
ADD COLUMN     "origin" TEXT NOT NULL DEFAULT 'MANUAL',
ADD COLUMN     "prepared_by" TEXT NOT NULL DEFAULT '',
ADD COLUMN     "revision_kind" TEXT NOT NULL DEFAULT 'ISSUE',
ADD COLUMN     "source_id" UUID;

-- CreateTable
CREATE TABLE "design_dossier" (
    "id" UUID NOT NULL,
    "project_code" TEXT NOT NULL,
    "code" TEXT NOT NULL,
    "parent_id" UUID,
    "group" BOOLEAN NOT NULL DEFAULT false,
    "name" TEXT NOT NULL,
    "step" TEXT,
    "discipline" TEXT,
    "item" TEXT NOT NULL DEFAULT '',
    "preparer" TEXT NOT NULL DEFAULT '',
    "active" BOOLEAN NOT NULL DEFAULT true,
    "inactive_reason" TEXT NOT NULL DEFAULT '',
    "note" TEXT NOT NULL DEFAULT '',
    "sort_order" INTEGER NOT NULL DEFAULT 0,
    "source_id" UUID,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "design_dossier_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "design_rev" (
    "id" UUID NOT NULL,
    "dossier_id" UUID NOT NULL,
    "seq" INTEGER NOT NULL,
    "label" TEXT NOT NULL,
    "kind" TEXT NOT NULL DEFAULT 'NEW',
    "change_description" TEXT NOT NULL DEFAULT '',
    "status" TEXT NOT NULL DEFAULT 'DRAFTING',
    "for_construction" BOOLEAN NOT NULL DEFAULT false,
    "prepared_on" DATE,
    "events" JSONB NOT NULL DEFAULT '[]',
    "source_files" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "voided_at" TIMESTAMP(3),
    "void_reason" TEXT NOT NULL DEFAULT '',
    "created_by_id" UUID,
    "source_id" UUID,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "design_rev_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "design_handover_item" (
    "id" UUID NOT NULL,
    "project_code" TEXT NOT NULL,
    "seq" TEXT NOT NULL DEFAULT '',
    "title" TEXT NOT NULL,
    "number" TEXT NOT NULL DEFAULT '',
    "item_on" DATE,
    "official" BOOLEAN NOT NULL DEFAULT true,
    "source_file" TEXT NOT NULL DEFAULT '',
    "source_sheet" TEXT NOT NULL DEFAULT '',
    "dossier_id" UUID,
    "excluded" BOOLEAN NOT NULL DEFAULT false,
    "exclude_reason" TEXT NOT NULL DEFAULT '',
    "source_id" UUID,

    CONSTRAINT "design_handover_item_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "design_brief" (
    "id" UUID NOT NULL,
    "project_code" TEXT NOT NULL,
    "step" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "overview" TEXT NOT NULL DEFAULT '',
    "scale" TEXT NOT NULL DEFAULT '',
    "special" TEXT NOT NULL DEFAULT '',
    "budget_text" TEXT NOT NULL DEFAULT '',
    "deadline_text" TEXT NOT NULL DEFAULT '',
    "questions" TEXT NOT NULL DEFAULT '',
    "status" TEXT NOT NULL DEFAULT 'DRAFT',
    "sent_on" DATE,
    "sent_to" TEXT NOT NULL DEFAULT '',
    "created_by_id" UUID,
    "decided_by_id" UUID,
    "decided_at" TIMESTAMP(3),
    "decision_note" TEXT NOT NULL DEFAULT '',
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "design_brief_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "bim_model" (
    "id" UUID NOT NULL,
    "project_code" TEXT NOT NULL,
    "code" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "disciplines" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "active" BOOLEAN NOT NULL DEFAULT true,
    "reads" JSONB NOT NULL DEFAULT '[]',
    "source_id" UUID,

    CONSTRAINT "bim_model_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "bim_qty_summary" (
    "id" UUID NOT NULL,
    "model_id" UUID NOT NULL,
    "read_code" TEXT NOT NULL,
    "row_no" INTEGER NOT NULL,
    "ifc_class" TEXT NOT NULL DEFAULT '',
    "family" TEXT NOT NULL DEFAULT '',
    "type_name" TEXT NOT NULL DEFAULT '',
    "storey" TEXT NOT NULL DEFAULT '',
    "material" TEXT NOT NULL DEFAULT '',
    "elements" INTEGER NOT NULL DEFAULT 0,
    "volume" DECIMAL(18,4),
    "top_area" DECIMAL(18,4),
    "bottom_area" DECIMAL(18,4),
    "side_area" DECIMAL(18,4),
    "length" DECIMAL(18,4),

    CONSTRAINT "bim_qty_summary_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "price_book" (
    "id" UUID NOT NULL,
    "code" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "region" TEXT NOT NULL DEFAULT '',
    "period" TEXT NOT NULL DEFAULT '',
    "work_type" TEXT NOT NULL DEFAULT '',
    "doc_number" TEXT NOT NULL DEFAULT '',
    "doc_title" TEXT NOT NULL DEFAULT '',
    "issued_on" DATE,
    "issuer" TEXT NOT NULL DEFAULT '',
    "source_url" TEXT NOT NULL DEFAULT '',
    "source_note" TEXT NOT NULL DEFAULT '',
    "source_file" TEXT NOT NULL DEFAULT '',
    "caveat" TEXT NOT NULL DEFAULT '',
    "test_only" BOOLEAN NOT NULL DEFAULT false,
    "needs_review" BOOLEAN NOT NULL DEFAULT false,
    "old_framework" BOOLEAN NOT NULL DEFAULT false,
    "status" "PriceBookStatus" NOT NULL DEFAULT 'DRAFT',
    "valid_from" DATE,
    "valid_to" DATE,
    "previous_id" UUID,
    "content_sha" TEXT NOT NULL DEFAULT '',
    "created_by_id" UUID,
    "decided_by_id" UUID,
    "decided_at" TIMESTAMP(3),
    "source_id" UUID,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "price_book_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "price_region" (
    "code" TEXT NOT NULL,
    "name" TEXT NOT NULL,

    CONSTRAINT "price_region_pkey" PRIMARY KEY ("code")
);

-- CreateTable
CREATE TABLE "work_type" (
    "code" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "sort_order" INTEGER NOT NULL DEFAULT 0,

    CONSTRAINT "work_type_pkey" PRIMARY KEY ("code")
);

-- CreateTable
CREATE TABLE "resource_price" (
    "id" UUID NOT NULL,
    "book_id" UUID NOT NULL,
    "code" TEXT NOT NULL,
    "type" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "unit" TEXT NOT NULL DEFAULT '',
    "base_price" DECIMAL(18,2) NOT NULL,
    "freight" DECIMAL(18,2) NOT NULL DEFAULT 0,
    "factor" DECIMAL(12,6) NOT NULL DEFAULT 1,
    "source_ref" TEXT NOT NULL DEFAULT '',
    "review_note" TEXT NOT NULL DEFAULT '',
    "sort_order" INTEGER NOT NULL DEFAULT 0,

    CONSTRAINT "resource_price_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "norm_item" (
    "id" UUID NOT NULL,
    "book_id" UUID NOT NULL,
    "code" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "unit" TEXT NOT NULL DEFAULT '',
    "chapter" TEXT NOT NULL DEFAULT '',
    "other_material_pct" DECIMAL(8,3),
    "other_machine_pct" DECIMAL(8,3),
    "sort_order" INTEGER NOT NULL DEFAULT 0,

    CONSTRAINT "norm_item_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "norm_consumption" (
    "id" UUID NOT NULL,
    "norm_id" UUID NOT NULL,
    "resource_code" TEXT NOT NULL,
    "resource_type" TEXT NOT NULL,
    "name" TEXT NOT NULL DEFAULT '',
    "unit" TEXT NOT NULL DEFAULT '',
    "quantity" DECIMAL(18,6) NOT NULL,
    "sort_order" INTEGER NOT NULL DEFAULT 0,

    CONSTRAINT "norm_consumption_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "cost_rate" (
    "id" UUID NOT NULL,
    "book_id" UUID NOT NULL,
    "rate_type" TEXT NOT NULL,
    "work_type" TEXT,
    "range_from" DECIMAL(18,0),
    "range_to" DECIMAL(18,0),
    "base" TEXT,
    "value" DECIMAL(12,6) NOT NULL,
    "unit" TEXT NOT NULL DEFAULT 'PERCENT',
    "basis" TEXT NOT NULL DEFAULT '',
    "sort_order" INTEGER NOT NULL DEFAULT 0,

    CONSTRAINT "cost_rate_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "mapping_rule_set" (
    "id" UUID NOT NULL,
    "code" TEXT NOT NULL,
    "version" INTEGER NOT NULL DEFAULT 1,
    "name" TEXT NOT NULL,
    "scope" TEXT NOT NULL DEFAULT 'SHARED',
    "project_code" TEXT,
    "discipline" TEXT NOT NULL DEFAULT '',
    "work_type" TEXT NOT NULL DEFAULT '',
    "sample" BOOLEAN NOT NULL DEFAULT false,
    "description" TEXT NOT NULL DEFAULT '',
    "status" "EstimateApproval" NOT NULL DEFAULT 'DRAFT',
    "valid_from" DATE,
    "created_by_id" UUID,
    "submitted_by_id" UUID,
    "decided_by_id" UUID,
    "decided_at" TIMESTAMP(3),
    "source_id" UUID,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "mapping_rule_set_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "mapping_rule" (
    "id" UUID NOT NULL,
    "set_id" UUID NOT NULL,
    "code" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "group" TEXT NOT NULL DEFAULT '',
    "kind" TEXT NOT NULL DEFAULT 'DO',
    "confidence" TEXT NOT NULL DEFAULT '',
    "priority" INTEGER NOT NULL DEFAULT 100,
    "exclusion_group" TEXT NOT NULL DEFAULT '',
    "conditions" JSONB NOT NULL DEFAULT '[]',
    "measure" TEXT,
    "factor" DECIMAL(18,6) NOT NULL DEFAULT 1,
    "deduct" JSONB NOT NULL DEFAULT '[]',
    "from_rules" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "input_key" TEXT,
    "split_by_storey" BOOLEAN NOT NULL DEFAULT false,
    "basis" TEXT NOT NULL DEFAULT '',
    "note" TEXT NOT NULL DEFAULT '',
    "sort_order" INTEGER NOT NULL DEFAULT 0,
    "source_id" UUID,

    CONSTRAINT "mapping_rule_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "mapping_rule_target" (
    "id" UUID NOT NULL,
    "rule_id" UUID NOT NULL,
    "no" INTEGER NOT NULL DEFAULT 1,
    "line_key" TEXT NOT NULL,
    "section" TEXT NOT NULL DEFAULT '',
    "work_code" TEXT NOT NULL DEFAULT '',
    "work_name" TEXT NOT NULL,
    "unit" TEXT NOT NULL DEFAULT '',
    "share" DECIMAL(8,6) NOT NULL DEFAULT 1,
    "source_id" UUID,

    CONSTRAINT "mapping_rule_target_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "estimate" (
    "id" UUID NOT NULL,
    "project_code" TEXT NOT NULL,
    "code" TEXT NOT NULL,
    "version" INTEGER NOT NULL DEFAULT 1,
    "name" TEXT NOT NULL,
    "source_kind" TEXT NOT NULL DEFAULT 'FILE',
    "source_label" TEXT NOT NULL DEFAULT '',
    "dossier_id" UUID,
    "rule_set_id" UUID,
    "books" JSONB NOT NULL DEFAULT '{}',
    "price_period" TEXT NOT NULL DEFAULT '',
    "region" TEXT NOT NULL DEFAULT '',
    "work_type" TEXT NOT NULL DEFAULT '',
    "coverage_pct" DECIMAL(6,2),
    "waiting" INTEGER NOT NULL DEFAULT 0,
    "calc_status" TEXT NOT NULL DEFAULT 'NOT_RUN',
    "calculated_at" TIMESTAMP(3),
    "missing_prices" JSONB NOT NULL DEFAULT '[]',
    "issues" JSONB NOT NULL DEFAULT '[]',
    "total_before_tax" DECIMAL(18,0),
    "vat" DECIMAL(18,0),
    "total_after_tax" DECIMAL(18,0),
    "total_rounded" DECIMAL(18,0),
    "snapshot" JSONB NOT NULL DEFAULT '{}',
    "note" TEXT NOT NULL DEFAULT '',
    "status" "EstimateApproval" NOT NULL DEFAULT 'DRAFT',
    "created_by_id" UUID,
    "submitted_by_id" UUID,
    "decided_by_id" UUID,
    "decided_at" TIMESTAMP(3),
    "source_id" UUID,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "estimate_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "estimate_section" (
    "id" UUID NOT NULL,
    "estimate_id" UUID NOT NULL,
    "sort_order" INTEGER NOT NULL DEFAULT 0,
    "name" TEXT NOT NULL,
    "totals" JSONB NOT NULL DEFAULT '{}',
    "source_id" UUID,

    CONSTRAINT "estimate_section_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "estimate_line" (
    "id" UUID NOT NULL,
    "estimate_id" UUID NOT NULL,
    "section_id" UUID,
    "line_no" INTEGER NOT NULL,
    "storey" TEXT NOT NULL DEFAULT '',
    "group" TEXT NOT NULL DEFAULT '',
    "code" TEXT NOT NULL DEFAULT '',
    "name" TEXT NOT NULL,
    "unit" TEXT NOT NULL DEFAULT '',
    "origin" TEXT NOT NULL DEFAULT 'RULE',
    "rule_codes" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "quantity" DECIMAL(18,4) NOT NULL,
    "qty_adjust" DECIMAL(18,4),
    "adjust_reason" TEXT NOT NULL DEFAULT '',
    "base_line_id" UUID,
    "coef" DECIMAL(12,6),
    "coef_basis" TEXT NOT NULL DEFAULT '',
    "source_note" TEXT NOT NULL DEFAULT '',
    "manual_vl" DECIMAL(18,2),
    "manual_nc" DECIMAL(18,2),
    "manual_m" DECIMAL(18,2),
    "unit_vl" DECIMAL(18,2),
    "unit_nc" DECIMAL(18,2),
    "unit_m" DECIMAL(18,2),
    "amount" DECIMAL(18,0),
    "price_source" TEXT NOT NULL DEFAULT '',
    "source_id" UUID,

    CONSTRAINT "estimate_line_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "design_dossier_source_id_key" ON "design_dossier"("source_id");

-- CreateIndex
CREATE UNIQUE INDEX "design_dossier_project_code_code_key" ON "design_dossier"("project_code", "code");

-- CreateIndex
CREATE UNIQUE INDEX "design_rev_source_id_key" ON "design_rev"("source_id");

-- CreateIndex
CREATE UNIQUE INDEX "design_rev_dossier_id_seq_key" ON "design_rev"("dossier_id", "seq");

-- CreateIndex
CREATE UNIQUE INDEX "design_handover_item_source_id_key" ON "design_handover_item"("source_id");

-- CreateIndex
CREATE INDEX "design_handover_item_project_code_seq_idx" ON "design_handover_item"("project_code", "seq");

-- CreateIndex
CREATE UNIQUE INDEX "bim_model_source_id_key" ON "bim_model"("source_id");

-- CreateIndex
CREATE UNIQUE INDEX "bim_qty_summary_model_id_read_code_row_no_key" ON "bim_qty_summary"("model_id", "read_code", "row_no");

-- CreateIndex
CREATE UNIQUE INDEX "price_book_code_key" ON "price_book"("code");

-- CreateIndex
CREATE UNIQUE INDEX "price_book_source_id_key" ON "price_book"("source_id");

-- CreateIndex
CREATE UNIQUE INDEX "resource_price_book_id_code_key" ON "resource_price"("book_id", "code");

-- CreateIndex
CREATE UNIQUE INDEX "norm_item_book_id_code_key" ON "norm_item"("book_id", "code");

-- CreateIndex
CREATE INDEX "norm_consumption_norm_id_idx" ON "norm_consumption"("norm_id");

-- CreateIndex
CREATE UNIQUE INDEX "mapping_rule_set_source_id_key" ON "mapping_rule_set"("source_id");

-- CreateIndex
CREATE UNIQUE INDEX "mapping_rule_set_code_version_key" ON "mapping_rule_set"("code", "version");

-- CreateIndex
CREATE UNIQUE INDEX "mapping_rule_source_id_key" ON "mapping_rule"("source_id");

-- CreateIndex
CREATE UNIQUE INDEX "mapping_rule_set_id_code_key" ON "mapping_rule"("set_id", "code");

-- CreateIndex
CREATE UNIQUE INDEX "mapping_rule_target_source_id_key" ON "mapping_rule_target"("source_id");

-- CreateIndex
CREATE UNIQUE INDEX "estimate_source_id_key" ON "estimate"("source_id");

-- CreateIndex
CREATE UNIQUE INDEX "estimate_project_code_code_version_key" ON "estimate"("project_code", "code", "version");

-- CreateIndex
CREATE UNIQUE INDEX "estimate_section_source_id_key" ON "estimate_section"("source_id");

-- CreateIndex
CREATE UNIQUE INDEX "estimate_line_source_id_key" ON "estimate_line"("source_id");

-- CreateIndex
CREATE INDEX "estimate_line_estimate_id_line_no_idx" ON "estimate_line"("estimate_id", "line_no");

-- CreateIndex
CREATE UNIQUE INDEX "drawing_source_id_key" ON "drawing"("source_id");

-- AddForeignKey
ALTER TABLE "design_dossier" ADD CONSTRAINT "design_dossier_project_code_fkey" FOREIGN KEY ("project_code") REFERENCES "project"("code") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "design_rev" ADD CONSTRAINT "design_rev_dossier_id_fkey" FOREIGN KEY ("dossier_id") REFERENCES "design_dossier"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "design_handover_item" ADD CONSTRAINT "design_handover_item_project_code_fkey" FOREIGN KEY ("project_code") REFERENCES "project"("code") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "design_brief" ADD CONSTRAINT "design_brief_project_code_fkey" FOREIGN KEY ("project_code") REFERENCES "project"("code") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "bim_model" ADD CONSTRAINT "bim_model_project_code_fkey" FOREIGN KEY ("project_code") REFERENCES "project"("code") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "bim_qty_summary" ADD CONSTRAINT "bim_qty_summary_model_id_fkey" FOREIGN KEY ("model_id") REFERENCES "bim_model"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "resource_price" ADD CONSTRAINT "resource_price_book_id_fkey" FOREIGN KEY ("book_id") REFERENCES "price_book"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "norm_item" ADD CONSTRAINT "norm_item_book_id_fkey" FOREIGN KEY ("book_id") REFERENCES "price_book"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "norm_consumption" ADD CONSTRAINT "norm_consumption_norm_id_fkey" FOREIGN KEY ("norm_id") REFERENCES "norm_item"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "cost_rate" ADD CONSTRAINT "cost_rate_book_id_fkey" FOREIGN KEY ("book_id") REFERENCES "price_book"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "mapping_rule" ADD CONSTRAINT "mapping_rule_set_id_fkey" FOREIGN KEY ("set_id") REFERENCES "mapping_rule_set"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "mapping_rule_target" ADD CONSTRAINT "mapping_rule_target_rule_id_fkey" FOREIGN KEY ("rule_id") REFERENCES "mapping_rule"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "estimate" ADD CONSTRAINT "estimate_project_code_fkey" FOREIGN KEY ("project_code") REFERENCES "project"("code") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "estimate_section" ADD CONSTRAINT "estimate_section_estimate_id_fkey" FOREIGN KEY ("estimate_id") REFERENCES "estimate"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "estimate_line" ADD CONSTRAINT "estimate_line_estimate_id_fkey" FOREIGN KEY ("estimate_id") REFERENCES "estimate"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "estimate_line" ADD CONSTRAINT "estimate_line_section_id_fkey" FOREIGN KEY ("section_id") REFERENCES "estimate_section"("id") ON DELETE SET NULL ON UPDATE CASCADE;


-- KTKH prepares estimates, the GDDA and the Giám đốc Khối approve them.
UPDATE "position" SET "permissions" = array_append("permissions", 'pm.estimate') WHERE "code" IN ('HOME-PMO-01', 'HOME-PMO-04') AND NOT ('pm.estimate' = ANY("permissions"));
UPDATE "position" SET "permissions" = array_append("permissions", 'pm.estimate.approve') WHERE "code" IN ('HOME-PMO-01', 'HOME-BOD-01') AND NOT ('pm.estimate.approve' = ANY("permissions"));
