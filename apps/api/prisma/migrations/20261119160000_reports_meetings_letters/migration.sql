-- CreateEnum
CREATE TYPE "ReportStatus" AS ENUM ('DRAFT', 'PUBLISHED');

-- CreateEnum
CREATE TYPE "MeetingStatus" AS ENUM ('DRAFT', 'ISSUED');

-- CreateEnum
CREATE TYPE "LetterDirection" AS ENUM ('IN', 'OUT');

-- CreateEnum
CREATE TYPE "LetterStatus" AS ENUM ('OPEN', 'ANSWERED', 'CLOSED');

-- CreateEnum
CREATE TYPE "OverrideStatus" AS ENUM ('PENDING', 'APPROVED', 'REJECTED', 'CANCELLED');

-- AlterTable
ALTER TABLE "risk" ADD COLUMN     "indicator" TEXT,
ADD COLUMN     "measure_confirmed_at" TIMESTAMP(3),
ADD COLUMN     "measure_confirmed_by" UUID;

-- CreateTable
CREATE TABLE "monthly_report" (
    "id" UUID NOT NULL,
    "project_code" TEXT NOT NULL,
    "month" TEXT NOT NULL,
    "status" "ReportStatus" NOT NULL DEFAULT 'DRAFT',
    "assessment" TEXT NOT NULL DEFAULT '',
    "snapshot" JSONB,
    "published_by" UUID,
    "published_at" TIMESTAMP(3),
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "monthly_report_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "meeting" (
    "id" UUID NOT NULL,
    "project_code" TEXT NOT NULL,
    "number" INTEGER NOT NULL,
    "held_on" DATE NOT NULL,
    "title" TEXT NOT NULL,
    "attendees" TEXT NOT NULL DEFAULT '',
    "notes" TEXT NOT NULL DEFAULT '',
    "status" "MeetingStatus" NOT NULL DEFAULT 'DRAFT',
    "created_by" UUID NOT NULL,
    "issued_at" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "meeting_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "meeting_action" (
    "id" UUID NOT NULL,
    "meeting_id" UUID NOT NULL,
    "content" TEXT NOT NULL,
    "owner_id" UUID NOT NULL,
    "due_on" DATE NOT NULL,
    "done_at" TIMESTAMP(3),
    "done_note" TEXT NOT NULL DEFAULT '',
    "sort_order" INTEGER NOT NULL DEFAULT 0,

    CONSTRAINT "meeting_action_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "letter" (
    "id" UUID NOT NULL,
    "project_code" TEXT,
    "direction" "LetterDirection" NOT NULL,
    "number" TEXT NOT NULL DEFAULT '',
    "issued_on" DATE NOT NULL,
    "counterpart" TEXT NOT NULL,
    "subject" TEXT NOT NULL,
    "lot_code" TEXT,
    "reply_due" DATE,
    "assignee_id" UUID,
    "reply_to_id" UUID,
    "status" "LetterStatus" NOT NULL DEFAULT 'CLOSED',
    "note" TEXT NOT NULL DEFAULT '',
    "created_by" UUID NOT NULL,
    "search" TEXT NOT NULL DEFAULT '',
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "letter_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "library_override" (
    "id" UUID NOT NULL,
    "project_code" TEXT NOT NULL,
    "procedure_code" TEXT NOT NULL,
    "statutory_days" INTEGER,
    "calendar_days" BOOLEAN,
    "reason" TEXT NOT NULL,
    "status" "OverrideStatus" NOT NULL DEFAULT 'PENDING',
    "approval_request_id" UUID,
    "created_by" UUID NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "library_override_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "library_version" (
    "id" UUID NOT NULL,
    "kind" TEXT NOT NULL,
    "code" TEXT NOT NULL,
    "before" JSONB NOT NULL,
    "after" JSONB NOT NULL,
    "by_id" UUID NOT NULL,
    "at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "library_version_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "monthly_report_project_code_month_key" ON "monthly_report"("project_code", "month");

-- CreateIndex
CREATE UNIQUE INDEX "meeting_project_code_number_key" ON "meeting"("project_code", "number");

-- CreateIndex
CREATE INDEX "meeting_action_owner_id_done_at_idx" ON "meeting_action"("owner_id", "done_at");

-- CreateIndex
CREATE INDEX "letter_project_code_direction_issued_on_idx" ON "letter"("project_code", "direction", "issued_on");

-- CreateIndex
CREATE INDEX "library_override_project_code_procedure_code_idx" ON "library_override"("project_code", "procedure_code");

-- CreateIndex
CREATE INDEX "library_version_kind_code_idx" ON "library_version"("kind", "code");

-- AddForeignKey
ALTER TABLE "meeting_action" ADD CONSTRAINT "meeting_action_meeting_id_fkey" FOREIGN KEY ("meeting_id") REFERENCES "meeting"("id") ON DELETE CASCADE ON UPDATE CASCADE;

