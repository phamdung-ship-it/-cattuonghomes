-- CreateEnum
CREATE TYPE "ProjectStage" AS ENUM ('PREPARING', 'IN_PROGRESS', 'COMPLETED');

-- CreateEnum
CREATE TYPE "PackageStatus" AS ENUM ('PLANNED', 'TENDERING', 'SIGNED', 'IN_PROGRESS', 'SETTLING', 'CLOSED');

-- CreateTable
CREATE TABLE "project" (
    "code" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "short_name" TEXT,
    "investor_code" TEXT,
    "location" TEXT,
    "kind" TEXT,
    "grade" TEXT,
    "funding_source" TEXT,
    "decision_by" TEXT,
    "scale" TEXT,
    "total_investment" DECIMAL(18,0),
    "starts_on" DATE,
    "ends_on" DATE,
    "stage" "ProjectStage" NOT NULL DEFAULT 'PREPARING',
    "active" BOOLEAN NOT NULL DEFAULT true,
    "search" TEXT NOT NULL DEFAULT '',
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "project_pkey" PRIMARY KEY ("code")
);

-- CreateTable
CREATE TABLE "work" (
    "code" TEXT NOT NULL,
    "project_code" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "kind" TEXT,
    "starts_on" DATE,
    "ends_on" DATE,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "search" TEXT NOT NULL DEFAULT '',
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "work_pkey" PRIMARY KEY ("code")
);

-- CreateTable
CREATE TABLE "standard_item" (
    "code" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "search" TEXT NOT NULL DEFAULT '',
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "standard_item_pkey" PRIMARY KEY ("code")
);

-- CreateTable
CREATE TABLE "package" (
    "code" TEXT NOT NULL,
    "work_code" TEXT NOT NULL,
    "item_code" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "budget" DECIMAL(18,2),
    "status" "PackageStatus" NOT NULL DEFAULT 'PLANNED',
    "search" TEXT NOT NULL DEFAULT '',
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "package_pkey" PRIMARY KEY ("code")
);

-- CreateTable
CREATE TABLE "cost_group" (
    "code" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "sort_order" INTEGER NOT NULL DEFAULT 0,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "cost_group_pkey" PRIMARY KEY ("code")
);

-- CreateIndex
CREATE INDEX "work_project_code_idx" ON "work"("project_code");

-- CreateIndex
CREATE INDEX "package_work_code_idx" ON "package"("work_code");

-- CreateIndex
CREATE INDEX "package_item_code_idx" ON "package"("item_code");

-- AddForeignKey
ALTER TABLE "project" ADD CONSTRAINT "project_investor_code_fkey" FOREIGN KEY ("investor_code") REFERENCES "legal_entity"("code") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "work" ADD CONSTRAINT "work_project_code_fkey" FOREIGN KEY ("project_code") REFERENCES "project"("code") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "package" ADD CONSTRAINT "package_work_code_fkey" FOREIGN KEY ("work_code") REFERENCES "work"("code") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "package" ADD CONSTRAINT "package_item_code_fkey" FOREIGN KEY ("item_code") REFERENCES "standard_item"("code") ON DELETE RESTRICT ON UPDATE CASCADE;
