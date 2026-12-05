-- CreateEnum
CREATE TYPE "CompetencyGroup" AS ENUM ('CORE', 'LEAD', 'PRO');

-- CreateEnum
CREATE TYPE "CompetencyRoundState" AS ENUM ('OPEN', 'PENDING', 'APPROVED');

-- CreateEnum
CREATE TYPE "CompetencyReviewState" AS ENUM ('SELF', 'MANAGER', 'DONE');

-- CreateEnum
CREATE TYPE "IdpMethod" AS ENUM ('ON_JOB', 'COACHING', 'COURSE');

-- AlterTable
ALTER TABLE "position" ADD COLUMN     "jd" JSONB NOT NULL DEFAULT '{}';

-- CreateTable
CREATE TABLE "competency" (
    "id" UUID NOT NULL,
    "code" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "group" "CompetencyGroup" NOT NULL,
    "definition" TEXT NOT NULL DEFAULT '',
    "levels" JSONB NOT NULL DEFAULT '{}',
    "position_code" TEXT,
    "evidence" TEXT NOT NULL DEFAULT '',
    "sort_order" INTEGER NOT NULL DEFAULT 0,

    CONSTRAINT "competency_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "competency_requirement" (
    "position_code" TEXT NOT NULL,
    "competency_id" UUID NOT NULL,
    "level" INTEGER NOT NULL,

    CONSTRAINT "competency_requirement_pkey" PRIMARY KEY ("position_code","competency_id")
);

-- CreateTable
CREATE TABLE "competency_round" (
    "year" INTEGER NOT NULL,
    "state" "CompetencyRoundState" NOT NULL DEFAULT 'OPEN',
    "self_due" DATE NOT NULL,
    "manager_due" DATE NOT NULL,
    "request_id" UUID,
    "opened_by_id" UUID NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "competency_round_pkey" PRIMARY KEY ("year")
);

-- CreateTable
CREATE TABLE "competency_review" (
    "id" UUID NOT NULL,
    "year" INTEGER NOT NULL,
    "user_id" UUID NOT NULL,
    "position_code" TEXT NOT NULL,
    "state" "CompetencyReviewState" NOT NULL DEFAULT 'SELF',
    "self_at" TIMESTAMP(3),
    "manager_id" UUID,
    "manager_at" TIMESTAMP(3),
    "manager_note" TEXT NOT NULL DEFAULT '',
    "score" DECIMAL(5,1),

    CONSTRAINT "competency_review_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "competency_score" (
    "review_id" UUID NOT NULL,
    "competency_id" UUID NOT NULL,
    "required" INTEGER NOT NULL,
    "self" INTEGER,
    "manager" INTEGER,
    "final" INTEGER,
    "evidence" TEXT NOT NULL DEFAULT '',

    CONSTRAINT "competency_score_pkey" PRIMARY KEY ("review_id","competency_id")
);

-- CreateTable
CREATE TABLE "idp_goal" (
    "id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "year" INTEGER,
    "competency_id" UUID,
    "title" TEXT NOT NULL,
    "method" "IdpMethod" NOT NULL DEFAULT 'ON_JOB',
    "due_on" DATE NOT NULL,
    "evidence" TEXT NOT NULL DEFAULT '',
    "done_on" DATE,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "idp_goal_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "competency_code_key" ON "competency"("code");

-- CreateIndex
CREATE UNIQUE INDEX "competency_review_year_user_id_key" ON "competency_review"("year", "user_id");

-- CreateIndex
CREATE INDEX "idp_goal_user_id_idx" ON "idp_goal"("user_id");

-- AddForeignKey
ALTER TABLE "competency_requirement" ADD CONSTRAINT "competency_requirement_competency_id_fkey" FOREIGN KEY ("competency_id") REFERENCES "competency"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "competency_review" ADD CONSTRAINT "competency_review_year_fkey" FOREIGN KEY ("year") REFERENCES "competency_round"("year") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "competency_score" ADD CONSTRAINT "competency_score_review_id_fkey" FOREIGN KEY ("review_id") REFERENCES "competency_review"("id") ON DELETE CASCADE ON UPDATE CASCADE;


-- Phụ lục A §7.2: ADM-01 runs the review; everyone fills their own part through the review itself.
UPDATE "position" SET permissions = array_append(permissions, 'ops.competency') WHERE code IN ('HOME-ADM-01', 'HOME-ADM-03') AND NOT ('ops.competency' = ANY(permissions));
