-- CTG One template store: where a template comes from, its form, the legal text that issues a statutory one, the
-- «needs update» flag and a turned-down registration; risk notes and versions of standard clauses.
ALTER TABLE "contract_template"
  ADD COLUMN "origin" TEXT NOT NULL DEFAULT 'CTG',
  ADD COLUMN "form" TEXT NOT NULL DEFAULT 'CONTRACT',
  ADD COLUMN "legal_form_kind" TEXT,
  ADD COLUMN "basis_law_id" UUID,
  ADD COLUMN "basis_article" TEXT NOT NULL DEFAULT '',
  ADD COLUMN "update_note" TEXT NOT NULL DEFAULT '',
  ADD COLUMN "reject_note" TEXT NOT NULL DEFAULT '',
  ADD COLUMN "created_by_id" UUID;
ALTER TABLE "legal_clause"
  ADD COLUMN "risk_note" TEXT NOT NULL DEFAULT '',
  ADD COLUMN "version" INTEGER NOT NULL DEFAULT 1,
  ADD COLUMN "history" JSONB NOT NULL DEFAULT '[]';
