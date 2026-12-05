-- 30/11: the Khối's QTHT role sees the contract, tender and payment screens in its menu, so the IT seat reads them (no edit right).
UPDATE "position" SET "permissions" = ARRAY(SELECT DISTINCT unnest("permissions" || ARRAY['pm.contracts.view', 'pm.dossier.view']::text[])) WHERE "code" = 'HOME-ADM-04';
