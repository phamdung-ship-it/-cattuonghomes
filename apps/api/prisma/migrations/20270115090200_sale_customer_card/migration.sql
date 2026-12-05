-- Customer card fields of the Khối's «Danh mục khách hàng».
ALTER TABLE "sale_customer"
  ADD COLUMN "interest_project" TEXT,
  ADD COLUMN "needs" TEXT NOT NULL DEFAULT '',
  ADD COLUMN "budget" DECIMAL(18,0),
  ADD COLUMN "noxh_group" TEXT NOT NULL DEFAULT '',
  ADD COLUMN "owner_id" UUID,
  ADD COLUMN "stage" TEXT NOT NULL DEFAULT 'NEW';
