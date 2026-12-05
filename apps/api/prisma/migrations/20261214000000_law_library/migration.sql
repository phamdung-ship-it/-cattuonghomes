-- Legal spec v3 §1 «Tra cứu pháp luật»: law library with articles and relations between documents.
CREATE TABLE "law_document" (
    "id" UUID NOT NULL,
    "number" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "doc_type" TEXT NOT NULL,
    "issuer" TEXT NOT NULL DEFAULT '',
    "issued_on" DATE,
    "valid_from" DATE,
    "valid_to" DATE,
    "source_url" TEXT NOT NULL DEFAULT '',
    "note" TEXT NOT NULL DEFAULT '',
    "verified_at" TIMESTAMP(3),
    "verified_by_id" UUID,
    "created_by_id" UUID NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "law_document_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "law_provision" (
    "id" UUID NOT NULL,
    "document_id" UUID NOT NULL,
    "ord" INTEGER NOT NULL,
    "label" TEXT NOT NULL,
    "heading" TEXT NOT NULL DEFAULT '',
    "content" TEXT NOT NULL,
    CONSTRAINT "law_provision_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "law_relation" (
    "id" UUID NOT NULL,
    "from_id" UUID NOT NULL,
    "to_id" UUID NOT NULL,
    "kind" TEXT NOT NULL,
    "applies_from" DATE,
    "note" TEXT NOT NULL DEFAULT '',
    CONSTRAINT "law_relation_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "law_document_number_key" ON "law_document"("number");
CREATE INDEX "law_document_issued_on_idx" ON "law_document"("issued_on");
CREATE INDEX "law_provision_document_id_ord_idx" ON "law_provision"("document_id", "ord");
CREATE UNIQUE INDEX "law_relation_from_id_to_id_kind_key" ON "law_relation"("from_id", "to_id", "kind");
CREATE INDEX "law_relation_to_id_idx" ON "law_relation"("to_id");

ALTER TABLE "law_provision" ADD CONSTRAINT "law_provision_document_id_fkey" FOREIGN KEY ("document_id") REFERENCES "law_document"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "law_relation" ADD CONSTRAINT "law_relation_from_id_fkey" FOREIGN KEY ("from_id") REFERENCES "law_document"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "law_relation" ADD CONSTRAINT "law_relation_to_id_fkey" FOREIGN KEY ("to_id") REFERENCES "law_document"("id") ON DELETE CASCADE ON UPDATE CASCADE;
