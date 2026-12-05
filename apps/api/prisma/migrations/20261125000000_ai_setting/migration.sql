CREATE TABLE "ai_setting" (
    "id" INTEGER NOT NULL DEFAULT 1,
    "api_key" TEXT,
    "updated_by_id" UUID,
    "updated_at" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "ai_setting_pkey" PRIMARY KEY ("id")
);

UPDATE "position" SET "permissions" = array_append("permissions", 'system.ai') WHERE "code" = 'HOME-ADM-04' AND NOT ('system.ai' = ANY("permissions"));
