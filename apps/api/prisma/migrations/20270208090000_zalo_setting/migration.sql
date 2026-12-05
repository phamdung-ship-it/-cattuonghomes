CREATE TABLE "zalo_oa" (
  "id" UUID NOT NULL,
  "label" TEXT NOT NULL DEFAULT '',
  "app_id" TEXT NOT NULL,
  "app_secret" TEXT NOT NULL,
  "oa_secret" TEXT NOT NULL DEFAULT '',
  "oa_id" TEXT,
  "oa_name" TEXT NOT NULL DEFAULT '',
  "access_token" TEXT,
  "refresh_token" TEXT,
  "expires_at" TIMESTAMP(3),
  "connected_at" TIMESTAMP(3),
  "connected_by_id" UUID,
  "last_event_at" TIMESTAMP(3),
  "last_error" TEXT,
  "updated_by_id" UUID,
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "zalo_oa_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "zalo_follower" (
  "id" UUID NOT NULL,
  "zalo_oa_id" UUID NOT NULL,
  "uid" TEXT NOT NULL,
  "customer_id" UUID,
  "name" TEXT NOT NULL DEFAULT '',
  "last_in_at" TIMESTAMP(3),
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "zalo_follower_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "zalo_follower_zalo_oa_id_uid_key" ON "zalo_follower"("zalo_oa_id", "uid");
CREATE INDEX "zalo_follower_customer_id_idx" ON "zalo_follower"("customer_id");
ALTER TABLE "zalo_follower" ADD CONSTRAINT "zalo_follower_zalo_oa_id_fkey" FOREIGN KEY ("zalo_oa_id") REFERENCES "zalo_oa"("id") ON DELETE CASCADE ON UPDATE CASCADE;

CREATE TABLE "zns_setting" (
  "id" INTEGER NOT NULL DEFAULT 1,
  "api_key" TEXT,
  "secret_key" TEXT,
  "oa_id" TEXT NOT NULL DEFAULT '',
  "sandbox" BOOLEAN NOT NULL DEFAULT true,
  "updated_by_id" UUID,
  "updated_at" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "zns_setting_pkey" PRIMARY KEY ("id")
);
