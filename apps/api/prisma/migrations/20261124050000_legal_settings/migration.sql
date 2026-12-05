CREATE TABLE "legal_setting" (
    "id" INTEGER NOT NULL DEFAULT 1,
    "review_from" DECIMAL(18,0) NOT NULL DEFAULT 100000000,
    "review_days" INTEGER NOT NULL DEFAULT 3,
    "complex_days" INTEGER NOT NULL DEFAULT 7,
    "assess_days" INTEGER NOT NULL DEFAULT 3,
    "plan_days" INTEGER NOT NULL DEFAULT 10,
    "lessons_days" INTEGER NOT NULL DEFAULT 30,
    "notice_days" INTEGER NOT NULL DEFAULT 30,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "legal_setting_pkey" PRIMARY KEY ("id")
);
