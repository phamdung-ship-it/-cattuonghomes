-- Project templates the Khối edits itself (DA-02, spec 15.3).
-- AlterTable
ALTER TABLE "project" ADD COLUMN     "template_code" TEXT;

-- CreateTable
CREATE TABLE "project_template" (
    "code" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "months" INTEGER,
    "lines" JSONB NOT NULL DEFAULT '[]',
    "lots" JSONB NOT NULL DEFAULT '[]',
    "source" TEXT NOT NULL DEFAULT '',
    "active" BOOLEAN NOT NULL DEFAULT true,
    "sort_order" INTEGER NOT NULL DEFAULT 0,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "project_template_pkey" PRIMARY KEY ("code")
);

