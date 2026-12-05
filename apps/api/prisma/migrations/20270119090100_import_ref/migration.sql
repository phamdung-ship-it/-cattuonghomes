CREATE TABLE "import_ref" ("key" TEXT NOT NULL, "target_id" UUID NOT NULL, "note" TEXT NOT NULL DEFAULT '', "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP, CONSTRAINT "import_ref_pkey" PRIMARY KEY ("key"));
ALTER TABLE "cash_receipt" ALTER COLUMN "account_id" DROP NOT NULL;
