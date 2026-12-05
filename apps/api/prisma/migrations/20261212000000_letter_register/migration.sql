
-- CreateEnum
CREATE TYPE "ReplaceMode" AS ENUM ('REPLACE', 'AMEND', 'REPEAL');

-- Legal spec v3 §2: internal rules as letter kinds (PostgreSQL 12+ adds several values in one migration).
ALTER TYPE "LetterKind" ADD VALUE 'REGULATION';
ALTER TYPE "LetterKind" ADD VALUE 'PROCEDURE';
ALTER TYPE "LetterKind" ADD VALUE 'POLICY';
ALTER TYPE "LetterKind" ADD VALUE 'AUTHORIZATION';

-- AlterTable
ALTER TABLE "letter" ADD COLUMN     "effective_on" DATE,
ADD COLUMN     "numbered_at" TIMESTAMP(3),
ADD COLUMN     "numbered_by" UUID,
ADD COLUMN     "replace_mode" "ReplaceMode",
ADD COLUMN     "replaces_id" UUID,
ADD COLUMN     "superseded_by_id" UUID,
ADD COLUMN     "superseded_mode" "ReplaceMode",
ADD COLUMN     "superseded_on" DATE;

-- CreateTable
CREATE TABLE "letter_void_number" (
    "id" UUID NOT NULL,
    "direction" "LetterDirection" NOT NULL,
    "year" INTEGER NOT NULL,
    "seq" INTEGER NOT NULL,
    "number" TEXT NOT NULL,
    "letter_id" UUID NOT NULL,
    "reason" TEXT NOT NULL,
    "voided_by" UUID NOT NULL,
    "voided_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "letter_void_number_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "letter_void_number_letter_id_idx" ON "letter_void_number"("letter_id");

-- CreateIndex
CREATE UNIQUE INDEX "letter_void_number_direction_year_seq_key" ON "letter_void_number"("direction", "year", "seq");

