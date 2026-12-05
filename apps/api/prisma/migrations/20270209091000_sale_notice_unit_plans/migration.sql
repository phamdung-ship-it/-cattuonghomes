ALTER TABLE "sale_notice" ADD COLUMN "unit_plans" JSONB NOT NULL DEFAULT '{}';
-- Lease notices issued before plans existed let every unit.
UPDATE "sale_notice" n SET "unit_plans" = (SELECT coalesce(jsonb_object_agg(u, 'LEASE'), '{}'::jsonb) FROM unnest(n."unit_ids") u) WHERE n."deal" = 'LEASE';
