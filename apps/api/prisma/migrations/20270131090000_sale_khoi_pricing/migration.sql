-- The Khối's sale policies as price lists: their rounded after-VAT price, maintenance fee and finishing value per unit,
-- policies scoped to their units, bookings priced that way, HĐMB converting an HĐV, and the finishing schedule.
ALTER TABLE "sale_price_item" ADD COLUMN "total" DECIMAL(18,0), ADD COLUMN "maint_fee" DECIMAL(18,0), ADD COLUMN "finish_value" DECIMAL(18,0);
ALTER TABLE "sale_policy" ADD COLUMN "unit_ids" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[];
ALTER TABLE "sale_booking" ADD COLUMN "total" DECIMAL(18,0), ADD COLUMN "maint_fee" DECIMAL(18,0) NOT NULL DEFAULT 0;
ALTER TABLE "sale_contract" ADD COLUMN "prev_id" UUID;
ALTER TABLE "sale_finish_contract" ADD COLUMN "schedule" JSONB NOT NULL DEFAULT '[]';
