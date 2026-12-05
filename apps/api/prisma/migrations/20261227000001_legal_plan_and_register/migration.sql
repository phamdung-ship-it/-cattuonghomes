-- CreateEnum
CREATE TYPE "LegalPlanStatus" AS ENUM ('TODO', 'PREPARING', 'FILED', 'DONE', 'SKIPPED');

-- CreateEnum
CREATE TYPE "LegalItemKind" AS ENUM ('DRAFT', 'INPUT', 'RESULT');

-- CreateEnum
CREATE TYPE "LegalExtensionStatus" AS ENUM ('PENDING', 'APPROVED', 'REJECTED', 'WITHDRAWN');

-- CreateEnum
CREATE TYPE "RegisterApproval" AS ENUM ('DRAFT', 'PENDING', 'APPROVED', 'RETURNED', 'CANCELLED');

-- AlterTable
ALTER TABLE "legal_procedure" ADD COLUMN     "papers" JSONB NOT NULL DEFAULT '[]';

-- CreateTable
CREATE TABLE "legal_plan_step" (
    "id" UUID NOT NULL,
    "project_code" TEXT NOT NULL,
    "phase" TEXT NOT NULL,
    "sheet" TEXT,
    "section" TEXT,
    "seq" TEXT,
    "name" TEXT NOT NULL,
    "sort_order" INTEGER NOT NULL DEFAULT 0,
    "procedure_code" TEXT,
    "agency" TEXT NOT NULL DEFAULT '',
    "prep_days" INTEGER NOT NULL DEFAULT 0,
    "proc_days" INTEGER NOT NULL DEFAULT 0,
    "workdays" BOOLEAN NOT NULL DEFAULT false,
    "plan_start" DATE,
    "plan_submit" DATE,
    "plan_end" DATE,
    "baseline_start" DATE,
    "baseline_end" DATE,
    "actual_start" DATE,
    "actual_submit" DATE,
    "actual_end" DATE,
    "status" "LegalPlanStatus" NOT NULL DEFAULT 'TODO',
    "owner_position" TEXT,
    "note" TEXT NOT NULL DEFAULT '',
    "issue_kind" TEXT,
    "issue_text" TEXT NOT NULL DEFAULT '',
    "issue_since" DATE,
    "fixed" BOOLEAN NOT NULL DEFAULT false,
    "source_id" UUID,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "legal_plan_step_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "legal_plan_dep" (
    "step_id" UUID NOT NULL,
    "depends_on_id" UUID NOT NULL,

    CONSTRAINT "legal_plan_dep_pkey" PRIMARY KEY ("step_id","depends_on_id")
);

-- CreateTable
CREATE TABLE "legal_plan_item" (
    "id" UUID NOT NULL,
    "step_id" UUID NOT NULL,
    "kind" "LegalItemKind" NOT NULL,
    "name" TEXT NOT NULL,
    "required" BOOLEAN NOT NULL DEFAULT true,
    "basis" TEXT NOT NULL DEFAULT '',
    "source" TEXT NOT NULL DEFAULT 'USER',
    "doc_kind" TEXT,
    "not_applicable" BOOLEAN NOT NULL DEFAULT false,
    "ref_text" TEXT NOT NULL DEFAULT '',
    "note" TEXT NOT NULL DEFAULT '',
    "sort_order" INTEGER NOT NULL DEFAULT 0,
    "done" BOOLEAN NOT NULL DEFAULT false,
    "done_at" TIMESTAMP(3),
    "done_by_id" UUID,
    "due_on" DATE,
    "supplement" BOOLEAN NOT NULL DEFAULT false,
    "reason" TEXT NOT NULL DEFAULT '',
    "requested_by" TEXT NOT NULL DEFAULT '',
    "start_on" DATE,
    "issue_kind" TEXT,
    "issue_text" TEXT NOT NULL DEFAULT '',
    "source_id" UUID,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "legal_plan_item_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "legal_extension" (
    "id" UUID NOT NULL,
    "project_code" TEXT NOT NULL,
    "step_id" UUID NOT NULL,
    "item_id" UUID,
    "old_due" DATE,
    "new_due" DATE NOT NULL,
    "reason" TEXT NOT NULL,
    "status" "LegalExtensionStatus" NOT NULL DEFAULT 'PENDING',
    "requested_by_id" UUID,
    "requested_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "decided_by_id" UUID,
    "decided_at" TIMESTAMP(3),
    "decision_note" TEXT NOT NULL DEFAULT '',
    "approved_due" DATE,
    "source_id" UUID,

    CONSTRAINT "legal_extension_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "legal_plan_lock" (
    "id" UUID NOT NULL,
    "project_code" TEXT NOT NULL,
    "locked_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "locked_by_id" UUID,
    "step_count" INTEGER NOT NULL,
    "finish" DATE,

    CONSTRAINT "legal_plan_lock_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "legal_plan_draft" (
    "id" UUID NOT NULL,
    "project_code" TEXT NOT NULL,
    "step_id" UUID,
    "item_id" UUID,
    "kind" TEXT NOT NULL,
    "number" TEXT NOT NULL DEFAULT '',
    "issuer" TEXT NOT NULL DEFAULT '',
    "unit" TEXT NOT NULL DEFAULT '',
    "place" TEXT NOT NULL DEFAULT '',
    "date_text" TEXT NOT NULL DEFAULT '',
    "subject" TEXT NOT NULL,
    "authority" TEXT NOT NULL DEFAULT '',
    "recipients" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "bases" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "body" TEXT NOT NULL DEFAULT '',
    "receivers" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "signer_title" TEXT NOT NULL DEFAULT '',
    "status" TEXT NOT NULL DEFAULT 'DRAFT',
    "version" INTEGER NOT NULL DEFAULT 1,
    "finalized_at" TIMESTAMP(3),
    "source_id" UUID,
    "created_by_id" UUID,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "legal_plan_draft_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "document_type" (
    "code" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "short_name" TEXT NOT NULL DEFAULT '',
    "sort_order" INTEGER NOT NULL DEFAULT 0,

    CONSTRAINT "document_type_pkey" PRIMARY KEY ("code")
);

-- CreateTable
CREATE TABLE "project_document" (
    "id" UUID NOT NULL,
    "project_code" TEXT NOT NULL,
    "code" TEXT NOT NULL,
    "root_id" UUID NOT NULL,
    "version" INTEGER NOT NULL DEFAULT 1,
    "current" BOOLEAN NOT NULL DEFAULT true,
    "doc_type" TEXT NOT NULL,
    "number" TEXT NOT NULL DEFAULT '',
    "issued_on" DATE,
    "received_on" DATE,
    "issuer" TEXT NOT NULL DEFAULT '',
    "issuer_temp" BOOLEAN NOT NULL DEFAULT false,
    "signer_title" TEXT NOT NULL DEFAULT '',
    "summary" TEXT NOT NULL,
    "doc_status" TEXT NOT NULL DEFAULT 'Còn hiệu lực',
    "valid_from" DATE,
    "valid_to" DATE,
    "phase" TEXT,
    "procedure_code" TEXT,
    "face_value" DECIMAL(18,0),
    "copy_kind" TEXT NOT NULL DEFAULT 'CHUA_CO',
    "unsigned" BOOLEAN NOT NULL DEFAULT false,
    "paper_location" TEXT NOT NULL DEFAULT '',
    "legal_register" BOOLEAN NOT NULL DEFAULT true,
    "reliability" TEXT NOT NULL DEFAULT 'NHAP_TRUC_TIEP',
    "approval" "RegisterApproval" NOT NULL DEFAULT 'DRAFT',
    "submitted_by_id" UUID,
    "decided_by_id" UUID,
    "decided_at" TIMESTAMP(3),
    "decision_note" TEXT NOT NULL DEFAULT '',
    "source" TEXT NOT NULL DEFAULT '',
    "source_file" TEXT NOT NULL DEFAULT '',
    "note" TEXT NOT NULL DEFAULT '',
    "search" TEXT NOT NULL DEFAULT '',
    "source_id" UUID,
    "created_by_id" UUID,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "project_document_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "project_document_basis" (
    "id" UUID NOT NULL,
    "document_id" UUID NOT NULL,
    "law_number" TEXT NOT NULL,
    "article" TEXT NOT NULL DEFAULT '',
    "exception" BOOLEAN NOT NULL DEFAULT false,

    CONSTRAINT "project_document_basis_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "project_document_link" (
    "id" UUID NOT NULL,
    "document_id" UUID NOT NULL,
    "target_kind" TEXT NOT NULL,
    "label" TEXT NOT NULL,
    "role" TEXT NOT NULL,
    "note" TEXT NOT NULL DEFAULT '',
    "source_id" UUID,

    CONSTRAINT "project_document_link_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "project_document_change" (
    "id" UUID NOT NULL,
    "document_id" UUID NOT NULL,
    "field" TEXT NOT NULL,
    "before" TEXT,
    "after" TEXT,
    "by_id" UUID,
    "at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "project_document_change_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "legal_plan_step_source_id_key" ON "legal_plan_step"("source_id");

-- CreateIndex
CREATE INDEX "legal_plan_step_project_code_sort_order_idx" ON "legal_plan_step"("project_code", "sort_order");

-- CreateIndex
CREATE INDEX "legal_plan_dep_depends_on_id_idx" ON "legal_plan_dep"("depends_on_id");

-- CreateIndex
CREATE UNIQUE INDEX "legal_plan_item_source_id_key" ON "legal_plan_item"("source_id");

-- CreateIndex
CREATE INDEX "legal_plan_item_step_id_sort_order_idx" ON "legal_plan_item"("step_id", "sort_order");

-- CreateIndex
CREATE UNIQUE INDEX "legal_extension_source_id_key" ON "legal_extension"("source_id");

-- CreateIndex
CREATE INDEX "legal_extension_project_code_status_idx" ON "legal_extension"("project_code", "status");

-- CreateIndex
CREATE INDEX "legal_plan_lock_project_code_locked_at_idx" ON "legal_plan_lock"("project_code", "locked_at");

-- CreateIndex
CREATE UNIQUE INDEX "legal_plan_draft_source_id_key" ON "legal_plan_draft"("source_id");

-- CreateIndex
CREATE INDEX "legal_plan_draft_project_code_updated_at_idx" ON "legal_plan_draft"("project_code", "updated_at");

-- CreateIndex
CREATE UNIQUE INDEX "project_document_source_id_key" ON "project_document"("source_id");

-- CreateIndex
CREATE INDEX "project_document_project_code_current_issued_on_idx" ON "project_document"("project_code", "current", "issued_on");

-- CreateIndex
CREATE INDEX "project_document_root_id_version_idx" ON "project_document"("root_id", "version");

-- CreateIndex
CREATE INDEX "project_document_basis_document_id_idx" ON "project_document_basis"("document_id");

-- CreateIndex
CREATE UNIQUE INDEX "project_document_link_source_id_key" ON "project_document_link"("source_id");

-- CreateIndex
CREATE INDEX "project_document_link_document_id_idx" ON "project_document_link"("document_id");

-- CreateIndex
CREATE INDEX "project_document_change_document_id_at_idx" ON "project_document_change"("document_id", "at");

-- AddForeignKey
ALTER TABLE "legal_plan_step" ADD CONSTRAINT "legal_plan_step_project_code_fkey" FOREIGN KEY ("project_code") REFERENCES "project"("code") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "legal_plan_step" ADD CONSTRAINT "legal_plan_step_procedure_code_fkey" FOREIGN KEY ("procedure_code") REFERENCES "legal_procedure"("code") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "legal_plan_dep" ADD CONSTRAINT "legal_plan_dep_step_id_fkey" FOREIGN KEY ("step_id") REFERENCES "legal_plan_step"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "legal_plan_dep" ADD CONSTRAINT "legal_plan_dep_depends_on_id_fkey" FOREIGN KEY ("depends_on_id") REFERENCES "legal_plan_step"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "legal_plan_item" ADD CONSTRAINT "legal_plan_item_step_id_fkey" FOREIGN KEY ("step_id") REFERENCES "legal_plan_step"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "legal_extension" ADD CONSTRAINT "legal_extension_project_code_fkey" FOREIGN KEY ("project_code") REFERENCES "project"("code") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "legal_extension" ADD CONSTRAINT "legal_extension_step_id_fkey" FOREIGN KEY ("step_id") REFERENCES "legal_plan_step"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "legal_extension" ADD CONSTRAINT "legal_extension_item_id_fkey" FOREIGN KEY ("item_id") REFERENCES "legal_plan_item"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "legal_plan_lock" ADD CONSTRAINT "legal_plan_lock_project_code_fkey" FOREIGN KEY ("project_code") REFERENCES "project"("code") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "legal_plan_draft" ADD CONSTRAINT "legal_plan_draft_project_code_fkey" FOREIGN KEY ("project_code") REFERENCES "project"("code") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "legal_plan_draft" ADD CONSTRAINT "legal_plan_draft_step_id_fkey" FOREIGN KEY ("step_id") REFERENCES "legal_plan_step"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "project_document" ADD CONSTRAINT "project_document_project_code_fkey" FOREIGN KEY ("project_code") REFERENCES "project"("code") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "project_document" ADD CONSTRAINT "project_document_doc_type_fkey" FOREIGN KEY ("doc_type") REFERENCES "document_type"("code") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "project_document_basis" ADD CONSTRAINT "project_document_basis_document_id_fkey" FOREIGN KEY ("document_id") REFERENCES "project_document"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "project_document_link" ADD CONSTRAINT "project_document_link_document_id_fkey" FOREIGN KEY ("document_id") REFERENCES "project_document"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "project_document_change" ADD CONSTRAINT "project_document_change_document_id_fkey" FOREIGN KEY ("document_id") REFERENCES "project_document"("id") ON DELETE CASCADE ON UPDATE CASCADE;


-- MD-08 of the Khối, so every server files under the same 21 types.
INSERT INTO "document_type" ("code", "name", "short_name", "sort_order") VALUES ('LVB-QD', 'Quyết định', '', 1),
  ('LVB-TB', 'Thông báo', '', 2),
  ('LVB-CV', 'Công văn, văn bản (gồm văn bản thỏa thuận, chấp thuận, xác nhận)', '', 3),
  ('LVB-TTR', 'Tờ trình', '', 4),
  ('LVB-BB', 'Biên bản', '', 5),
  ('LVB-KH', 'Kế hoạch', '', 6),
  ('LVB-PA', 'Phương án', '', 7),
  ('LVB-BC', 'Báo cáo', '', 8),
  ('LVB-NQ', 'Nghị quyết (HĐQT, ĐHĐCĐ)', '', 9),
  ('LVB-KL', 'Kết luận (thanh tra, kiểm tra)', '', 10),
  ('LVB-GUQ', 'Giấy ủy quyền', '', 11),
  ('LVB-GP', 'Giấy phép', '', 12),
  ('LVB-GCN', 'Giấy chứng nhận', '', 13),
  ('LVB-TM', 'Thư mời (thư mời thầu, thư mời chào giá)', '', 14),
  ('LVB-DON', 'Đơn, giấy đề nghị (đơn xin nhận thầu, đề nghị tạm ứng, thanh toán)', '', 15),
  ('LVB-HS', 'Hồ sơ (HSYC, HSĐX, hồ sơ quyết toán, hồ sơ năng lực)', '', 16),
  ('LVB-HD', 'Hợp đồng', '', 17),
  ('LVB-PLHD', 'Phụ lục hợp đồng', '', 18),
  ('LVB-TTH', 'Thỏa thuận (thỏa thuận liên danh, thỏa thuận khác)', '', 19),
  ('LVB-BL', 'Thư bảo lãnh', '', 20),
  ('LVB-HDON', 'Hóa đơn (GTGT, điện tử)', '', 21);

-- The Khối's LD and GDDA freeze the legal baseline, decide extensions and approve register records.
UPDATE "position" SET "permissions" = array_append("permissions", 'pm.legal.approve') WHERE "code" IN ('HOME-BOD-01', 'HOME-PMO-01') AND NOT ('pm.legal.approve' = ANY("permissions"));
