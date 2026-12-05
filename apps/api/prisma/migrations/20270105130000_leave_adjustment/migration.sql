-- «Phép năm»: days taken before the app, and other corrections, per person and year.
CREATE TABLE "leave_adjustment" (
    "user_id" UUID NOT NULL,
    "year" INTEGER NOT NULL,
    "used_before" DECIMAL(5,1) NOT NULL DEFAULT 0,
    "adjust" DECIMAL(5,1) NOT NULL DEFAULT 0,
    "reason" TEXT NOT NULL DEFAULT '',
    "updated_at" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "leave_adjustment_pkey" PRIMARY KEY ("user_id","year")
);
