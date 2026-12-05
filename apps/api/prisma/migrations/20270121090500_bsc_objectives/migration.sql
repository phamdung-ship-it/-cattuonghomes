-- CreateTable
CREATE TABLE "objective" (
    "id" UUID NOT NULL,
    "year" INTEGER NOT NULL,
    "perspective" "Perspective" NOT NULL,
    "department_code" TEXT,
    "parent_id" UUID,
    "title" TEXT NOT NULL,
    "sort_order" INTEGER NOT NULL DEFAULT 0,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "objective_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "objective_year_department_code_idx" ON "objective"("year", "department_code");

-- AddForeignKey
ALTER TABLE "objective" ADD CONSTRAINT "objective_parent_id_fkey" FOREIGN KEY ("parent_id") REFERENCES "objective"("id") ON DELETE CASCADE ON UPDATE CASCADE;
