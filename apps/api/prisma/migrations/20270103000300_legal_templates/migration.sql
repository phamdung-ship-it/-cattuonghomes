-- AlterTable
ALTER TABLE "legal_plan_draft" ADD COLUMN     "template_id" UUID;

-- CreateTable
CREATE TABLE "legal_doc_template" (
    "id" UUID NOT NULL,
    "code" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "procedure_code" TEXT,
    "subject" TEXT NOT NULL DEFAULT '',
    "issuer" TEXT NOT NULL DEFAULT '',
    "unit" TEXT NOT NULL DEFAULT '',
    "number" TEXT NOT NULL DEFAULT '',
    "authority" TEXT NOT NULL DEFAULT '',
    "recipients" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "bases" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "body" TEXT NOT NULL DEFAULT '',
    "receivers" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "signer_title" TEXT NOT NULL DEFAULT '',
    "fields" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "basis_text" TEXT NOT NULL DEFAULT '',
    "per_household" BOOLEAN NOT NULL DEFAULT false,
    "usable" BOOLEAN NOT NULL DEFAULT true,
    "usage_note" TEXT NOT NULL DEFAULT '',
    "keywords" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "sort_order" INTEGER NOT NULL DEFAULT 0,
    "source_id" UUID,
    "search" TEXT NOT NULL DEFAULT '',

    CONSTRAINT "legal_doc_template_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "legal_doc_field" (
    "key" TEXT NOT NULL,
    "label" TEXT NOT NULL,
    "value_type" TEXT NOT NULL DEFAULT 'TEXT',
    "source" TEXT NOT NULL,
    "description" TEXT NOT NULL DEFAULT '',
    "example" TEXT NOT NULL DEFAULT '',
    "sort_order" INTEGER NOT NULL DEFAULT 0,

    CONSTRAINT "legal_doc_field_pkey" PRIMARY KEY ("key")
);

-- CreateTable
CREATE TABLE "legal_fill_value" (
    "project_code" TEXT NOT NULL,
    "key" TEXT NOT NULL,
    "value" TEXT NOT NULL,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "legal_fill_value_pkey" PRIMARY KEY ("project_code","key")
);

-- CreateIndex
CREATE UNIQUE INDEX "legal_doc_template_code_key" ON "legal_doc_template"("code");

-- CreateIndex
CREATE UNIQUE INDEX "legal_doc_template_source_id_key" ON "legal_doc_template"("source_id");

