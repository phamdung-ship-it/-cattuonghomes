-- MN-72 «Bồi thường từng hộ»: the register by household, names included (user decision 30/11/2026).
CREATE TABLE "compensation_household" (
    "id" UUID NOT NULL,
    "project_code" TEXT NOT NULL,
    "plan_id" UUID,
    "household_no" INTEGER NOT NULL,
    "is_organization" BOOLEAN NOT NULL DEFAULT false,
    "name" TEXT NOT NULL,
    "decision_ref" TEXT NOT NULL DEFAULT '',
    "map_sheet" TEXT NOT NULL DEFAULT '',
    "parcel_no" TEXT NOT NULL DEFAULT '',
    "land_type" TEXT NOT NULL DEFAULT '',
    "area_m2" DECIMAL(14,2),
    "plan_amount" DECIMAL(18,0) NOT NULL DEFAULT 0,
    "paid_amount" DECIMAL(18,0) NOT NULL DEFAULT 0,
    "paid_on" DATE,
    "voucher_no" TEXT NOT NULL DEFAULT '',
    "papers" TEXT NOT NULL DEFAULT 'Chưa có',
    "note" TEXT NOT NULL DEFAULT '',
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "compensation_household_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "compensation_household_project_code_household_no_key" ON "compensation_household"("project_code", "household_no");
