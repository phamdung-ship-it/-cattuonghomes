-- The lot's contractor is read from its signed contract from now on.
ALTER TABLE "lot" DROP COLUMN "contractor";

-- CreateEnum
CREATE TYPE "ContractKind" AS ENUM ('CONSTRUCTION', 'CONSULTING', 'INSPECTION', 'OTHER');

-- CreateEnum
CREATE TYPE "ContractPrice" AS ENUM ('LUMP_SUM', 'FIXED_UNIT', 'ADJUSTED_UNIT', 'TIME_BASED');

-- CreateEnum
CREATE TYPE "ContractStatus" AS ENUM ('DRAFT', 'ACTIVE', 'CLOSED');

-- CreateEnum
CREATE TYPE "BondKind" AS ENUM ('PERFORMANCE', 'ADVANCE', 'WARRANTY', 'INSURANCE');

-- CreateTable
CREATE TABLE "contract" (
    "id" UUID NOT NULL,
    "project_code" TEXT NOT NULL,
    "lot_code" TEXT,
    "number" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "kind" "ContractKind" NOT NULL DEFAULT 'CONSTRUCTION',
    "contractor" TEXT NOT NULL,
    "value" DECIMAL(18,0) NOT NULL,
    "price_type" "ContractPrice" NOT NULL DEFAULT 'LUMP_SUM',
    "advance_rate" DECIMAL(5,2),
    "recovery_rate" DECIMAL(5,2),
    "retention_rate" DECIMAL(5,2),
    "max_pay_rate" DECIMAL(5,2),
    "payment_terms" TEXT NOT NULL DEFAULT '',
    "late_penalty" TEXT NOT NULL DEFAULT '',
    "signed_on" DATE,
    "starts_on" DATE,
    "ends_on" DATE,
    "status" "ContractStatus" NOT NULL DEFAULT 'DRAFT',
    "note" TEXT NOT NULL DEFAULT '',
    "search" TEXT NOT NULL DEFAULT '',
    "created_by_id" UUID,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "contract_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "contract_bond" (
    "id" UUID NOT NULL,
    "contract_id" UUID NOT NULL,
    "kind" "BondKind" NOT NULL,
    "number" TEXT NOT NULL DEFAULT '',
    "issuer" TEXT NOT NULL DEFAULT '',
    "amount" DECIMAL(18,0),
    "expires_on" DATE NOT NULL,

    CONSTRAINT "contract_bond_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "contract_project_code_lot_code_idx" ON "contract"("project_code", "lot_code");

-- CreateIndex
CREATE UNIQUE INDEX "contract_project_code_number_key" ON "contract"("project_code", "number");

-- CreateIndex
CREATE INDEX "contract_bond_expires_on_idx" ON "contract_bond"("expires_on");

-- AddForeignKey
ALTER TABLE "contract" ADD CONSTRAINT "contract_project_code_fkey" FOREIGN KEY ("project_code") REFERENCES "project"("code") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "contract_bond" ADD CONSTRAINT "contract_bond_contract_id_fkey" FOREIGN KEY ("contract_id") REFERENCES "contract"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- PMO-04 owns MD-07; PMO-01 too. Prices stay away from outsourced supervisors and contractors (spec 2).
UPDATE "position" SET "permissions" = array_append("permissions", 'pm.contracts')
WHERE "code" IN ('HOME-PMO-01', 'HOME-PMO-04') AND NOT ('pm.contracts' = ANY("permissions"));
UPDATE "position" SET "permissions" = array_append("permissions", 'pm.contracts.view')
WHERE "code" IN ('HOME-BOD-01', 'HOME-PMO-01', 'HOME-PMO-02', 'HOME-PMO-03', 'HOME-PMO-04', 'HOME-PMO-05', 'HOME-PMO-06', 'HOME-PMO-07', 'HOME-FIN-01') AND NOT ('pm.contracts.view' = ANY("permissions"));
