-- CreateEnum
CREATE TYPE "SaleOwner" AS ENUM ('BLOCK', 'BAN');

-- CreateEnum
CREATE TYPE "SaleLegalLevel" AS ENUM ('READY', 'READY_NOTED', 'NOT_READY');

-- AlterTable
ALTER TABLE "sale_booking" ADD COLUMN     "discount_approved_at" TIMESTAMP(3),
ADD COLUMN     "extend_request_id" UUID,
ADD COLUMN     "extended" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "sign_by" DATE,
ADD COLUMN     "sign_extended" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "sign_request_id" UUID;

-- AlterTable
ALTER TABLE "sale_contract" ADD COLUMN     "checklist" JSONB NOT NULL DEFAULT '{}';

-- AlterTable
ALTER TABLE "sale_price_item" ADD COLUMN     "floor" DECIMAL(18,0);

-- AlterTable
ALTER TABLE "sale_setting" ADD COLUMN     "bands" JSONB NOT NULL DEFAULT '{}',
ADD COLUMN     "contact_hours" INTEGER NOT NULL DEFAULT 24,
ADD COLUMN     "discount_hours" INTEGER NOT NULL DEFAULT 4,
ADD COLUMN     "discount_valid_days" INTEGER NOT NULL DEFAULT 7,
ADD COLUMN     "max_holds" INTEGER NOT NULL DEFAULT 2,
ADD COLUMN     "owner" "SaleOwner" NOT NULL DEFAULT 'BLOCK',
ADD COLUMN     "reclaim_days" INTEGER NOT NULL DEFAULT 30,
ADD COLUMN     "review_idle_days" INTEGER NOT NULL DEFAULT 90,
ADD COLUMN     "sign_days" INTEGER NOT NULL DEFAULT 15,
ADD COLUMN     "survey_photos" INTEGER NOT NULL DEFAULT 6,
ADD COLUMN     "work_from" INTEGER NOT NULL DEFAULT 8,
ADD COLUMN     "work_to" INTEGER NOT NULL DEFAULT 17;

-- AlterTable
ALTER TABLE "sale_unit" ADD COLUMN     "group" TEXT,
ADD COLUMN     "legal_at" TIMESTAMP(3),
ADD COLUMN     "legal_by_id" UUID,
ADD COLUMN     "legal_level" "SaleLegalLevel",
ADD COLUMN     "legal_note" TEXT NOT NULL DEFAULT '',
ADD COLUMN     "review_due" BOOLEAN NOT NULL DEFAULT false;

-- CreateTable
CREATE TABLE "sale_unit_cost" (
    "unit_id" UUID NOT NULL,
    "cost" DECIMAL(18,0) NOT NULL,
    "note" TEXT NOT NULL DEFAULT '',
    "updated_by_id" UUID,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "sale_unit_cost_pkey" PRIMARY KEY ("unit_id")
);

-- CreateTable
CREATE TABLE "sale_unit_survey" (
    "id" UUID NOT NULL,
    "unit_id" UUID NOT NULL,
    "surveyed_on" DATE NOT NULL,
    "occupancy" TEXT NOT NULL,
    "occupant" TEXT NOT NULL DEFAULT '',
    "damage" TEXT NOT NULL DEFAULT '',
    "electricity" DECIMAL(12,1),
    "water" DECIMAL(12,1),
    "note" TEXT NOT NULL DEFAULT '',
    "created_by_id" UUID NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "sale_unit_survey_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "sale_stock_handover" (
    "id" UUID NOT NULL,
    "code" TEXT NOT NULL,
    "project_code" TEXT NOT NULL,
    "handed_on" DATE NOT NULL,
    "decision_no" TEXT NOT NULL DEFAULT '',
    "from_party" TEXT NOT NULL DEFAULT '',
    "unit_count" INTEGER NOT NULL DEFAULT 0,
    "missing" JSONB NOT NULL DEFAULT '[]',
    "note" TEXT NOT NULL DEFAULT '',
    "created_by_id" UUID NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "sale_stock_handover_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "sale_termination" (
    "id" UUID NOT NULL,
    "code" TEXT NOT NULL,
    "project_code" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "booking_id" UUID,
    "contract_id" UUID,
    "unit_id" UUID NOT NULL,
    "reason" TEXT NOT NULL,
    "retention" TEXT NOT NULL DEFAULT '',
    "paid" DECIMAL(18,0) NOT NULL DEFAULT 0,
    "penalty" DECIMAL(18,0) NOT NULL DEFAULT 0,
    "waived" DECIMAL(18,0) NOT NULL DEFAULT 0,
    "refund" DECIMAL(18,0) NOT NULL DEFAULT 0,
    "legal_opinion" TEXT NOT NULL DEFAULT '',
    "legal_by_id" UUID,
    "legal_at" TIMESTAMP(3),
    "sheet_by_id" UUID,
    "sheet_at" TIMESTAMP(3),
    "status" TEXT NOT NULL DEFAULT 'DRAFT',
    "approval_request_id" UUID,
    "signed_on" DATE,
    "refund_on" DATE,
    "refund_ref" TEXT NOT NULL DEFAULT '',
    "refund_by_id" UUID,
    "created_by_id" UUID NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "sale_termination_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "sale_unit_survey_unit_id_idx" ON "sale_unit_survey"("unit_id");

-- CreateIndex
CREATE UNIQUE INDEX "sale_stock_handover_code_key" ON "sale_stock_handover"("code");

-- CreateIndex
CREATE INDEX "sale_stock_handover_project_code_idx" ON "sale_stock_handover"("project_code");

-- CreateIndex
CREATE UNIQUE INDEX "sale_termination_code_key" ON "sale_termination"("code");

-- CreateIndex
CREATE INDEX "sale_termination_project_code_status_idx" ON "sale_termination"("project_code", "status");

-- AddForeignKey
ALTER TABLE "sale_unit_cost" ADD CONSTRAINT "sale_unit_cost_unit_id_fkey" FOREIGN KEY ("unit_id") REFERENCES "sale_unit"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "sale_unit_survey" ADD CONSTRAINT "sale_unit_survey_unit_id_fkey" FOREIGN KEY ("unit_id") REFERENCES "sale_unit"("id") ON DELETE CASCADE ON UPDATE CASCADE;


-- The Ban Dự án Kinh doanh 2027 and its seats. Positions are seeded only into an empty database, so a running one gets them here.
INSERT INTO "department" ("code", "name", "sort_order") VALUES ('BKD', 'Ban Dự án Kinh doanh', 6) ON CONFLICT DO NOTHING;
INSERT INTO "position" ("code", "title", "department", "level", "reports_to", "sort_order", "permissions") VALUES
  ('HOME-BKD-01', 'Giám đốc Ban', 'BKD', 'L2', 'HOME-BOD-01', 18, ARRAY['sale.view', 'sale.products', 'sale.crm', 'sale.deal', 'sale.agents', 'sale.marketing', 'sale.care', 'sale.ban', 'sale.cost', 'sale.survey']),
  ('HOME-BKD-02', 'Chuyên viên truyền thông marketing', 'BKD', 'L3', 'HOME-BKD-01', 19, ARRAY['sale.view', 'sale.crm', 'sale.marketing']),
  ('HOME-BKD-03', 'Quản lý kinh doanh tài sản cho thuê', 'BKD', 'L3', 'HOME-BKD-01', 20, ARRAY['sale.view', 'sale.crm', 'sale.survey']),
  ('HOME-BKD-04', 'Kế toán Ban', 'BKD', 'L3', 'HOME-BKD-01', 21, ARRAY['sale.view', 'sale.products', 'sale.cost', 'sale.confirm', 'sale.receipts']),
  ('HOME-BKD-05', 'Nhân viên tư vấn kinh doanh', 'BKD', 'L3', 'HOME-BKD-01', 22, ARRAY['sale.view', 'sale.crm', 'sale.deal', 'sale.survey']),
  ('HOME-BKD-06', 'Nhân viên chăm sóc khách hàng', 'BKD', 'L3', 'HOME-BKD-01', 23, ARRAY['sale.view', 'sale.crm', 'sale.care']),
  ('HOME-BKD-07', 'Chuyên viên làm sổ đỏ', 'BKD', 'L3', 'HOME-BKD-01', 24, ARRAY['sale.view', 'sale.care'])
ON CONFLICT DO NOTHING;
-- The CEO sees cost prices (BM-02).
UPDATE "position" SET "permissions" = array_append("permissions", 'sale.cost') WHERE "code" = 'HOME-BOD-01' AND NOT ('sale.cost' = ANY("permissions"));

-- The projects loaded from the Khối's debt and stock workbooks (sale/ledger.ts LEDGER_PROJECT) are the Ban's.
INSERT INTO "sale_setting" ("project_code", "owner", "contact_hours", "bands", "updated_at")
  SELECT "code", 'BAN', 2, '{"A": 2, "B": 3, "C": 2, "D": 5}', CURRENT_TIMESTAMP FROM "project" WHERE "code" IN ('01', '04', '05', '06', '07')
ON CONFLICT ("project_code") DO UPDATE SET "owner" = 'BAN', "contact_hours" = 2, "bands" = '{"A": 2, "B": 3, "C": 2, "D": 5}';
