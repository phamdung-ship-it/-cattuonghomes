-- CreateTable
CREATE TABLE "source_value" (
    "id" UUID NOT NULL,
    "project_code" TEXT NOT NULL,
    "field" TEXT NOT NULL,
    "value" TEXT NOT NULL,
    "source" TEXT NOT NULL,
    "effective_on" DATE,
    "document_id" UUID,
    "chosen" BOOLEAN NOT NULL DEFAULT false,
    "basis" TEXT NOT NULL DEFAULT '',
    "chosen_by_id" UUID,
    "chosen_at" TIMESTAMP(3),
    "created_by_id" UUID,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "source_value_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "source_value_project_code_field_idx" ON "source_value"("project_code", "field");

-- AddForeignKey
ALTER TABLE "source_value" ADD CONSTRAINT "source_value_project_code_fkey" FOREIGN KEY ("project_code") REFERENCES "project"("code") ON DELETE CASCADE ON UPDATE CASCADE;

