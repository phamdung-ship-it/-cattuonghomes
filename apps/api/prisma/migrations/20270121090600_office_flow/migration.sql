-- CreateEnum
CREATE TYPE "SignStep" AS ENUM ('RECEIVED', 'CLASSIFIED', 'SUBMITTED', 'NUMBERED', 'SEALED', 'RETURNED');

-- CreateTable
CREATE TABLE "letter_task" (
    "id" UUID NOT NULL,
    "letter_id" UUID NOT NULL,
    "assignee_id" UUID NOT NULL,
    "department" TEXT NOT NULL DEFAULT '',
    "ask" TEXT NOT NULL,
    "due" DATE NOT NULL,
    "contribution" TEXT NOT NULL DEFAULT '',
    "submitted_at" TIMESTAMP(3),
    "created_by" UUID NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "letter_task_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "sign_intake" (
    "id" UUID NOT NULL,
    "kind" TEXT NOT NULL,
    "department" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "received_at" TIMESTAMP(3) NOT NULL,
    "urgent" BOOLEAN NOT NULL DEFAULT false,
    "keep_original" BOOLEAN NOT NULL DEFAULT false,
    "slot_at" TIMESTAMP(3) NOT NULL,
    "due_back" DATE NOT NULL,
    "step" "SignStep" NOT NULL DEFAULT 'RECEIVED',
    "signer" TEXT NOT NULL DEFAULT '',
    "letter_id" UUID,
    "number" TEXT NOT NULL DEFAULT '',
    "seal_use_id" UUID,
    "note" TEXT NOT NULL DEFAULT '',
    "received_by" UUID NOT NULL,
    "classified_at" TIMESTAMP(3),
    "classified_by" UUID,
    "submitted_at" TIMESTAMP(3),
    "submitted_by" UUID,
    "numbered_at" TIMESTAMP(3),
    "numbered_by" UUID,
    "sealed_at" TIMESTAMP(3),
    "sealed_by" UUID,
    "returned_at" TIMESTAMP(3),
    "returned_by" UUID,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "sign_intake_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "letter_task_letter_id_idx" ON "letter_task"("letter_id");

-- CreateIndex
CREATE INDEX "letter_task_assignee_id_idx" ON "letter_task"("assignee_id");

-- CreateIndex
CREATE INDEX "sign_intake_step_due_back_idx" ON "sign_intake"("step", "due_back");

-- AddForeignKey
ALTER TABLE "letter_task" ADD CONSTRAINT "letter_task_letter_id_fkey" FOREIGN KEY ("letter_id") REFERENCES "letter"("id") ON DELETE CASCADE ON UPDATE CASCADE;
