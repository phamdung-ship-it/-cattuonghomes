CREATE TABLE "sale_print_template" (
    "id" UUID NOT NULL,
    "code" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "ent" TEXT NOT NULL DEFAULT 'unit',
    "bo" TEXT,
    "scope" TEXT NOT NULL DEFAULT '',
    "bedrooms" INTEGER,
    "content" TEXT NOT NULL,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "sale_print_template_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "sale_print_template_code_key" ON "sale_print_template"("code");
CREATE INDEX "sale_print_template_kind_idx" ON "sale_print_template"("kind");
