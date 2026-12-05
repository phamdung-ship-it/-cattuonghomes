-- CreateEnum
CREATE TYPE "AssetKind" AS ENUM ('FIXED', 'TOOL', 'IT', 'VEHICLE', 'SOFTWARE');

-- CreateEnum
CREATE TYPE "AssetState" AS ENUM ('IN_STOCK', 'IN_USE', 'REPAIR', 'LOST', 'DISPOSING', 'DISPOSED');

-- CreateEnum
CREATE TYPE "AssetEventKind" AS ENUM ('RECORD', 'HANDOVER', 'RETURN', 'SERVICE', 'REPAIR', 'LOST', 'DISPOSE');

-- CreateEnum
CREATE TYPE "TripState" AS ENUM ('REQUESTED', 'ASSIGNED', 'DONE', 'REJECTED', 'CANCELLED');

-- CreateEnum
CREATE TYPE "CountState" AS ENUM ('OPEN', 'PENDING', 'APPROVED');

-- CreateTable
CREATE TABLE "asset" (
    "id" UUID NOT NULL,
    "code" TEXT NOT NULL,
    "kind" "AssetKind" NOT NULL,
    "name" TEXT NOT NULL,
    "spec" TEXT NOT NULL DEFAULT '',
    "serial" TEXT NOT NULL DEFAULT '',
    "purchased_on" DATE,
    "cost" DECIMAL(18,0),
    "purchase_id" UUID,
    "misa_code" TEXT NOT NULL DEFAULT '',
    "department_code" TEXT,
    "holder_id" UUID,
    "location" TEXT NOT NULL DEFAULT '',
    "state" "AssetState" NOT NULL DEFAULT 'IN_STOCK',
    "plate" TEXT NOT NULL DEFAULT '',
    "fuel_norm" DECIMAL(6,2),
    "service_every_days" INTEGER,
    "next_service_on" DATE,
    "dispose_request_id" UUID,
    "note" TEXT NOT NULL DEFAULT '',
    "search" TEXT NOT NULL DEFAULT '',
    "created_by" UUID NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "asset_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "asset_event" (
    "id" UUID NOT NULL,
    "asset_id" UUID NOT NULL,
    "kind" "AssetEventKind" NOT NULL,
    "on" DATE NOT NULL,
    "to_user_id" UUID,
    "cost" DECIMAL(18,0),
    "note" TEXT NOT NULL DEFAULT '',
    "confirmed_at" TIMESTAMP(3),
    "by_id" UUID NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "asset_event_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "vehicle_trip" (
    "id" UUID NOT NULL,
    "code" TEXT NOT NULL,
    "requester_id" UUID NOT NULL,
    "purpose" TEXT NOT NULL,
    "destination" TEXT NOT NULL,
    "project_code" TEXT,
    "state_body" BOOLEAN NOT NULL DEFAULT false,
    "starts_at" TIMESTAMP(3) NOT NULL,
    "ends_at" TIMESTAMP(3) NOT NULL,
    "passengers" INTEGER NOT NULL DEFAULT 1,
    "state" "TripState" NOT NULL DEFAULT 'REQUESTED',
    "asset_id" UUID,
    "driver" TEXT NOT NULL DEFAULT '',
    "dispatch_note" TEXT NOT NULL DEFAULT '',
    "start_km" INTEGER,
    "end_km" INTEGER,
    "fuel_liters" DECIMAL(8,2),
    "fuel_cost" DECIMAL(18,0),
    "other_cost" DECIMAL(18,0),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "vehicle_trip_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "asset_count" (
    "id" UUID NOT NULL,
    "year" INTEGER NOT NULL,
    "state" "CountState" NOT NULL DEFAULT 'OPEN',
    "request_id" UUID,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "asset_count_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "asset_count_line" (
    "id" UUID NOT NULL,
    "count_id" UUID NOT NULL,
    "asset_id" UUID NOT NULL,
    "found" BOOLEAN,
    "condition" TEXT NOT NULL DEFAULT '',
    "note" TEXT NOT NULL DEFAULT '',

    CONSTRAINT "asset_count_line_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "asset_code_key" ON "asset"("code");

-- CreateIndex
CREATE INDEX "asset_holder_id_idx" ON "asset"("holder_id");

-- CreateIndex
CREATE INDEX "asset_kind_state_idx" ON "asset"("kind", "state");

-- CreateIndex
CREATE INDEX "asset_event_asset_id_on_idx" ON "asset_event"("asset_id", "on");

-- CreateIndex
CREATE INDEX "asset_event_to_user_id_confirmed_at_idx" ON "asset_event"("to_user_id", "confirmed_at");

-- CreateIndex
CREATE UNIQUE INDEX "vehicle_trip_code_key" ON "vehicle_trip"("code");

-- CreateIndex
CREATE INDEX "vehicle_trip_asset_id_starts_at_idx" ON "vehicle_trip"("asset_id", "starts_at");

-- CreateIndex
CREATE INDEX "vehicle_trip_state_idx" ON "vehicle_trip"("state");

-- CreateIndex
CREATE UNIQUE INDEX "asset_count_year_key" ON "asset_count"("year");

-- CreateIndex
CREATE UNIQUE INDEX "asset_count_line_count_id_asset_id_key" ON "asset_count_line"("count_id", "asset_id");

-- AddForeignKey
ALTER TABLE "asset_event" ADD CONSTRAINT "asset_event_asset_id_fkey" FOREIGN KEY ("asset_id") REFERENCES "asset"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "vehicle_trip" ADD CONSTRAINT "vehicle_trip_asset_id_fkey" FOREIGN KEY ("asset_id") REFERENCES "asset"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "asset_count_line" ADD CONSTRAINT "asset_count_line_count_id_fkey" FOREIGN KEY ("count_id") REFERENCES "asset_count"("id") ON DELETE CASCADE ON UPDATE CASCADE;


-- QT-HC-03: ADM-03 keeps the asset book, ADM-01 owns it; finance, BOD-01 and internal control read it and take part in the count.
UPDATE "position" SET permissions = array_append(permissions, 'ops.assets') WHERE code IN ('HOME-ADM-01', 'HOME-ADM-03') AND NOT ('ops.assets' = ANY(permissions));
UPDATE "position" SET permissions = array_append(permissions, 'ops.assets.view') WHERE code IN ('HOME-FIN-01', 'HOME-FIN-02', 'HOME-BOD-01', 'HOME-IC-01') AND NOT ('ops.assets.view' = ANY(permissions));
