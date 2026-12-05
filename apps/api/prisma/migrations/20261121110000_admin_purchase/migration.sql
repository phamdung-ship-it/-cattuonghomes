-- CreateEnum
CREATE TYPE "PurchaseState" AS ENUM ('DRAFT', 'PENDING', 'APPROVED', 'SENT', 'ORDERED', 'RECEIVED', 'BILLED', 'CANCELLED');

-- CreateTable
CREATE TABLE "purchase" (
    "id" UUID NOT NULL,
    "code" TEXT NOT NULL,
    "department_code" TEXT,
    "budget_line_id" UUID,
    "reason" TEXT NOT NULL,
    "needed_by" DATE NOT NULL,
    "amount" DECIMAL(18,0) NOT NULL,
    "state" "PurchaseState" NOT NULL DEFAULT 'DRAFT',
    "request_id" UUID,
    "approved_at" TIMESTAMP(3),
    "procure_ref" TEXT NOT NULL DEFAULT '',
    "sent_at" TIMESTAMP(3),
    "sent_by" UUID,
    "order_no" TEXT NOT NULL DEFAULT '',
    "supplier" TEXT NOT NULL DEFAULT '',
    "supplier_tax_code" TEXT NOT NULL DEFAULT '',
    "order_amount" DECIMAL(18,0),
    "quotes" INTEGER,
    "ordered_on" DATE,
    "ordered_by" UUID,
    "received_on" DATE,
    "received_by" UUID,
    "receipt_ok" BOOLEAN,
    "receipt_note" TEXT NOT NULL DEFAULT '',
    "spend_id" UUID,
    "created_by" UUID NOT NULL,
    "search" TEXT NOT NULL DEFAULT '',
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "purchase_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "purchase_line" (
    "id" UUID NOT NULL,
    "purchase_id" UUID NOT NULL,
    "item" TEXT NOT NULL,
    "unit" TEXT NOT NULL,
    "qty" DECIMAL(14,2) NOT NULL,
    "price" DECIMAL(18,0) NOT NULL,
    "note" TEXT NOT NULL DEFAULT '',
    "sort_order" INTEGER NOT NULL DEFAULT 0,

    CONSTRAINT "purchase_line_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "supplier_rating" (
    "id" UUID NOT NULL,
    "purchase_id" UUID NOT NULL,
    "supplier" TEXT NOT NULL,
    "tax_code" TEXT NOT NULL DEFAULT '',
    "quality" INTEGER NOT NULL,
    "delivery" INTEGER NOT NULL,
    "price" INTEGER NOT NULL,
    "note" TEXT NOT NULL DEFAULT '',
    "by_id" UUID NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "supplier_rating_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "purchase_code_key" ON "purchase"("code");

-- CreateIndex
CREATE INDEX "purchase_state_idx" ON "purchase"("state");

-- CreateIndex
CREATE INDEX "purchase_created_by_idx" ON "purchase"("created_by");

-- CreateIndex
CREATE UNIQUE INDEX "supplier_rating_purchase_id_key" ON "supplier_rating"("purchase_id");

-- CreateIndex
CREATE INDEX "supplier_rating_tax_code_idx" ON "supplier_rating"("tax_code");

-- AddForeignKey
ALTER TABLE "purchase_line" ADD CONSTRAINT "purchase_line_purchase_id_fkey" FOREIGN KEY ("purchase_id") REFERENCES "purchase"("id") ON DELETE CASCADE ON UPDATE CASCADE;


-- QT-HC-02: ADM-03 buys through CTG-PROCURE, ADM-01 owns the process.
UPDATE "position" SET permissions = array_append(permissions, 'ops.purchase') WHERE code IN ('HOME-ADM-01', 'HOME-ADM-03') AND NOT ('ops.purchase' = ANY(permissions));
