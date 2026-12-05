-- CTG One SCR-P05-09: legal risk cards of their own, proposed then confirmed; a confirmed card is tied to its register risk.
CREATE TABLE "legal_risk_card" (
  "id" UUID NOT NULL,
  "code" TEXT NOT NULL,
  "title" TEXT NOT NULL,
  "category" TEXT NOT NULL,
  "description" TEXT NOT NULL,
  "root_cause" TEXT NOT NULL DEFAULT '',
  "entity_code" TEXT,
  "source_kind" TEXT,
  "source_id" UUID,
  "status" TEXT NOT NULL DEFAULT 'PROPOSED',
  "ai_level" TEXT,
  "ai_likelihood" INTEGER,
  "ai_impact" INTEGER,
  "ai_reason" TEXT NOT NULL DEFAULT '',
  "likelihood" INTEGER,
  "impact" INTEGER,
  "level" TEXT,
  "mitigation" TEXT NOT NULL DEFAULT '',
  "confirmed_by_id" UUID,
  "confirmed_at" TIMESTAMP(3),
  "risk_id" UUID,
  "created_by_id" UUID,
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "legal_risk_card_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "legal_risk_card_code_key" ON "legal_risk_card"("code");
CREATE INDEX "legal_risk_card_status_idx" ON "legal_risk_card"("status");
CREATE INDEX "legal_risk_card_source_kind_source_id_idx" ON "legal_risk_card"("source_kind", "source_id");
ALTER TABLE "legal_risk_card" ADD CONSTRAINT "legal_risk_card_risk_id_fkey" FOREIGN KEY ("risk_id") REFERENCES "risk"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- The legal risks written so far were scored on entry, so each becomes a confirmed card of its register risk.
INSERT INTO "legal_risk_card" ("id", "code", "title", "category", "description", "status", "likelihood", "impact", "level", "mitigation", "confirmed_by_id", "confirmed_at", "risk_id", "source_kind", "source_id", "created_by_id", "created_at", "updated_at")
SELECT gen_random_uuid(),
  'TRR-' || to_char(r.created_at, 'YYYY') || '-' || lpad(row_number() OVER (PARTITION BY to_char(r.created_at, 'YYYY') ORDER BY r.created_at, r.id)::text, 4, '0'),
  r.title, 'GENERAL', r.impact, CASE WHEN r.status = 'CLOSED' THEN 'CLOSED' ELSE 'CONFIRMED' END, r.likelihood, r.severity,
  CASE WHEN r.likelihood IS NOT NULL AND r.severity IS NOT NULL THEN
    CASE WHEN r.likelihood * r.severity >= 16 THEN 'CRITICAL' WHEN r.likelihood * r.severity >= 10 THEN 'HIGH' WHEN r.likelihood * r.severity >= 5 THEN 'MEDIUM' ELSE 'LOW' END
  ELSE r.level::text END,
  r.measure, r.created_by_id, r.created_at, r.id, l.kind, l.ref_id, r.created_by_id, r.created_at, r.updated_at
FROM "risk" r
LEFT JOIN LATERAL (SELECT k.kind, k.ref_id FROM "legal_risk_link" k WHERE k.risk_id = r.id ORDER BY k.kind LIMIT 1) l ON true
WHERE r.category = 'LEGAL' AND r.project_code IS NULL;
