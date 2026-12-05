-- CTG One SCR-P06-04: a daily count per data-quality check for the trend, and «Yêu cầu làm sạch» handed to a seat.
CREATE TABLE "legal_quality_snapshot" (
  "day" DATE NOT NULL,
  "counts" JSONB NOT NULL,
  CONSTRAINT "legal_quality_snapshot_pkey" PRIMARY KEY ("day")
);

CREATE TABLE "legal_cleanup_request" (
  "id" UUID NOT NULL,
  "key" TEXT NOT NULL,
  "check" TEXT NOT NULL,
  "title" TEXT NOT NULL,
  "link" TEXT NOT NULL,
  "assignee_seat" TEXT NOT NULL,
  "note" TEXT NOT NULL DEFAULT '',
  "requested_by_id" UUID NOT NULL,
  "requested_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "resolved_at" TIMESTAMP(3),
  CONSTRAINT "legal_cleanup_request_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "legal_cleanup_request_key_idx" ON "legal_cleanup_request"("key");
