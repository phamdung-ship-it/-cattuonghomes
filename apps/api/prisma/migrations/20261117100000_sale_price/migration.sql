-- CreateEnum
CREATE TYPE "SalePriceKind" AS ENUM ('PROPOSED', 'SETTLED');

-- CreateTable
CREATE TABLE "sale_price" (
    "project_code" TEXT NOT NULL,
    "kind" "SalePriceKind" NOT NULL,
    "route" TEXT NOT NULL DEFAULT 'A',
    "costs" JSONB NOT NULL DEFAULT '[]',
    "profit_rate" DECIMAL(5,2) NOT NULL DEFAULT 10,
    "sale_area" DECIMAL(14,2) NOT NULL,
    "vat_rate" DECIMAL(5,2) NOT NULL DEFAULT 5,
    "note" TEXT NOT NULL DEFAULT '',
    "updated_by" UUID,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "sale_price_pkey" PRIMARY KEY ("project_code","kind")
);

-- AddForeignKey
ALTER TABLE "sale_price" ADD CONSTRAINT "sale_price_project_code_fkey" FOREIGN KEY ("project_code") REFERENCES "project"("code") ON DELETE RESTRICT ON UPDATE CASCADE;

