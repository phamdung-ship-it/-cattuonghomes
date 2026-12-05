ALTER TABLE "lot"
  ADD COLUMN "site_handed_on" DATE,
  ADD COLUMN "site_handover_ref" TEXT,
  ADD COLUMN "supervisor" TEXT,
  ADD COLUMN "supervisor_cert" TEXT,
  ADD COLUMN "start_ordered_on" DATE,
  ADD COLUMN "start_order_ref" TEXT,
  ADD COLUMN "start_ordered_by" UUID,
  ADD COLUMN "start_override" TEXT;

UPDATE "position" SET "permissions" = array_append("permissions", 'pm.start')
WHERE "code" IN ('HOME-PMO-01', 'HOME-PMO-02', 'HOME-PMO-05') AND NOT ('pm.start' = ANY("permissions"));
UPDATE "position" SET "permissions" = array_append("permissions", 'pm.start.order')
WHERE "code" IN ('HOME-PMO-01', 'HOME-BOD-01') AND NOT ('pm.start.order' = ANY("permissions"));
