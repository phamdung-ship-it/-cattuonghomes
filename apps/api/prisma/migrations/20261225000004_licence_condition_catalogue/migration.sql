-- CTG One business_condition: one catalogue of conditions reused across licences; existing conditions keep their own text.
CREATE TABLE "legal_condition_def" (
  "id" UUID NOT NULL, "code" TEXT NOT NULL, "title" TEXT NOT NULL, "kind" TEXT NOT NULL DEFAULT 'MANDATORY',
  "licence_types" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[], "evidence_required" TEXT NOT NULL, "basis" TEXT NOT NULL DEFAULT '',
  "review_months" INTEGER, "active" BOOLEAN NOT NULL DEFAULT true,
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP, "updated_at" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "legal_condition_def_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "legal_condition_def_code_key" ON "legal_condition_def"("code");
ALTER TABLE "legal_condition" ADD COLUMN "def_id" UUID;
ALTER TABLE "legal_condition" ADD CONSTRAINT "legal_condition_def_id_fkey" FOREIGN KEY ("def_id") REFERENCES "legal_condition_def"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
