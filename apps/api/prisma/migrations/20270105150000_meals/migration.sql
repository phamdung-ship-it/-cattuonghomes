-- «Quản lý suất ăn» of the Khối's HCNS app.
CREATE TABLE "meal_registration" (
    "id" UUID NOT NULL,
    "month" TEXT NOT NULL,
    "kind" TEXT NOT NULL DEFAULT 'STAFF',
    "user_id" UUID,
    "guest" TEXT NOT NULL DEFAULT '',
    "department" TEXT NOT NULL DEFAULT '',
    "days" INTEGER[] DEFAULT ARRAY[]::INTEGER[],
    "day_qty" JSONB NOT NULL DEFAULT '{}',
    "meals" INTEGER NOT NULL DEFAULT 0,
    "amount" DECIMAL(18,0) NOT NULL DEFAULT 0,
    "paid_at" TIMESTAMP(3),
    "created_by_id" UUID NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "meal_registration_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "meal_registration_user_id_month_key" ON "meal_registration"("user_id", "month");
CREATE INDEX "meal_registration_month_idx" ON "meal_registration"("month");

CREATE TABLE "meal_day" (
    "day" DATE NOT NULL,
    "served" INTEGER NOT NULL DEFAULT 0,
    "unit_price" DECIMAL(18,0) NOT NULL,
    CONSTRAINT "meal_day_pkey" PRIMARY KEY ("day")
);
