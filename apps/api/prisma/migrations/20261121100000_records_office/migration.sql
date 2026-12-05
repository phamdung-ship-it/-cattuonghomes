-- CreateEnum
CREATE TYPE "LetterKind" AS ENUM ('LETTER', 'SUBMISSION', 'DECISION', 'NOTICE', 'MINUTES', 'INVITATION', 'PLAN', 'REPORT', 'CONTRACT', 'OTHER');

-- AlterEnum
-- This migration adds more than one value to an enum.
-- With PostgreSQL versions 11 and earlier, this is not possible
-- in a single migration. This can be worked around by creating
-- multiple migrations, each migration adding only one value to
-- the enum.


ALTER TYPE "LetterStatus" ADD VALUE 'NEW';
ALTER TYPE "LetterStatus" ADD VALUE 'DRAFT';
ALTER TYPE "LetterStatus" ADD VALUE 'PENDING';
ALTER TYPE "LetterStatus" ADD VALUE 'SIGNED';

-- AlterTable
ALTER TABLE "letter" ADD COLUMN     "assigned_at" TIMESTAMP(3),
ADD COLUMN     "assigned_by" UUID,
ADD COLUMN     "body" TEXT NOT NULL DEFAULT '',
ADD COLUMN     "confidential" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "from_state" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "helper_ids" UUID[] DEFAULT ARRAY[]::UUID[],
ADD COLUMN     "kind" "LetterKind" NOT NULL DEFAULT 'LETTER',
ADD COLUMN     "legal_review" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "reading" JSONB,
ADD COLUMN     "received_on" DATE,
ADD COLUMN     "record_id" UUID,
ADD COLUMN     "request_id" UUID,
ADD COLUMN     "routed_at" TIMESTAMP(3),
ADD COLUMN     "seq" INTEGER,
ADD COLUMN     "signed_at" TIMESTAMP(3),
ADD COLUMN     "stamped" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "summary" TEXT NOT NULL DEFAULT '',
ADD COLUMN     "urgent" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "year" INTEGER;

-- CreateTable
CREATE TABLE "record_file" (
    "id" UUID NOT NULL,
    "code" TEXT NOT NULL,
    "year" INTEGER NOT NULL,
    "title" TEXT NOT NULL,
    "department" TEXT NOT NULL,
    "project_code" TEXT,
    "retention_years" INTEGER,
    "place" TEXT NOT NULL DEFAULT '',
    "closed_on" DATE,
    "destroy_request_id" UUID,
    "destroy_council" TEXT NOT NULL DEFAULT '',
    "destroyed_on" DATE,
    "created_by" UUID NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "record_file_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "seal_use" (
    "id" UUID NOT NULL,
    "used_on" DATE NOT NULL,
    "letter_id" UUID,
    "document" TEXT NOT NULL,
    "signer" TEXT NOT NULL,
    "copies" INTEGER NOT NULL DEFAULT 1,
    "by_id" UUID NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "seal_use_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "record_file_code_key" ON "record_file"("code");

-- CreateIndex
CREATE INDEX "record_file_year_department_idx" ON "record_file"("year", "department");

-- CreateIndex
CREATE INDEX "seal_use_used_on_idx" ON "seal_use"("used_on");

-- CreateIndex
CREATE INDEX "letter_status_idx" ON "letter"("status");

-- CreateIndex
CREATE UNIQUE INDEX "letter_direction_year_seq_key" ON "letter"("direction", "year", "seq");

-- AddForeignKey
ALTER TABLE "letter" ADD CONSTRAINT "letter_record_id_fkey" FOREIGN KEY ("record_id") REFERENCES "record_file"("id") ON DELETE SET NULL ON UPDATE CASCADE;


-- QT-HC-01: the records office (ADM-03, ADM-01 as process owner) registers, numbers and sends; BOD-01 gives letters in a handler.
UPDATE "position" SET permissions = array_append(permissions, 'ops.letters') WHERE code IN ('HOME-ADM-01', 'HOME-ADM-03') AND NOT ('ops.letters' = ANY(permissions));
UPDATE "position" SET permissions = array_append(permissions, 'ops.letters.assign') WHERE code = 'HOME-BOD-01' AND NOT ('ops.letters.assign' = ANY(permissions));
