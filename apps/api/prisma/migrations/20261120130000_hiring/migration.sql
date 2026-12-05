-- CreateEnum
CREATE TYPE "HiringState" AS ENUM ('PENDING', 'APPROVED', 'CLOSED', 'CANCELLED');

-- CreateEnum
CREATE TYPE "CandidateStage" AS ENUM ('NEW', 'SHORTLIST', 'INTERVIEW', 'OFFER', 'HIRED', 'REJECTED');

-- CreateEnum
CREATE TYPE "ProbationResult" AS ENUM ('PASS', 'EXTEND', 'FAIL');

-- AlterTable
ALTER TABLE "employee_record" ADD COLUMN     "onboarding" JSONB NOT NULL DEFAULT '{}';

-- CreateTable
CREATE TABLE "hiring_request" (
    "id" UUID NOT NULL,
    "code" TEXT NOT NULL,
    "position_code" TEXT NOT NULL,
    "headcount" INTEGER NOT NULL DEFAULT 1,
    "reason" TEXT NOT NULL,
    "budget" DECIMAL(14,0),
    "needed_by" DATE NOT NULL,
    "state" "HiringState" NOT NULL DEFAULT 'PENDING',
    "request_id" UUID,
    "approved_at" TIMESTAMP(3),
    "closed_at" TIMESTAMP(3),
    "created_by_id" UUID NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "hiring_request_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "candidate" (
    "id" UUID NOT NULL,
    "hiring_id" UUID NOT NULL,
    "full_name" TEXT NOT NULL,
    "phone" TEXT NOT NULL DEFAULT '',
    "email" TEXT NOT NULL DEFAULT '',
    "source" TEXT NOT NULL DEFAULT '',
    "note" TEXT NOT NULL DEFAULT '',
    "stage" "CandidateStage" NOT NULL DEFAULT 'NEW',
    "screening" JSONB,
    "interview" JSONB,
    "passed" BOOLEAN,
    "grade" TEXT,
    "step" INTEGER,
    "start_on" DATE,
    "background_checked" BOOLEAN NOT NULL DEFAULT false,
    "conflict_checked" BOOLEAN NOT NULL DEFAULT false,
    "offer_request_id" UUID,
    "offer_approved" BOOLEAN NOT NULL DEFAULT false,
    "user_id" UUID,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "candidate_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "probation_review" (
    "id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "result" "ProbationResult" NOT NULL,
    "note" TEXT NOT NULL,
    "grade" TEXT,
    "step" INTEGER,
    "request_id" UUID,
    "approved" BOOLEAN NOT NULL DEFAULT false,
    "created_by_id" UUID NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "probation_review_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "hiring_request_code_key" ON "hiring_request"("code");

-- CreateIndex
CREATE INDEX "candidate_hiring_id_idx" ON "candidate"("hiring_id");

-- CreateIndex
CREATE INDEX "probation_review_user_id_idx" ON "probation_review"("user_id");

-- AddForeignKey
ALTER TABLE "candidate" ADD CONSTRAINT "candidate_hiring_id_fkey" FOREIGN KEY ("hiring_id") REFERENCES "hiring_request"("id") ON DELETE CASCADE ON UPDATE CASCADE;

