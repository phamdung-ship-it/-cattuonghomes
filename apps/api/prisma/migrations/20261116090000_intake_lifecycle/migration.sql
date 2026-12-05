-- Spec 16 (papers are the only input), the lot life cycle, rule NT-01 on lots and the contract rules of 17.3.
-- CreateEnum
CREATE TYPE "IntakeStatus" AS ENUM ('QUEUED', 'READING', 'WAITING', 'FILED', 'UNCLASSIFIED', 'DUPLICATE', 'DRAFT', 'FAILED');

-- AlterEnum
ALTER TYPE "ContractStatus" ADD VALUE 'SUSPENDED';

-- AlterTable
ALTER TABLE "contract" ADD COLUMN     "appendix_value" DECIMAL(18,0),
ADD COLUMN     "disputed" DECIMAL(18,0),
ADD COLUMN     "paid" DECIMAL(18,0) NOT NULL DEFAULT 0,
ADD COLUMN     "resolve_by" DATE,
ADD COLUMN     "settled_value" DECIMAL(18,0),
ADD COLUMN     "source_document_id" UUID,
ALTER COLUMN "number" DROP NOT NULL;

-- AlterTable
ALTER TABLE "lot" ADD COLUMN     "plan_decided_on" DATE,
ADD COLUMN     "plan_decision_ref" TEXT;

-- AlterTable
ALTER TABLE "project" ADD COLUMN     "clearance" JSONB NOT NULL DEFAULT '[]',
ADD COLUMN     "cost_breakdown" JSONB NOT NULL DEFAULT '[]';

-- CreateTable
CREATE TABLE "legal_document" (
    "id" UUID NOT NULL,
    "project_code" TEXT NOT NULL,
    "issued_on" DATE,
    "date_text" TEXT NOT NULL DEFAULT '',
    "number" TEXT NOT NULL DEFAULT '',
    "title" TEXT NOT NULL,
    "issuer" TEXT NOT NULL DEFAULT '',
    "status" TEXT NOT NULL DEFAULT '',
    "document_id" UUID,
    "sort_order" INTEGER NOT NULL DEFAULT 0,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "legal_document_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "lot_step" (
    "project_code" TEXT NOT NULL,
    "lot_code" TEXT NOT NULL,
    "code" TEXT NOT NULL,
    "document_id" UUID,
    "closed_on" DATE NOT NULL,
    "closed_by" UUID,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "lot_step_pkey" PRIMARY KEY ("project_code","lot_code","code")
);

-- CreateTable
CREATE TABLE "intake_item" (
    "id" UUID NOT NULL,
    "project_code" TEXT NOT NULL,
    "document_id" UUID NOT NULL,
    "hint" TEXT NOT NULL DEFAULT '',
    "status" "IntakeStatus" NOT NULL DEFAULT 'QUEUED',
    "doc_type" TEXT,
    "confidence" DOUBLE PRECISION,
    "result" JSONB NOT NULL DEFAULT '{}',
    "reasons" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "models" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "usage" JSONB NOT NULL DEFAULT '{}',
    "error" TEXT,
    "attempts" INTEGER NOT NULL DEFAULT 0,
    "corrections" JSONB NOT NULL DEFAULT '{}',
    "confirmed_by" UUID,
    "confirmed_at" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "intake_item_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "legal_document_project_code_issued_on_idx" ON "legal_document"("project_code", "issued_on");

-- CreateIndex
CREATE UNIQUE INDEX "intake_item_document_id_key" ON "intake_item"("document_id");

-- CreateIndex
CREATE INDEX "intake_item_project_code_status_idx" ON "intake_item"("project_code", "status");

-- CreateIndex
CREATE INDEX "intake_item_status_created_at_idx" ON "intake_item"("status", "created_at");

-- AddForeignKey
ALTER TABLE "legal_document" ADD CONSTRAINT "legal_document_project_code_fkey" FOREIGN KEY ("project_code") REFERENCES "project"("code") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "intake_item" ADD CONSTRAINT "intake_item_project_code_fkey" FOREIGN KEY ("project_code") REFERENCES "project"("code") ON DELETE CASCADE ON UPDATE CASCADE;


-- Confirming what the reader took from a paper: the project managers and accountants who own the data.
UPDATE "position" SET "permissions" = array_append("permissions", 'pm.intake')
WHERE "code" IN ('HOME-PMO-01', 'HOME-PMO-02', 'HOME-PMO-03', 'HOME-PMO-04', 'HOME-FIN-01', 'HOME-FIN-02')
  AND NOT ('pm.intake' = ANY("permissions"));
