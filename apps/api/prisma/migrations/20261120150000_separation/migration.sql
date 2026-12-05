-- CreateEnum
CREATE TYPE "SeparationKind" AS ENUM ('RESIGN', 'DISMISS', 'END_CONTRACT', 'TRANSFER');

-- CreateTable
CREATE TABLE "separation" (
    "user_id" UUID NOT NULL,
    "kind" "SeparationKind" NOT NULL,
    "notice_on" DATE NOT NULL,
    "receiver_id" UUID,
    "plan" TEXT NOT NULL DEFAULT '',
    "request_id" UUID,
    "approved" BOOLEAN NOT NULL DEFAULT false,
    "handover_confirmed_by_id" UUID,
    "handover_confirmed_at" TIMESTAMP(3),
    "settlement" JSONB,
    "settlement_total" DECIMAL(14,0),
    "settlement_request_id" UUID,
    "settlement_approved" BOOLEAN NOT NULL DEFAULT false,
    "paid_at" TIMESTAMP(3),
    "exit" JSONB,
    "exit_on" DATE,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "separation_pkey" PRIMARY KEY ("user_id")
);

