CREATE TABLE "drive_setting" (
    "id" INTEGER NOT NULL DEFAULT 1,
    "enabled" BOOLEAN NOT NULL DEFAULT false,
    "kind" TEXT,
    "root_folder_id" TEXT,
    "service_account_email" TEXT,
    "service_account_key" TEXT,
    "client_id" TEXT,
    "client_secret" TEXT,
    "refresh_token" TEXT,
    "last_run_at" TIMESTAMP(3),
    "last_error" TEXT,
    "updated_by_id" UUID,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "drive_setting_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "drive_sync" (
    "document_id" UUID NOT NULL,
    "file_id" UUID NOT NULL,
    "folder_id" TEXT NOT NULL,
    "drive_file_id" TEXT,
    "drive_parent_id" TEXT,
    "synced_at" TIMESTAMP(3),
    "error" TEXT,
    "attempts" INTEGER NOT NULL DEFAULT 0,
    "next_try_at" TIMESTAMP(3),

    CONSTRAINT "drive_sync_pkey" PRIMARY KEY ("document_id")
);
