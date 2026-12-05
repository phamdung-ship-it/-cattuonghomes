-- Units that came with the debt workbooks have no price build-up and are not in the Khối's app; a unit entered later is never one of them.
ALTER TABLE "sale_unit" ADD COLUMN "from_ledger" BOOLEAN NOT NULL DEFAULT false;
UPDATE "sale_unit" SET "from_ledger" = true WHERE "total_price" IS NULL AND "project_code" IN ('06', '07');
