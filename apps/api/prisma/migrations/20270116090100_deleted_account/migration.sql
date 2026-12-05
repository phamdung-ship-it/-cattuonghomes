CREATE TABLE "deleted_account" (
    "id" UUID NOT NULL,
    "username" TEXT NOT NULL,
    "full_name" TEXT NOT NULL,
    "snapshot" JSONB NOT NULL,
    "deleted_by_id" UUID,
    "deleted_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "deleted_account_pkey" PRIMARY KEY ("id")
);
