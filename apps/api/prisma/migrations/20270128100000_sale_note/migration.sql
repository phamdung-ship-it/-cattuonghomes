CREATE TABLE "sale_note" (
    "id" UUID NOT NULL,
    "entity" TEXT NOT NULL,
    "record_id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "body" TEXT NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "sale_note_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "sale_note_entity_record_id_idx" ON "sale_note"("entity", "record_id");
