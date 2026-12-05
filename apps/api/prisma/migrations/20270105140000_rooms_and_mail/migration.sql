-- «Phòng họp» and «Chuyển phát nhanh» of the Khối's HCNS app.
CREATE TYPE "RoomBookingStatus" AS ENUM ('REQUESTED', 'APPROVED', 'DONE', 'CANCELLED');
CREATE TYPE "MailStatus" AS ENUM ('WAITING', 'SENT', 'DELIVERED', 'FAILED');

CREATE TABLE "meeting_room" (
    "id" UUID NOT NULL,
    "code" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "location" TEXT NOT NULL DEFAULT '',
    "capacity" INTEGER,
    "active" BOOLEAN NOT NULL DEFAULT true,
    CONSTRAINT "meeting_room_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "meeting_room_code_key" ON "meeting_room"("code");

CREATE TABLE "room_booking" (
    "id" UUID NOT NULL,
    "code" TEXT NOT NULL,
    "room_id" UUID NOT NULL,
    "requester_id" UUID NOT NULL,
    "chair" TEXT NOT NULL DEFAULT '',
    "starts_at" TIMESTAMP(3) NOT NULL,
    "ends_at" TIMESTAMP(3) NOT NULL,
    "purpose" TEXT NOT NULL,
    "logistics" TEXT NOT NULL DEFAULT '',
    "status" "RoomBookingStatus" NOT NULL DEFAULT 'REQUESTED',
    "ended_at" TIMESTAMP(3),
    "cleaned" BOOLEAN NOT NULL DEFAULT false,
    "search" TEXT NOT NULL DEFAULT '',
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "room_booking_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "room_booking_code_key" ON "room_booking"("code");
CREATE INDEX "room_booking_room_id_starts_at_idx" ON "room_booking"("room_id", "starts_at");
ALTER TABLE "room_booking" ADD CONSTRAINT "room_booking_room_id_fkey" FOREIGN KEY ("room_id") REFERENCES "meeting_room"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

CREATE TABLE "mail_item" (
    "id" UUID NOT NULL,
    "code" TEXT NOT NULL,
    "sender_id" UUID NOT NULL,
    "sent_on" DATE NOT NULL,
    "content" TEXT NOT NULL,
    "recipient" TEXT NOT NULL,
    "destination" TEXT NOT NULL,
    "phone" TEXT NOT NULL DEFAULT '',
    "carrier" TEXT NOT NULL DEFAULT '',
    "bill_no" TEXT NOT NULL DEFAULT '',
    "fee" DECIMAL(18,0),
    "status" "MailStatus" NOT NULL DEFAULT 'WAITING',
    "delivered_on" DATE,
    "note" TEXT NOT NULL DEFAULT '',
    "search" TEXT NOT NULL DEFAULT '',
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "mail_item_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "mail_item_code_key" ON "mail_item"("code");
