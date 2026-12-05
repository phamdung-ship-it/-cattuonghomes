-- Folder numbers of the customer's tree, plan 3 (13/11/2026).
ALTER TABLE "dossier_folder" ADD COLUMN "code" TEXT;

-- Trees laid down from plan 2 are planted again from plan 3 on the next visit; a tree that already holds
-- files stays as it is, so nothing filed is lost.
DELETE FROM "dossier_folder" d
WHERE NOT EXISTS (
  SELECT 1 FROM "dossier_folder" f JOIN "stored_file" s ON s."owner_type" = 'dossier' AND s."owner_id" = f."id"::text
  WHERE f."project_code" = d."project_code"
);

-- Households' papers and the payments to them (03.3, 03.4) open only to these seats.
UPDATE "position" SET "permissions" = array_append("permissions", 'pm.dossier.private')
WHERE "code" IN ('HOME-BOD-01', 'HOME-PMO-01', 'HOME-PMO-02', 'HOME-FIN-01', 'HOME-FIN-02')
  AND NOT ('pm.dossier.private' = ANY("permissions"));
