
-- CreateTable
CREATE TABLE "employee_revision" (
    "id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "by_id" UUID NOT NULL,
    "reason" TEXT NOT NULL,
    "changes" JSONB NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "employee_revision_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "employee_revision_user_id_created_at_idx" ON "employee_revision"("user_id", "created_at");

