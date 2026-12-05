-- Price build-up and placement of a unit, as the Khối's «Danh mục sản phẩm/căn hộ» keeps them.
ALTER TABLE "sale_unit"
  ADD COLUMN "base_price" DECIMAL(18,0),
  ADD COLUMN "pretax" DECIMAL(18,0),
  ADD COLUMN "vat_pct" DECIMAL(5,2),
  ADD COLUMN "tax_amount" DECIMAL(18,0),
  ADD COLUMN "price_net" DECIMAL(18,0),
  ADD COLUMN "maint_fee" DECIMAL(18,0),
  ADD COLUMN "finish_value" DECIMAL(18,0),
  ADD COLUMN "total_price" DECIMAL(18,0),
  ADD COLUMN "position" TEXT NOT NULL DEFAULT '',
  ADD COLUMN "door_dir" TEXT NOT NULL DEFAULT '',
  ADD COLUMN "balcony_dir" TEXT NOT NULL DEFAULT '',
  ADD COLUMN "handover_plan" TEXT NOT NULL DEFAULT '',
  ADD COLUMN "activated" BOOLEAN NOT NULL DEFAULT false;
