-- CTG One SCR-P04-06: the form of the grant, a grant to a seat, re-delegation, and verification by the head of Pháp chế.
ALTER TABLE "signing_authority"
  ADD COLUMN "kind" TEXT NOT NULL DEFAULT 'POA',
  ADD COLUMN "grantee_seat" TEXT,
  ADD COLUMN "may_subdelegate" BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN "verified_at" TIMESTAMP(3),
  ADD COLUMN "verified_by_id" UUID;
-- The powers of attorney already loaded were checked against the signed papers when they were entered.
UPDATE "signing_authority" SET "verified_at" = "created_at", "verified_by_id" = "created_by_id";
