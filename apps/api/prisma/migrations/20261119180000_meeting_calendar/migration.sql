-- CreateEnum
CREATE TYPE "MeetingKind" AS ENUM ('SITE', 'EXECUTIVE', 'PROJECT', 'BSC', 'OTHER');

-- CreateEnum
CREATE TYPE "MeetingCadence" AS ENUM ('WEEKLY', 'MONTHLY', 'QUARTERLY');

-- DropIndex
DROP INDEX "meeting_project_code_number_key";

-- AlterTable
ALTER TABLE "meeting" ADD COLUMN     "agenda" TEXT NOT NULL DEFAULT '',
ADD COLUMN     "chair_id" UUID,
ADD COLUMN     "duration_min" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN     "kind" "MeetingKind" NOT NULL DEFAULT 'SITE',
ADD COLUMN     "series_id" UUID,
ADD COLUMN     "starts_at" TEXT NOT NULL DEFAULT '',
ALTER COLUMN "project_code" DROP NOT NULL;

-- AlterTable
ALTER TABLE "meeting_action" ADD COLUMN     "decision" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "unit" TEXT,
ALTER COLUMN "owner_id" DROP NOT NULL,
ALTER COLUMN "due_on" DROP NOT NULL;

-- CreateTable
CREATE TABLE "meeting_series" (
    "id" UUID NOT NULL,
    "kind" "MeetingKind" NOT NULL,
    "title" TEXT NOT NULL,
    "cadence" "MeetingCadence" NOT NULL,
    "weekday" INTEGER NOT NULL,
    "starts_at" TEXT NOT NULL,
    "duration_min" INTEGER NOT NULL,
    "chair_seat" TEXT,
    "attendees" TEXT NOT NULL DEFAULT '',
    "agenda" TEXT NOT NULL DEFAULT '',
    "active" BOOLEAN NOT NULL DEFAULT true,
    "sort_order" INTEGER NOT NULL DEFAULT 0,

    CONSTRAINT "meeting_series_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "meeting_kind_project_code_number_key" ON "meeting"("kind", "project_code", "number");

-- AddForeignKey
ALTER TABLE "meeting" ADD CONSTRAINT "meeting_series_id_fkey" FOREIGN KEY ("series_id") REFERENCES "meeting_series"("id") ON DELETE SET NULL ON UPDATE CASCADE;


-- OP-07: QC-02 makes the ADM-01 office the secretary of the board; BOD-01 chairs; PMO-01 runs the monthly project meeting.
UPDATE "position" SET "permissions" = array_append("permissions", 'ops.meetings')
WHERE "code" IN ('HOME-ADM-01', 'HOME-ADM-03', 'HOME-BOD-01', 'HOME-PMO-01') AND NOT ('ops.meetings' = ANY("permissions"));
