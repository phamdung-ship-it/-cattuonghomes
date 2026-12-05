-- CreateEnum
CREATE TYPE "RfiStatus" AS ENUM ('OPEN', 'ANSWERED', 'CLOSED');

-- CreateEnum
CREATE TYPE "DesignChangeStatus" AS ENUM ('DRAFT', 'PENDING', 'APPROVED', 'REJECTED');

-- CreateEnum
CREATE TYPE "AppendixStatus" AS ENUM ('DRAFT', 'PENDING', 'APPROVED', 'REJECTED', 'SIGNED');

-- CreateTable
CREATE TABLE "rfi" (
    "id" UUID NOT NULL,
    "project_code" TEXT NOT NULL,
    "number" INTEGER NOT NULL,
    "lot_code" TEXT,
    "drawing_id" UUID,
    "question" TEXT NOT NULL,
    "asked_by" TEXT NOT NULL,
    "answerer" TEXT NOT NULL,
    "due_on" DATE NOT NULL,
    "answer" TEXT NOT NULL DEFAULT '',
    "answered_by_id" UUID,
    "answered_at" TIMESTAMP(3),
    "status" "RfiStatus" NOT NULL DEFAULT 'OPEN',
    "closed_by_id" UUID,
    "closed_at" TIMESTAMP(3),
    "created_by_id" UUID NOT NULL,
    "search" TEXT NOT NULL DEFAULT '',
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "rfi_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "design_change" (
    "id" UUID NOT NULL,
    "project_code" TEXT NOT NULL,
    "number" INTEGER NOT NULL,
    "lot_code" TEXT,
    "title" TEXT NOT NULL,
    "reason" TEXT NOT NULL DEFAULT '',
    "drawing_ids" UUID[] DEFAULT ARRAY[]::UUID[],
    "cost_impact" DECIMAL(18,0) NOT NULL DEFAULT 0,
    "schedule_days" INTEGER NOT NULL DEFAULT 0,
    "beyond_appraised" BOOLEAN NOT NULL DEFAULT false,
    "beyond_note" TEXT NOT NULL DEFAULT '',
    "status" "DesignChangeStatus" NOT NULL DEFAULT 'DRAFT',
    "request_id" UUID,
    "created_by_id" UUID NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "design_change_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "contract_appendix" (
    "id" UUID NOT NULL,
    "contract_id" UUID NOT NULL,
    "design_change_id" UUID,
    "number" TEXT NOT NULL,
    "value" DECIMAL(18,0) NOT NULL,
    "content" TEXT NOT NULL DEFAULT '',
    "status" "AppendixStatus" NOT NULL DEFAULT 'DRAFT',
    "request_id" UUID,
    "signed_on" DATE,
    "created_by_id" UUID NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "contract_appendix_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "rfi_project_code_number_key" ON "rfi"("project_code", "number");

-- CreateIndex
CREATE UNIQUE INDEX "design_change_project_code_number_key" ON "design_change"("project_code", "number");

-- CreateIndex
CREATE UNIQUE INDEX "contract_appendix_contract_id_number_key" ON "contract_appendix"("contract_id", "number");

-- AddForeignKey
ALTER TABLE "rfi" ADD CONSTRAINT "rfi_project_code_fkey" FOREIGN KEY ("project_code") REFERENCES "project"("code") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "rfi" ADD CONSTRAINT "rfi_drawing_id_fkey" FOREIGN KEY ("drawing_id") REFERENCES "drawing"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "design_change" ADD CONSTRAINT "design_change_project_code_fkey" FOREIGN KEY ("project_code") REFERENCES "project"("code") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "contract_appendix" ADD CONSTRAINT "contract_appendix_contract_id_fkey" FOREIGN KEY ("contract_id") REFERENCES "contract"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "contract_appendix" ADD CONSTRAINT "contract_appendix_design_change_id_fkey" FOREIGN KEY ("design_change_id") REFERENCES "design_change"("id") ON DELETE SET NULL ON UPDATE CASCADE;
