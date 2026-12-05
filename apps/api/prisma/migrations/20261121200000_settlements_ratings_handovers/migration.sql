-- CreateEnum
CREATE TYPE "SettlementStatus" AS ENUM ('DRAFT', 'PENDING', 'APPROVED', 'REJECTED');

-- CreateTable
CREATE TABLE "contract_settlement" (
    "id" UUID NOT NULL,
    "contract_id" UUID NOT NULL,
    "works" DECIMAL(18,0) NOT NULL,
    "penalty" DECIMAL(18,0) NOT NULL,
    "extra_penalty" DECIMAL(18,0) NOT NULL DEFAULT 0,
    "paid" DECIMAL(18,0) NOT NULL,
    "retention" DECIMAL(18,0) NOT NULL,
    "balance" DECIMAL(18,0) NOT NULL,
    "lines" JSONB NOT NULL DEFAULT '[]',
    "note" TEXT NOT NULL DEFAULT '',
    "status" "SettlementStatus" NOT NULL DEFAULT 'DRAFT',
    "request_id" UUID,
    "created_by_id" UUID NOT NULL,
    "approved_at" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "contract_settlement_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "project_settlement" (
    "project_code" TEXT NOT NULL,
    "groups" JSONB NOT NULL DEFAULT '[]',
    "contracts" DECIMAL(18,0) NOT NULL,
    "others" DECIMAL(18,0) NOT NULL,
    "total" DECIMAL(18,0) NOT NULL,
    "note" TEXT NOT NULL DEFAULT '',
    "status" "SettlementStatus" NOT NULL DEFAULT 'DRAFT',
    "request_id" UUID,
    "created_by_id" UUID NOT NULL,
    "approved_at" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "project_settlement_pkey" PRIMARY KEY ("project_code")
);

-- CreateTable
CREATE TABLE "contractor_rating" (
    "id" UUID NOT NULL,
    "project_code" TEXT NOT NULL,
    "contractor" TEXT NOT NULL,
    "period" TEXT NOT NULL,
    "figures" JSONB NOT NULL,
    "score" INTEGER NOT NULL,
    "grade" TEXT NOT NULL,
    "note" TEXT NOT NULL DEFAULT '',
    "confirmed_by_id" UUID NOT NULL,
    "confirmed_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "contractor_rating_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "infra_handover" (
    "id" UUID NOT NULL,
    "project_code" TEXT NOT NULL,
    "number" INTEGER NOT NULL,
    "title" TEXT NOT NULL,
    "lot_codes" TEXT[],
    "recipient" TEXT NOT NULL,
    "papers" JSONB NOT NULL DEFAULT '[]',
    "status" "SettlementStatus" NOT NULL DEFAULT 'DRAFT',
    "request_id" UUID,
    "handed_on" DATE,
    "created_by_id" UUID NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "infra_handover_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "contract_settlement_contract_id_key" ON "contract_settlement"("contract_id");

-- CreateIndex
CREATE UNIQUE INDEX "contractor_rating_project_code_contractor_period_key" ON "contractor_rating"("project_code", "contractor", "period");

-- CreateIndex
CREATE UNIQUE INDEX "infra_handover_project_code_number_key" ON "infra_handover"("project_code", "number");

-- AddForeignKey
ALTER TABLE "contract_settlement" ADD CONSTRAINT "contract_settlement_contract_id_fkey" FOREIGN KEY ("contract_id") REFERENCES "contract"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "project_settlement" ADD CONSTRAINT "project_settlement_project_code_fkey" FOREIGN KEY ("project_code") REFERENCES "project"("code") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "contractor_rating" ADD CONSTRAINT "contractor_rating_project_code_fkey" FOREIGN KEY ("project_code") REFERENCES "project"("code") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "infra_handover" ADD CONSTRAINT "infra_handover_project_code_fkey" FOREIGN KEY ("project_code") REFERENCES "project"("code") ON DELETE CASCADE ON UPDATE CASCADE;

