CREATE TABLE "intercompany_move" (
    "id" UUID NOT NULL,
    "transfer_id" UUID NOT NULL,
    "on" DATE NOT NULL,
    "amount" DECIMAL(18,0) NOT NULL,
    "note" TEXT NOT NULL DEFAULT '',
    "created_by_id" UUID,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "intercompany_move_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "intercompany_move_transfer_id_idx" ON "intercompany_move"("transfer_id");
CREATE INDEX "intercompany_move_on_idx" ON "intercompany_move"("on");

ALTER TABLE "intercompany_move" ADD CONSTRAINT "intercompany_move_transfer_id_fkey" FOREIGN KEY ("transfer_id") REFERENCES "intercompany_transfer"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- What a transfer recorded as moved so far becomes its first move.
INSERT INTO "intercompany_move" ("id", "transfer_id", "on", "amount", "created_by_id", "created_at")
SELECT gen_random_uuid(), "id", "actual_on", "actual_amount", "created_by_id", "updated_at"
FROM "intercompany_transfer"
WHERE "actual_on" IS NOT NULL AND "actual_amount" > 0;
