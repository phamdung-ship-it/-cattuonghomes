-- «Chính sách hoa hồng» of the Khối's app.
CREATE TABLE "sale_commission_policy" (
  "id" UUID NOT NULL,
  "code" TEXT NOT NULL,
  "name" TEXT NOT NULL,
  "project_code" TEXT,
  "rate" DECIMAL(6,3),
  "fixed_amount" DECIMAL(18,0),
  "min_paid_pct" DECIMAL(6,3),
  "advance_pct" DECIMAL(6,3),
  "conditions" TEXT NOT NULL DEFAULT '',
  "referral_bonus" TEXT NOT NULL DEFAULT '',
  "from_on" DATE,
  "to_on" DATE,
  "created_by_id" UUID NOT NULL,
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "sale_commission_policy_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "sale_commission_policy_code_key" ON "sale_commission_policy"("code");
