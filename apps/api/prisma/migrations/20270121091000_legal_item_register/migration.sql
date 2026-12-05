ALTER TABLE "legal_plan_item" ADD COLUMN "doc_number" TEXT NOT NULL DEFAULT '',
ADD COLUMN "issuer" TEXT NOT NULL DEFAULT '',
ADD COLUMN "issued_on" DATE,
ADD COLUMN "paper_form" TEXT;
