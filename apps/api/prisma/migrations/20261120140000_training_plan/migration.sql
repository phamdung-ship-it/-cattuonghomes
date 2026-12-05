-- CreateEnum
CREATE TYPE "TrainingPlanState" AS ENUM ('DRAFT', 'PENDING', 'APPROVED');

-- CreateEnum
CREATE TYPE "TrainingKind" AS ENUM ('INTERNAL', 'EXTERNAL', 'CERTIFICATE');

-- AlterTable
ALTER TABLE "training" ADD COLUMN     "approved" BOOLEAN NOT NULL DEFAULT true,
ADD COLUMN     "evaluated_by_id" UUID,
ADD COLUMN     "evaluated_on" DATE,
ADD COLUMN     "evaluation" TEXT NOT NULL DEFAULT '',
ADD COLUMN     "plan_item_id" UUID,
ADD COLUMN     "request_id" UUID;

-- CreateTable
CREATE TABLE "training_plan" (
    "year" INTEGER NOT NULL,
    "state" "TrainingPlanState" NOT NULL DEFAULT 'DRAFT',
    "request_id" UUID,

    CONSTRAINT "training_plan_pkey" PRIMARY KEY ("year")
);

-- CreateTable
CREATE TABLE "training_plan_item" (
    "id" UUID NOT NULL,
    "year" INTEGER NOT NULL,
    "title" TEXT NOT NULL,
    "kind" "TrainingKind" NOT NULL,
    "quarter" INTEGER NOT NULL,
    "user_ids" UUID[] DEFAULT ARRAY[]::UUID[],
    "competency_id" UUID,
    "provider" TEXT NOT NULL DEFAULT '',
    "hours" DECIMAL(6,1) NOT NULL DEFAULT 0,
    "cost" DECIMAL(14,0) NOT NULL DEFAULT 0,

    CONSTRAINT "training_plan_item_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "training_plan_item_year_idx" ON "training_plan_item"("year");

-- AddForeignKey
ALTER TABLE "training_plan_item" ADD CONSTRAINT "training_plan_item_year_fkey" FOREIGN KEY ("year") REFERENCES "training_plan"("year") ON DELETE CASCADE ON UPDATE CASCADE;

