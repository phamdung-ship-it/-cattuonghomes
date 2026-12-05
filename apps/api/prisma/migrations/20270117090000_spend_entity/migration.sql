ALTER TABLE "spend_request" ADD COLUMN "entity_code" TEXT;

-- Requests made so far take the investor of their project, as the list showed them.
UPDATE "spend_request" s SET "entity_code" = p."investor_code" FROM "project" p WHERE s."project_code" = p."code" AND p."investor_code" IS NOT NULL;
