-- CTG One duty scope: several entities, hand-picked projects or sites, and activation conditions on their attributes;
-- a period of a several-entity duty names its entity.
ALTER TABLE "compliance_task"
  ADD COLUMN "entity_codes" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
  ADD COLUMN "object_ids" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
  ADD COLUMN "activation" JSONB NOT NULL DEFAULT '[]';
ALTER TABLE "compliance_period" ADD COLUMN "entity_code" TEXT;
