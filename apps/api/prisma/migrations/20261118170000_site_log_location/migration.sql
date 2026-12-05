-- Logs name a place like acceptance requests do, so open nonconformities at that place can be found.
ALTER TABLE "site_log" ADD COLUMN "location" TEXT NOT NULL DEFAULT '';

-- A site run by one person: the head of PMO may confirm logs and sign acceptance that someone else wrote.
UPDATE "position" SET "permissions" = array_append("permissions", 'pm.site')
WHERE "code" = 'HOME-PMO-01' AND NOT ('pm.site' = ANY("permissions"));
UPDATE "position" SET "permissions" = array_append("permissions", 'pm.site.sign')
WHERE "code" = 'HOME-PMO-01' AND NOT ('pm.site.sign' = ANY("permissions"));
